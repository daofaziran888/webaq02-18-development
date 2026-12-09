/**
 * 放样成果交付 — 坐标转换计划的目标坐标下载与外业签收。
 *
 * 本模块只在打开「结果下载」或「成果签收」时按需加载，不进首屏包。
 *
 * 数据分两层：
 *  - 计划点位来自 entries 仓库的 stakeout 桶（随种子数据播种）；
 *  - 发放记录、签收单与回执持久化在独立的 localStorage 键里。
 *
 * 关键规则：
 *  - 只有真正触发浏览器下载才算正式发放；仅打开下载面板不产生发放记录。
 *  - 发放即冻结坐标快照（计划号、参考点登记、采用版本、目标坐标），
 *    之后控制点被撤回、提交新测值，都不影响已发出的那一份成果。
 *  - 同一笔在途签收只能办结一次：回执只绑定被实际采用的一个范围，
 *    未选择的范围不会再变成另一笔成立的签收。
 */
import { listRows } from '@/data/local-store'

/* ------------------------------------------------------------------ */
/* 类型                                                                */
/* ------------------------------------------------------------------ */

export type Scope = '独立点' | '整线'

export type StakeoutPoint = {
  planNo: string
  pointNo: string
  x: string
  y: string
  controlReg: string
  version: string
  scope: Scope
  line: string
  status: string
}

export type Issuance = {
  id: string
  planNo: string
  pointNo: string
  x: string
  y: string
  controlReg: string
  version: string
  status: '在途' | '已签收'
  issuedAt: string
}

export type SignoffOrder = {
  id: string
  planNo: string
  status: '待签收' | '已签收'
  scopes: Scope[]
  createdAt: string
}

export type Receipt = {
  id: string
  orderId: string
  planNo: string
  scope: Scope
  outcome: '可开工' | '整线待核'
  pointNo: string
  x: string
  y: string
  controlReg: string
  version: string
  receiver: string
  receivedAt: string
}

export type PointConfirmation = {
  pointNo: string
  ok: boolean
  problems: string[]
  point: StakeoutPoint | null
}

export type PlanConfirmation = {
  planNo: string
  ok: boolean
  problems: string[]
  points: PointConfirmation[]
}

export type DownloadResult = {
  ok: boolean
  message: string
  filename?: string
  content?: string
  issuance?: Issuance
}

export type SignoffResult = {
  ok: boolean
  message: string
  receipt?: Receipt
}

type DeliveryStore = {
  issuances: Issuance[]
  orders: SignoffOrder[]
  receipts: Receipt[]
}

/* ------------------------------------------------------------------ */
/* 持久化：与 entries 仓库分开，清掉 entries 不会误删已发回执。        */
/* ------------------------------------------------------------------ */

const STORE_KEY = 'survey-field-desk:stakeout-delivery'

function emptyStore(): DeliveryStore {
  return { issuances: [], orders: [], receipts: [] }
}

let cache: DeliveryStore | null = null

function loadStore(): DeliveryStore {
  if (cache) return cache
  if (typeof window === 'undefined' || !window.localStorage) {
    cache = emptyStore()
    return cache
  }
  try {
    const raw = window.localStorage.getItem(STORE_KEY)
    cache = raw ? (JSON.parse(raw) as DeliveryStore) : emptyStore()
  } catch {
    cache = emptyStore()
  }
  return cache
}

function saveStore(): void {
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(STORE_KEY, JSON.stringify(cache))
  }
}

/** 清空发放与签收记录（测试与重新演示用）。 */
export function resetDelivery(): void {
  cache = emptyStore()
  saveStore()
}

/* ------------------------------------------------------------------ */
/* 计划点位读取                                                        */
/* ------------------------------------------------------------------ */

/** 读取某个放样计划的全部点位。 */
export function planPoints(planNo: string): StakeoutPoint[] {
  return listRows('stakeout')
    .filter((row) => String(row['计划号']) === planNo)
    .map((row) => ({
      planNo,
      pointNo: String(row['点号']),
      x: String(row['目标X']),
      y: String(row['目标Y']),
      controlReg: String(row['参考点登记']),
      version: String(row['采用版本']),
      scope: (String(row['作业范围']) === '整线' ? '整线' : '独立点') as Scope,
      line: String(row['线路'] ?? ''),
      status: String(row.status),
    }))
}

/** 本次交付可以办理的签收范围（按点位登记顺序去重）。 */
export function planScopes(planNo: string): Scope[] {
  const scopes: Scope[] = []
  for (const point of planPoints(planNo)) {
    if (!scopes.includes(point.scope)) scopes.push(point.scope)
  }
  return scopes
}

