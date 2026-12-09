// @ts-nocheck
/**
 * 放样成果交付 — 目标坐标下载与外业签收的关键链路断言
 *
 * 覆盖：
 *  - 两点计划列表与目标坐标确认（计划号 + 参考点登记 + 采用版本）
 *  - 只有真正下载才算正式发放；重开后可继续领取同一份成果
 *  - 控制点撤回 + 新测值提交后，回执仍绑定发放时的快照，不混新旧计划
 *  - 同一笔在途签收只能办结一次，未选择的范围不会变成另一笔签收
 *  - 整线新版未齐备时为「整线待核」，齐备时才可开工
 */
import { describe, it, expect, beforeEach } from 'vitest'

import { listRows, saveRows, resetRows, allRows } from '../data/local-store'
import * as stakeout from '../domain/stakeout'

const PLAN = 'TRAN-041'

function withdrawControl(reg) {
  const rows = listRows('control').map((row) =>
    String(row['登记编号']) === reg
      ? { ...row, status: '已撤回', pending: false, abnormal: true }
      : row,
  )
  saveRows('control', rows)
}

function submitNewMeasurement() {
  // 控制点管理员提交一份新测值：同点号 K205，新登记编号，新版本
  const rows = listRows('control')
  saveRows('control', [
    ...rows,
    {
      id: Math.max(...rows.map((r) => Number(r.id) || 0)) + 1,
      status: '已确认',
      pending: false,
      abnormal: false,
      点号: 'K205',
      X坐标: '43.517',
      Y坐标: '36.715',
      登记编号: 'CONT-0108',
      负责人: '控制点管理员',
      生效版本: 'V2026-12B',
      附注: 'K205复测新测值',
    },
  ])
}

function setStakeoutStatus(pointNo, status) {
  const rows = listRows('stakeout').map((row) =>
    String(row['点号']) === pointNo ? { ...row, status } : row,
  )
  saveRows('stakeout', rows)
}

beforeEach(() => {
  resetRows('control')
  resetRows('transform')
  resetRows('stakeout')
  stakeout.resetDelivery()
})

/* ================================================================== */
/* 1. 两点计划与目标坐标确认                                           */
/* ================================================================== */

describe('两点计划列表', () => {
  it('TRAN-041 含 P5 独立点与 P6 整线两个点位', () => {
    const points = stakeout.planPoints(PLAN)
    expect(points.length).toBe(2)
    const p5 = points.find((p) => p.pointNo === 'P5')
    const p6 = points.find((p) => p.pointNo === 'P6')
    expect(p5.x).toBe('43.502')
    expect(p5.y).toBe('36.702')
    expect(p5.scope).toBe('独立点')
    expect(p5.controlReg).toBe('CONT-0105')
    expect(p5.version).toBe('V2026-09A')
    expect(p6.scope).toBe('整线')
    expect(p6.line).toBe('L1')
  })

  it('本次签收有两个可以办理的范围', () => {
    expect(stakeout.planScopes(PLAN)).toEqual(['独立点', '整线'])
  })

  it('计划号、参考点登记、采用版本共同确认目标坐标', () => {
    const result = stakeout.confirmPlan(PLAN)
    expect(result.problems).toEqual([])
    const p5 = result.points.find((p) => p.pointNo === 'P5')
    expect(p5.ok).toBe(true)
    // P6 点位状态为待确认，暂不可放样
    const p6 = result.points.find((p) => p.pointNo === 'P6')
    expect(p6.ok).toBe(false)
    expect(p6.problems.join('')).toContain('待确认')
  })

  it('未登记的计划号不能确认', () => {
    const result = stakeout.confirmPlan('TRAN-042')
    expect(result.ok).toBe(false)
    expect(result.problems.join('')).toContain('未登记')
  })
})

/* ================================================================== */
/* 2. 下载即发放                                                       */
/* ================================================================== */

