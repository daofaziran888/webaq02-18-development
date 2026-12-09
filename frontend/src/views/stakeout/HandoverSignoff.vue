<template>
  <section class="signoff-panel" data-testid="signoff-panel">
    <h3>放样成果签收</h3>
    <p class="page-desc">同一笔在途签收只能办结一次：确认后回执只绑定被实际采用的范围。</p>

    <p v-if="!ready" class="empty-state">签收数据加载中…</p>
    <template v-else>
      <p v-if="!orders.length" class="empty-state" data-testid="no-orders">暂无在途的放样成果签收</p>

      <div v-for="order in orders" :key="order.id" class="signoff-order" :data-testid="`order-${order.planNo}`">
        <header class="signoff-order-head">
          <strong>{{ order.planNo }}</strong>
          <span class="plan-status">在途签收 {{ order.id }}</span>
        </header>
        <p v-if="orderIssuances(order.planNo).length" class="signoff-issuances">
          在途成果：
          <span v-for="item in orderIssuances(order.planNo)" :key="item.id">
            {{ item.pointNo }}（{{ item.x }}, {{ item.y }}）@ {{ item.version }}
          </span>
        </p>
        <div class="signoff-scopes">
          <label v-for="scope in order.scopes" :key="scope" class="signoff-scope">
            <input
              v-model="selected[order.planNo]"
              type="radio"
              :name="`scope-${order.planNo}`"
              :value="scope"
              :data-testid="`scope-${order.planNo}-${scope}`"
            />
            {{ scope }}
          </label>
        </div>
        <div class="signoff-actions">
          <label class="signoff-receiver">
            接手人
            <input v-model="receiver" data-testid="signoff-receiver" placeholder="接手人姓名" />
          </label>
          <button class="btn primary" type="button" :data-testid="`confirm-signoff-${order.planNo}`" @click="confirm(order.planNo)">
            确认签收
          </button>
        </div>
      </div>

      <p v-if="errorMessage" class="error-text" data-testid="signoff-error">{{ errorMessage }}</p>

      <section v-if="lastReceipt" class="receipt-banner" data-testid="receipt-banner">
        <h4>交接回执 {{ lastReceipt.id }}</h4>
        <p>
          {{ lastReceipt.planNo }} ｜ 范围：{{ lastReceipt.scope }} ｜ 结论：{{ lastReceipt.outcome }} ｜
          成果：{{ lastReceipt.pointNo }}（{{ lastReceipt.x }}, {{ lastReceipt.y }}）｜
          {{ lastReceipt.controlReg }} @ {{ lastReceipt.version }} ｜ 接手人：{{ lastReceipt.receiver }}
        </p>
        <p class="receipt-advice">{{ lastAdvice }}</p>
      </section>

      <section v-if="receipts.length" class="delivery-section">
        <h4>交接回执（复核）</h4>
        <table class="data-table">
          <thead>
            <tr>
              <th>回执编号</th>
              <th>计划号</th>
              <th>范围</th>
              <th>结论</th>
              <th>点号</th>
              <th>目标X</th>
              <th>目标Y</th>
              <th>参考点登记</th>
              <th>采用版本</th>
              <th>接手人</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="item in receipts" :key="item.id" :data-testid="`receipt-${item.id}`">
              <td>{{ item.id }}</td>
              <td>{{ item.planNo }}</td>
              <td>{{ item.scope }}</td>
              <td>{{ item.outcome }}</td>
              <td>{{ item.pointNo }}</td>
              <td>{{ item.x }}</td>
              <td>{{ item.y }}</td>
              <td>{{ item.controlReg }}</td>
              <td>{{ item.version }}</td>
              <td>{{ item.receiver }}</td>
            </tr>
          </tbody>
        </table>
      </section>
    </template>
  </section>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'

import { listRows } from '@/data/local-store'
import type { Issuance, Receipt, Scope, SignoffOrder } from '@/domain/stakeout'

type StakeoutService = typeof import('@/domain/stakeout')

const ready = ref(false)
const service = ref<StakeoutService | null>(null)
const orders = ref<SignoffOrder[]>([])
const receipts = ref<Receipt[]>([])
const selected = ref<Record<string, Scope | ''>>({})
const receiver = ref('')
const errorMessage = ref('')
const lastReceipt = ref<Receipt | null>(null)
const lastAdvice = ref('')

function refresh() {
  const svc = service.value
  if (!svc) return
  orders.value = svc.listOrders().filter((order) => order.status === '待签收')
  receipts.value = svc.listReceipts()
}

function orderIssuances(planNo: string): Issuance[] {
  const svc = service.value
  return svc ? svc.listIssuances(planNo) : []
}

onMounted(async () => {
  service.value = await import('@/domain/stakeout')
  // 默认接手人：取最新一条（编号最大）待确认交接的接手人员。
  const pending = listRows('handover').filter((row) => row.status === '待确认')
  const last = pending.reduce((a, b) => (Number(b.id) > Number(a?.id ?? 0) ? b : a), pending[0])
  receiver.value = last ? String(last['接手人员'] ?? '') : ''
  ready.value = true
  refresh()
})

function confirm(planNo: string) {
  const svc = service.value
  if (!svc) return
  errorMessage.value = ''
  const scope = selected.value[planNo]
  if (!scope) {
    errorMessage.value = '请先选择本次签收的范围（独立点或整线）'
    return
  }
  const result = svc.signOff(planNo, scope, receiver.value)
  if (!result.ok || !result.receipt) {
    errorMessage.value = result.message
    return
  }
  lastReceipt.value = result.receipt
  lastAdvice.value =
    result.receipt.outcome === '可开工'
      ? `下一班可以开始 ${result.receipt.pointNo} 放样`
      : '整线待核，新版齐备前两个点都不能开始'
  refresh()
}
</script>