function scopeOfPoint(planNo: string, pointNo: string): Scope | null {
  return planPoints(planNo).find((p) => p.pointNo === pointNo)?.scope ?? null
}

/* ------------------------------------------------------------------ */
/* 目标坐标确认：计划号 + 参考点登记 + 采用版本                         */
/* ------------------------------------------------------------------ */

function confirmOne(point: StakeoutPoint): PointConfirmation {
  const problems: string[] = []
  if (point.status !== '已确认') {
    problems.push(`点位 ${point.pointNo} 当前状态「${point.status}」，暂不可放样`)
  }
  const control = listRows('control').find((row) => String(row['登记编号']) === point.controlReg)
  if (!control) {
    problems.push(`参考点登记 ${point.controlReg} 未登记`)
  } else {
    if (control.status !== '已确认') {
      problems.push(`参考点登记 ${point.controlReg} 当前状态「${control.status}」，未处于已确认`)
    }
    const controlVersion = String(control['生效版本'] ?? '')
    if (controlVersion !== point.version) {
      problems.push(`采用版本 ${point.version} 与登记版本 ${controlVersion} 不一致`)
    }
  }
  return { pointNo: point.pointNo, ok: problems.length === 0, problems, point }
}

/** 按计划号确认整个计划的目标坐标。 */
export function confirmPlan(planNo: string): PlanConfirmation {
  const problems: string[] = []
  const plan = listRows('transform').find((row) => String(row['登记编号']) === planNo)
  if (!plan) {
    problems.push(`计划号 ${planNo} 未登记`)
  } else if (plan.status !== '已确认') {
    problems.push(`计划号 ${planNo} 当前状态「${plan.status}」，未确认`)
  }
  const points = planPoints(planNo).map(confirmOne)
  return { planNo, ok: problems.length === 0 && points.every((p) => p.ok), problems, points }
}

/** 整线是否齐备：计划内全部点位都能按采用版本确认，整线才可开工。 */
export function lineComplete(planNo: string): boolean {
  const points = planPoints(planNo)
  return points.length > 0 && points.every((point) => confirmOne(point).ok)
}

/* ------------------------------------------------------------------ */
/* 发放：只有真正下载才登记，登记即冻结快照                            */
/* ------------------------------------------------------------------ */

function nextId(store: DeliveryStore, prefix: 'ISS' | 'ORD' | 'RCT'): string {
  const list = prefix === 'ISS' ? store.issuances : prefix === 'ORD' ? store.orders : store.receipts
  const max = list.reduce((m, row) => Math.max(m, Number(row.id.slice(4)) || 0), 0)
  return `${prefix}-${String(max + 1).padStart(4, '0')}`
}

function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value)
  if (/^[=+@-]/.test(text)) text = `'${text}`
  return `"${text.replace(/"/g, '""')}"`
}

function buildFile(issuance: Issuance): { filename: string; content: string } {
  const header = ['计划号', '点号', '目标X', '目标Y', '参考点登记', '采用版本', '发放编号', '发放时间']
  const line = [
    issuance.planNo,
    issuance.pointNo,
    issuance.x,
    issuance.y,
    issuance.controlReg,
    issuance.version,
    issuance.id,
    issuance.issuedAt,
  ]
  const content = `\uFEFF${header.map(csvCell).join(',')}\n${line.map(csvCell).join(',')}`
  return { filename: `stakeout-${issuance.planNo}-${issuance.pointNo}.csv`, content }
}

function ensureOrder(store: DeliveryStore, planNo: string): void {
  if (store.orders.some((order) => order.planNo === planNo && order.status === '待签收')) return
  store.orders.push({
    id: nextId(store, 'ORD'),
    planNo,
    status: '待签收',
    scopes: planScopes(planNo),
    createdAt: new Date().toISOString(),
  })
}

/**
 * 下载某个点位的坐标成果。
 * 已发放过的点位直接返回原快照（同一份有效成果），不重复登记；
 * 首次发放必须通过计划号、参考点登记与采用版本的确认。
 */