describe('坐标成果下载', () => {
  it('仅确认不下载时不产生发放记录', () => {
    stakeout.confirmPlan(PLAN)
    expect(stakeout.listIssuances()).toEqual([])
    expect(stakeout.listOrders()).toEqual([])
  })

  it('下载 P5 发放坐标成果，文件载明计划号、参考点登记与采用版本', () => {
    const result = stakeout.issueDownload(PLAN, 'P5')
    expect(result.ok).toBe(true)
    expect(result.filename).toBe(`stakeout-${PLAN}-P5.csv`)
    for (const token of ['TRAN-041', 'P5', '43.502', '36.702', 'CONT-0105', 'V2026-09A']) {
      expect(result.content).toContain(token)
    }
    const issuances = stakeout.listIssuances(PLAN)
    expect(issuances.length).toBe(1)
    expect(issuances[0].status).toBe('在途')
    // 发放后生成同一笔在途签收单，含两个可办理范围
    const orders = stakeout.listOrders(PLAN)
    expect(orders.length).toBe(1)
    expect(orders[0].status).toBe('待签收')
    expect(orders[0].scopes).toEqual(['独立点', '整线'])
  })

  it('重复下载取得同一份有效成果，不重复登记', () => {
    const first = stakeout.issueDownload(PLAN, 'P5')
    const second = stakeout.issueDownload(PLAN, 'P5')
    expect(second.ok).toBe(true)
    expect(second.issuance.id).toBe(first.issuance.id)
    expect(second.content).toBe(first.content)
    expect(stakeout.listIssuances(PLAN).length).toBe(1)
  })

  it('点位未确认前不能下载（整线等新版齐备）', () => {
    const result = stakeout.issueDownload(PLAN, 'P6')
    expect(result.ok).toBe(false)
    expect(stakeout.listIssuances(PLAN).length).toBe(0)
  })
})

/* ================================================================== */
/* 3. 撤回控制点 + 新测值：回执不混新旧计划                            */
/* ================================================================== */

describe('控制点撤回后的快照一致性', () => {
  it('回执仍绑定发放时的旧计划快照', () => {
    stakeout.issueDownload(PLAN, 'P5')
    withdrawControl('CONT-0105')
    submitNewMeasurement()

    // 新下载已被阻断：原登记撤回、版本不一致
    const check = stakeout.confirmPlan(PLAN)
    expect(check.points.find((p) => p.pointNo === 'P5').ok).toBe(false)

    // 但已发放的那份仍是同一份有效成果
    const again = stakeout.issueDownload(PLAN, 'P5')
    expect(again.ok).toBe(true)
    expect(again.content).toContain('43.502')
    expect(again.content).toContain('V2026-09A')
    expect(again.content).not.toContain('V2026-12B')

    // 签收独立点：回执通篇都是旧计划，不掺新测值
    const result = stakeout.signOff(PLAN, '独立点', '外业员乙')
    expect(result.ok).toBe(true)
    const receipt = result.receipt
    expect(receipt.scope).toBe('独立点')
    expect(receipt.outcome).toBe('可开工')
    expect(receipt.pointNo).toBe('P5')
    expect(receipt.x).toBe('43.502')
    expect(receipt.y).toBe('36.702')
    expect(receipt.controlReg).toBe('CONT-0105')
    expect(receipt.version).toBe('V2026-09A')
  })

  it('同一笔签收只能办结一次，未选择的范围不会变成另一笔签收', () => {
    stakeout.issueDownload(PLAN, 'P5')
    withdrawControl('CONT-0105')
    submitNewMeasurement()

    const first = stakeout.signOff(PLAN, '独立点', '外业员乙')
    expect(first.ok).toBe(true)

    // 未选择的整线范围不能再成立另一笔签收
    const again = stakeout.signOff(PLAN, '整线', '外业员乙')
    expect(again.ok).toBe(false)
    const repeat = stakeout.signOff(PLAN, '独立点', '外业员乙')
    expect(repeat.ok).toBe(false)
    expect(stakeout.listReceipts(PLAN).length).toBe(1)
  })

  it('已确认的成果可复核当时的坐标', () => {
    stakeout.issueDownload(PLAN, 'P5')
    withdrawControl('CONT-0105')
    submitNewMeasurement()
    stakeout.signOff(PLAN, '独立点', '外业员乙')

    // 之后控制点数据再怎么变，回执里的坐标不变
    withdrawControl('CONT-0106')
    const receipts = stakeout.listReceipts(PLAN)
    expect(receipts.length).toBe(1)
    expect(receipts[0].x).toBe('43.502')
    expect(receipts[0].y).toBe('36.702')
    expect(receipts[0].version).toBe('V2026-09A')
  })
})

