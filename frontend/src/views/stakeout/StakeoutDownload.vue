<template>
  <div class="modal-backdrop" data-testid="download-modal">
    <div class="modal">
      <h3>结果下载 — {{ planNo }}</h3>
      <p class="page-desc">用计划号、参考点登记与采用版本确认目标坐标；只有点击下载、文件进入浏览器下载列表，才算正式发放。</p>

      <p v-if="!ready" class="empty-state">交付数据加载中…</p>
      <template v-else>
        <p v-if="confirmation && confirmation.problems.length" class="error-text" data-testid="plan-problems">
          {{ confirmation.problems.join('；') }}
        </p>

        <table class="data-table">
          <thead>
            <tr>
              <th>点号</th>
              <th>目标坐标</th>
              <th>确认结果</th>
              <th>下载</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="item in confirmation?.points ?? []" :key="item.pointNo" :data-testid="`confirm-${item.pointNo}`">
              <td>{{ item.pointNo }}</td>
              <td>{{ item.point ? `${item.point.x}, ${item.point.y}` : '—' }}</td>
              <td>
                <span v-if="item.ok" class="ok-text">已确认（{{ item.point?.controlReg }} ｜ {{ item.point?.version }}）</span>
                <span v-else-if="hasIssuance(item.pointNo)" class="ok-text">已发放快照，可继续领取同一份成果</span>
                <span v-else class="error-text">{{ item.problems.join('；') }}</span>
              </td>
              <td>
                <button
                  class="btn primary"
                  type="button"
                  :disabled="!item.ok && !hasIssuance(item.pointNo)"
                  :data-testid="`download-${item.pointNo}`"
                  @click="download(item.pointNo)"
                >
                  下载坐标成果
                </button>
              </td>
            </tr>
          </tbody>
        </table>

        <p v-if="errorMessage" class="error-text" data-testid="download-error">{{ errorMessage }}</p>
        <p v-if="notice" class="ok-text" data-testid="download-notice">{{ notice }}</p>

        <section v-if="issuances.length" class="delivery-section">
          <h4>已发放成果</h4>
          <table class="data-table">
            <thead>
              <tr>
                <th>发放编号</th>
                <th>点号</th>
                <th>目标X</th>
                <th>目标Y</th>
                <th>参考点登记</th>
                <th>采用版本</th>
                <th>状态</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="item in issuances" :key="item.id" :data-testid="`issuance-${item.id}`">
                <td>{{ item.id }}</td>
                <td>{{ item.pointNo }}</td>
                <td>{{ item.x }}</td>
                <td>{{ item.y }}</td>
                <td>{{ item.controlReg }}</td>
                <td>{{ item.version }}</td>
                <td>{{ item.status }}</td>
              </tr>
            </tbody>
          </table>
        </section>

        <section v-if="receipts.length" class="delivery-section">
          <h4>交接回执（复核）</h4>
          <table class="data-table">
            <thead>
              <tr>
                <th>回执编号</th>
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

      <div class="page-actions">
        <button class="btn" type="button" data-testid="close-download" @click="emit('close')">关闭</button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'

import type { Issuance, PlanConfirmation, Receipt } from '@/domain/stakeout'

const props = defineProps<{ planNo: string }>()
const emit = defineEmits<{ close: [] }>()

type StakeoutService = typeof import('@/domain/stakeout')

const ready = ref(false)
const service = ref<StakeoutService | null>(null)
const confirmation = ref<PlanConfirmation | null>(null)
const issuances = ref<Issuance[]>([])
const receipts = ref<Receipt[]>([])
const errorMessage = ref('')
const notice = ref('')

function refresh() {
  const svc = service.value
  if (!svc) return
  confirmation.value = svc.confirmPlan(props.planNo)
  issuances.value = svc.listIssuances(props.planNo)
  receipts.value = svc.listReceipts(props.planNo)
}

function hasIssuance(pointNo: string): boolean {
  return issuances.value.some((item) => item.pointNo === pointNo)
}

onMounted(async () => {
  service.value = await import('@/domain/stakeout')
  ready.value = true
  refresh()
})

function saveFile(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  URL.revokeObjectURL(url)
}

function download(pointNo: string) {
  const svc = service.value
  if (!svc) return
  errorMessage.value = ''
  notice.value = ''
  const result = svc.issueDownload(props.planNo, pointNo)
  if (!result.ok || !result.filename || !result.content) {
    errorMessage.value = result.message
    return
  }
  // 到这里文件才会进入浏览器下载列表，交付正式生效。
  saveFile(result.filename, result.content)
  notice.value = result.message
  refresh()
}
</script>