export function issueDownload(planNo: string, pointNo: string): DownloadResult {
  const store = loadStore()
  const existing = store.issuances.find((row) => row.planNo === planNo && row.pointNo === pointNo)
  if (existing) {
    return {
      ok: true,
      message: `${planNo} ${pointNo} 仍是发放编号 ${existing.id} 的同一份坐标成果`,
      issuance: existing,
      ...buildFile(existing),
    }
  }
  const point = planPoints(planNo).find((p) => p.pointNo === pointNo)
  if (!point) {
    return { ok: false, message: `计划 ${planNo} 没有点位 ${pointNo}` }
  }
  const plan = listRows('transform').find((row) => String(row['登记编号']) === planNo)
  if (!plan) {
    return { ok: false, message: `计划号 ${planNo} 未登记` }
  }
  if (plan.status !== '已确认') {
    return { ok: false, message: `计划号 ${planNo} 当前状态「${plan.status}」，未确认` }
  }
  const check = confirmOne(point)
  if (!check.ok) {
    return { ok: false, message: check.problems.join('；') }
  }
  const issuance: Issuance = {
    id: nextId(store, 'ISS'),
    planNo,
    pointNo,
    x: point.x,
    y: point.y,
    controlReg: point.controlReg,
    version: point.version,
    status: '在途',
    issuedAt: new Date().toISOString(),
  }
  store.issuances.push(issuance)
  ensureOrder(store, planNo)
  saveStore()
  return {
    ok: true,
    message: `${planNo} ${pointNo} 坐标成果已发放（${issuance.id}），等待外业签收`,
    issuance,
    ...buildFile(issuance),
  }
}

/* ------------------------------------------------------------------ */
/* 签收：同一笔在途签收只办结一次，回执绑定被实际采用的范围            */
/* ------------------------------------------------------------------ */

export function listIssuances(planNo?: string): Issuance[] {
  const rows = loadStore().issuances
  return planNo ? rows.filter((row) => row.planNo === planNo) : [...rows]
}

export function listOrders(planNo?: string): SignoffOrder[] {
  const rows = loadStore().orders
  return planNo ? rows.filter((row) => row.planNo === planNo) : [...rows]
}

export function listReceipts(planNo?: string): Receipt[] {
  const rows = loadStore().receipts
  return planNo ? rows.filter((row) => row.planNo === planNo) : [...rows]
}

/**
 * 接手人确认签收。
 * - 独立点：采用已发放点位的坐标快照，下一班可立即放样；
 * - 整线：整线齐备才可开工，否则回执记为「整线待核」，两个点都不能开始。
 * 确认后同一笔签收单即办结，未选择的范围不会再成立另一笔签收。
 */
export function signOff(planNo: string, scope: Scope, receiver: string): SignoffResult {
  const store = loadStore()
  const order = store.orders.find((row) => row.planNo === planNo && row.status === '待签收')
  if (!order) {
    return { ok: false, message: `计划 ${planNo} 没有在途签收单，不能重复签收` }
  }
  if (!order.scopes.includes(scope)) {
    return { ok: false, message: `本次签收不包含「${scope}」范围，不能按该范围办结` }
  }
  const who = receiver.trim()
  if (!who) {
    return { ok: false, message: '缺少接手人，不能签收' }
  }

  let adopted: { pointNo: string; x: string; y: string; controlReg: string; version: string }
  let outcome: Receipt['outcome']
  if (scope === '独立点') {
    const issuance = store.issuances.find(
      (row) => row.planNo === planNo && row.status === '在途' && scopeOfPoint(planNo, row.pointNo) === '独立点',
    )
    if (!issuance) {
      return { ok: false, message: `计划 ${planNo} 的独立点尚未发放，不能按独立点签收` }
    }
    adopted = issuance
    outcome = '可开工'
  } else {
    const linePoint = planPoints(planNo).find((p) => p.scope === '整线')
    if (!linePoint) {
      return { ok: false, message: `计划 ${planNo} 没有登记整线点位` }
    }
    adopted = linePoint
    outcome = lineComplete(planNo) ? '可开工' : '整线待核'
  }

  const receipt: Receipt = {
    id: nextId(store, 'RCT'),
    orderId: order.id,
    planNo,
    scope,
    outcome,
    pointNo: adopted.pointNo,
    x: adopted.x,
    y: adopted.y,
    controlReg: adopted.controlReg,
    version: adopted.version,
    receiver: who,
    receivedAt: new Date().toISOString(),
  }
  store.receipts.push(receipt)
  order.status = '已签收'
  for (const issuance of store.issuances) {
    if (issuance.planNo === planNo) issuance.status = '已签收'
  }
  saveStore()
  const advice = outcome === '可开工' ? `下一班可以开始 ${receipt.pointNo} 放样` : '整线待核，新版齐备前两个点都不能开始'
  return { ok: true, message: `${planNo} 已按「${scope}」签收：${advice}`, receipt }
}