/* ================================================================== */
/* 4. 签收范围与开工结论                                               */
/* ================================================================== */

describe('签收范围决定能否开工', () => {
  it('单独受理 P5：回执可开工，只出现 P5 一份坐标成果', () => {
    stakeout.issueDownload(PLAN, 'P5')
    const result = stakeout.signOff(PLAN, '独立点', '外业员乙')
    expect(result.ok).toBe(true)
    expect(result.receipt.outcome).toBe('可开工')
    expect(result.receipt.pointNo).toBe('P5')
    expect(result.message).toContain('下一班可以开始 P5 放样')
    // 发放记录随之办结
    expect(stakeout.listIssuances(PLAN)[0].status).toBe('已签收')
  })

  it('保持整线待核：新版未齐备，两个点都不能开始', () => {
    stakeout.issueDownload(PLAN, 'P5')
    withdrawControl('CONT-0105')
    submitNewMeasurement()

    const result = stakeout.signOff(PLAN, '整线', '外业员乙')
    expect(result.ok).toBe(true)
    expect(result.receipt.outcome).toBe('整线待核')
    expect(result.message).toContain('两个点都不能开始')
    // 整线回执绑定整线点位的真实来源
    expect(result.receipt.pointNo).toBe('P6')
    expect(result.receipt.controlReg).toBe('CONT-0106')
    expect(result.receipt.version).toBe('V2026-09A')
  })

  it('整线齐备时可开工', () => {
    setStakeoutStatus('P6', '已确认')
    stakeout.issueDownload(PLAN, 'P5')
    const result = stakeout.signOff(PLAN, '整线', '外业员乙')
    expect(result.ok).toBe(true)
    expect(result.receipt.outcome).toBe('可开工')
  })

  it('独立点未发放时不能按独立点签收', () => {
    // 只下载整线点位 P6（先让它可放样），独立点 P5 未发放
    setStakeoutStatus('P6', '已确认')
    const issued = stakeout.issueDownload(PLAN, 'P6')
    expect(issued.ok).toBe(true)
    const result = stakeout.signOff(PLAN, '独立点', '外业员乙')
    expect(result.ok).toBe(false)
    expect(result.message).toContain('独立点尚未发放')
    expect(stakeout.listReceipts(PLAN).length).toBe(0)
  })

  it('未选择范围或缺少接手人不能签收', () => {
    stakeout.issueDownload(PLAN, 'P5')
    const noReceiver = stakeout.signOff(PLAN, '独立点', '  ')
    expect(noReceiver.ok).toBe(false)
    expect(stakeout.listReceipts(PLAN).length).toBe(0)
    // 签收单仍在途，可继续办理
    const ok = stakeout.signOff(PLAN, '独立点', '外业员乙')
    expect(ok.ok).toBe(true)
  })
})

/* ================================================================== */
/* 5. 种子数据仍然完整                                                 */
/* ================================================================== */

describe('种子数据', () => {
  it('stakeout 计划桶随种子播种且状态分布正常', () => {
    const rows = allRows()
    expect(rows['stakeout']).toBeDefined()
    const statuses = rows['stakeout'].map((row) => row.status)
    expect(statuses).toContain('草稿')
    expect(statuses).toContain('待确认')
    expect(statuses).toContain('已确认')
  })
})
