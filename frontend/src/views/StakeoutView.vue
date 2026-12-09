<template>
  <section class="page" data-module="stakeout">
    <header class="page-head">
      <div>
        <h2>放样成果</h2>
        <p class="page-desc">可交付外业签收的目标坐标：先核对计划号、参考点登记与采用版本，再下载坐标成果。</p>
      </div>
    </header>

    <div v-for="plan in plans" :key="plan.planNo" class="plan-card" :data-testid="`plan-${plan.planNo}`">
      <header class="plan-head">
        <div>
          <h3 class="plan-title">
            {{ plan.planNo }}
            <span class="plan-status" :data-status="plan.status">{{ plan.status }}</span>
          </h3>
          <p class="plan-sub">
            <template v-if="plan.registered">{{ plan.source }} → {{ plan.target }} ｜ 共 {{ plan.points.length }} 个点位</template>
            <template v-else>计划未登记，暂不能下载坐标成果</template>
          </p>
        </div>
        <button class="btn primary" :data-testid="`open-download-${plan.planNo}`" type="button" @click="openDownload(plan.planNo)">
          结果下载
        </button>
      </header>
      <table class="data-table">
        <thead>
          <tr>
            <th>点号</th>
            <th>目标X</th>
            <th>目标Y</th>
            <th>参考点登记</th>
            <th>采用版本</th>
            <th>作业范围</th>
            <th>点位状态</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="point in plan.points" :key="point.pointNo" :data-testid="`point-${point.pointNo}`">
            <td>{{ point.pointNo }}</td>
            <td>{{ point.x }}</td>
            <td>{{ point.y }}</td>
            <td>{{ point.controlReg }}</td>
            <td>{{ point.version }}</td>
            <td>{{ point.scope }}<template v-if="point.line">（{{ point.line }}）</template></td>
            <td>{{ point.status }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <p v-if="!plans.length" class="empty-state">暂无放样计划，可先在坐标转换模块登记转换计划</p>

    <StakeoutDownload v-if="downloadPlanNo" :plan-no="downloadPlanNo" @close="downloadPlanNo = ''" />

    <footer class="page-foot">
      <span>共 {{ plans.length }} 个放样计划</span>
      <span>坐标成果在外业交接模块签收</span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, ref } from 'vue'

import { listRows } from '@/data/local-store'

// 结果下载面板按需加载：未打开下载前不拉取交付与签收逻辑。
const StakeoutDownload = defineAsyncComponent(() => import('@/views/stakeout/StakeoutDownload.vue'))

type PlanPoint = {
  pointNo: string
  x: string
  y: string
  controlReg: string
  version: string
  scope: string
  line: string
  status: string
}

type PlanGroup = {
  planNo: string
  registered: boolean
  status: string
  source: string
  target: string
  points: PlanPoint[]
}

const downloadPlanNo = ref('')

const plans = computed<PlanGroup[]>(() => {
  const transforms = listRows('transform')
  const groups = new Map<string, PlanGroup>()
  for (const row of listRows('stakeout')) {
    const planNo = String(row['计划号'])
    if (!groups.has(planNo)) {
      const plan = transforms.find((item) => String(item['登记编号']) === planNo)
      groups.set(planNo, {
        planNo,
        registered: Boolean(plan),
        status: plan ? String(plan.status) : '未登记',
        source: plan ? String(plan['源坐标系']) : '',
        target: plan ? String(plan['目标系']) : '',
        points: [],
      })
    }
    groups.get(planNo)!.points.push({
      pointNo: String(row['点号']),
      x: String(row['目标X']),
      y: String(row['目标Y']),
      controlReg: String(row['参考点登记']),
      version: String(row['采用版本']),
      scope: String(row['作业范围']),
      line: String(row['线路'] ?? ''),
      status: String(row.status),
    })
  }
  return [...groups.values()]
})

function openDownload(planNo: string) {
  downloadPlanNo.value = planNo
}
</script>
