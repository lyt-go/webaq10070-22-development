<template>
  <section class="deploy-evidence-panel card" data-testid="deploy-evidence-panel">
    <header class="dep-panel-head">
      <div>
        <h3>镜像版本依据核对</h3>
        <p class="page-desc">
          使用镜像层比较页选定的比较结果，核对本次部署验证所选的镜像版本；台账记录这笔复核实际采用的依据，缺项与后来材料的来历逐笔留痕，新核验不继承旧缺项。
        </p>
      </div>
      <RouterLink class="btn" data-testid="deploy-goto-compare" to="/docker/compare/3">打开两次构建证据对比</RouterLink>
    </header>

    <!-- 尚未选定比较结果 -->
    <div v-if="!state.selection" class="dep-prompt" data-testid="deploy-compare-prompt">
      <p>还没有选定比较结果。请先从「镜像层」列表进入 <strong>同层两次实际构建证据对比</strong>，选定一项比较结果后再回来核对镜像版本。</p>
      <RouterLink class="btn primary" data-testid="deploy-prompt-link" to="/docker/compare/3">去选定比较结果</RouterLink>
    </div>

    <template v-else>
      <!-- 已选定结果摘要 -->
      <div class="selection-summary" data-testid="deploy-selection-summary" :data-result="state.selection.resultId">
        <div class="summary-line">
          <span class="badge badge-green">已选定比较结果</span>
          <strong>{{ state.selection.resultTitle }}</strong>
        </div>
        <p class="summary-meta">
          比较会话 {{ selectedSession?.code }} · 被选镜像版本 {{ selectedSession?.imageVersion }} ·
          镜像层 {{ selectedSession?.layerCode }}
          <span class="mono">{{ selectedSession ? shortDigest(selectedSession.layerDigest) : '' }}</span>
          · 选定人 {{ state.selection.selectedBy }} · {{ state.selection.selectedAt }}
        </p>
      </div>

      <!-- 核对表单 -->
      <form class="check-form" @submit.prevent="runCheck">
        <label class="check-field">
          <span>部署验证记录（原部署复核）</span>
          <select v-model.number="deployRowId" data-testid="review-deploy-select">
            <option v-for="row in deployRows" :key="row.id" :value="Number(row.id)">
              #{{ row.id }} {{ row['稿件标识'] }} · {{ row['部署环境'] }} · {{ row.status }}
            </option>
          </select>
        </label>
        <label class="check-field">
          <span>被选镜像版本（镜像层）</span>
          <select v-model.number="layerRowId" data-testid="review-layer-select">
            <option v-for="row in dockerRows" :key="row.id" :value="Number(row.id)">
              {{ row['稿件标识'] }} · {{ row['创建指令'] }} · {{ shortDigest(String(row['层摘要'] ?? '')) }}
            </option>
          </select>
        </label>
        <button class="btn primary" type="submit" data-testid="run-image-check">用比较结果核对镜像版本</button>
      </form>
      <p v-if="checkMessage" class="panel-message" :class="{ ok: checkOk }" data-testid="review-check-message">{{ checkMessage }}</p>

      <!-- 原部署复核 -->
      <article v-if="originalReview" class="review-card" data-testid="review-original" :data-review-id="originalReview.id">
        <header class="review-head">
          <div>
            <h4>{{ originalReview.title }}</h4>
            <p class="review-sub">
              {{ originalReview.deployEnv }} · 验证脚本 {{ originalReview.deployScript }} · 复核编号 {{ originalReview.id }} ·
              建立于 {{ originalReview.createdAt }}
            </p>
          </div>
          <span class="badge" :class="statusBadgeClass(originalReview.status)" data-testid="review-status">
            {{ statusText(originalReview.status) }}
          </span>
        </header>

        <div class="version-check" :class="originalReview.versionMatched ? 'match' : 'mismatch'" data-testid="version-check-result">
          <strong>{{ originalReview.versionMatched ? '✓ 镜像版本核对一致' : '✗ 镜像版本核对不一致' }}</strong>
          <span>
            比较结果绑定 {{ originalReview.layerCode }} / {{ originalReview.imageVersion }}
            （<span class="mono">{{ shortDigest(originalReview.layerDigest) }}</span>）；
            本次选定依据：{{ originalReview.selectedResultTitle }}
          </span>
        </div>

        <h5 class="block-title">这次复核实际采用的依据（台账）</h5>
        <div class="table-scroll ledger-scroll">
          <table class="data-table ledger-table" data-testid="evidence-ledger">
            <thead>
              <tr><th>依据编号</th><th>所属批次</th><th>类型</th><th>依据名称</th><th>来源</th><th>取证阶段</th><th>状态</th></tr>
            </thead>
            <tbody>
              <tr v-for="(entry, index) in originalReview.ledger" :key="entry.evidenceId + index" :data-testid="`ledger-row-${index}`">
                <td class="mono">{{ entry.evidenceId }}</td>
                <td>{{ entry.batchCode }}</td>
                <td>{{ kindText(entry.kind) }}</td>
                <td>{{ entry.title }}<span v-if="entry.note" class="ledger-note">（{{ entry.note }}）</span></td>
                <td>{{ entry.source }}</td>
                <td>{{ entry.stage === 'supplement' ? '缓存补件' : '初次取证' }}</td>
                <td>
                  <span class="badge" :class="entry.state === 'supplemented' ? 'badge-yellow' : entry.state === 'complete' ? 'badge-green' : 'badge-red'">
                    {{ stateText(entry.state) }}
                  </span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <h5 class="block-title">本笔原核验留存的缺项</h5>
        <ul v-if="originalReview.gaps.length" class="gap-list" data-testid="review-gaps">
          <li v-for="gap in originalReview.gaps" :key="gap.id" :data-testid="`gap-${gap.id}`" :class="{ blocking: gap.blocking }">
            <div class="gap-head">
              <strong>{{ gap.title }}</strong>
              <span class="badge" :class="gap.blocking ? 'badge-red' : 'badge-yellow'">
                {{ gap.blocking ? '阻塞确认' : '留档缺项（不阻塞本次选定依据）' }}
              </span>
              <span class="gap-time">{{ gap.openedAt }}</span>
            </div>
            <p>{{ gap.detail }}</p>
            <p v-if="gap.resolution" class="gap-resolution">闭合来历：{{ gap.resolution }}</p>
          </li>
        </ul>
        <p v-else class="no-gap" data-testid="review-no-gaps">本笔核验无缺项。</p>

        <h5 class="block-title">后来材料的来历（不改写原台账与缺项）</h5>
        <ul v-if="originalReview.laterMaterials.length" class="later-list" data-testid="later-materials">
          <li v-for="mat in originalReview.laterMaterials" :key="mat.supplementId" :data-testid="`later-material-${mat.supplementId}`">
            <div class="gap-head">
              <strong>{{ mat.code }}</strong>
              <span class="badge badge-blue">后来材料</span>
              <span class="gap-time">{{ mat.arrivedAt }}</span>
            </div>
            <p class="later-origin">{{ mat.origin }}</p>
            <p>{{ mat.statement }}</p>
          </li>
        </ul>
        <p v-else class="no-gap" data-testid="later-materials-empty">暂无后来到达的补件材料。</p>

        <div class="review-actions">
          <button class="btn primary" type="button" data-testid="complete-original-review" @click="completeOriginal">
            完成原部署复核并确认 {{ originalReview.deployCode }}
          </button>
          <button class="btn" type="button" data-testid="goto-start-new" @click="startNew">
            补一次新核验采用缓存补件
          </button>
          <span v-if="actionMessage" class="panel-message" :class="{ ok: actionOk }" data-testid="original-review-message">{{ actionMessage }}</span>
        </div>
      </article>
      <div v-else class="review-placeholder" data-testid="original-review-placeholder">
        尚未对所选部署记录执行镜像版本核对；点击上方「用比较结果核对镜像版本」生成依据台账。
      </div>

      <!-- 新核验（下一笔） -->
      <section class="new-review-zone" data-testid="new-review-zone">
        <div class="new-head">
          <div>
            <h4>下一笔：采用补件的新发布核验</h4>
            <p class="page-desc">
              若采用缓存补件需要补一次新的核验，系统会新建一笔部署验证与独立台账；原核验的旧缺项不会带入本次新发布结果。
            </p>
          </div>
          <button class="btn primary" type="button" data-testid="start-new-review" :disabled="Boolean(newReview)" @click="startNew">
            {{ newReview ? '新核验已发起' : '发起新核验（采用缓存补件）' }}
          </button>
        </div>
        <p v-if="newMessage" class="panel-message" :class="{ ok: newOk }" data-testid="new-review-message">{{ newMessage }}</p>

        <article v-if="newReview" class="review-card new-card" data-testid="review-new" :data-review-id="newReview.id">
          <header class="review-head">
            <div>
              <h4>{{ newReview.title }}</h4>
              <p class="review-sub">{{ newReview.deployEnv }} · {{ newReview.deployScript }} · 复核编号 {{ newReview.id }}</p>
            </div>
            <span class="badge" :class="statusBadgeClass(newReview.status)" data-testid="new-review-status">{{ statusText(newReview.status) }}</span>
          </header>
          <div class="version-check match" data-testid="new-version-check">
            <strong>✓ 新核验镜像版本核对一致</strong>
            <span>依据：{{ newReview.selectedResultTitle }}</span>
          </div>
          <h5 class="block-title">新核验实际采用的依据（含缓存补件）</h5>
          <div class="table-scroll ledger-scroll">
            <table class="data-table ledger-table">
              <thead>
                <tr><th>依据编号</th><th>所属批次</th><th>类型</th><th>依据名称</th><th>取证阶段</th><th>状态</th></tr>
              </thead>
              <tbody>
                <tr v-for="(entry, index) in newReview.ledger" :key="entry.evidenceId + index" :data-testid="`new-ledger-row-${index}`">
                  <td class="mono">{{ entry.evidenceId }}</td>
                  <td>{{ entry.batchCode }}</td>
                  <td>{{ kindText(entry.kind) }}</td>
                  <td>{{ entry.title }}</td>
                  <td>{{ entry.stage === 'supplement' ? '缓存补件' : '初次取证' }}</td>
                  <td><span class="badge" :class="entry.state === 'supplemented' ? 'badge-yellow' : 'badge-green'">{{ stateText(entry.state) }}</span></td>
                </tr>
              </tbody>
            </table>
          </div>
          <h5 class="block-title">新核验缺项（独立计算）</h5>
          <ul v-if="newReview.gaps.length" class="gap-list" data-testid="new-review-gaps">
            <li v-for="gap in newReview.gaps" :key="gap.id" :data-testid="`new-gap-${gap.id}`">
              <strong>{{ gap.title }}</strong>
              <p>{{ gap.detail }}</p>
            </li>
          </ul>
          <p v-else class="no-gap" data-testid="new-review-no-gaps">本次新核验无遗留缺项：原核验的旧缺项未带入本笔结果。</p>
          <div class="review-actions">
            <button class="btn primary" type="button" data-testid="complete-new-review" @click="completeNew">
              完成新核验并确认 {{ newReview.deployCode }}
            </button>
            <span v-if="newCompleteMessage" class="panel-message" :class="{ ok: newCompleteOk }" data-testid="complete-new-message">{{ newCompleteMessage }}</span>
          </div>
        </article>
      </section>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'

import { listRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'
import { SCENARIO_DEPLOY_ROW_ID, SCENARIO_LAYER_ROW_ID, shortDigest, type ReviewRecord } from '@/domain/build-compare'
import {
  ENTRIES_CHANGED_EVENT,
  completeReview,
  runOriginalImageCheck,
  startNewVerification,
  workspaceSnapshot,
} from '@/api/evidence-service'

const state = ref(workspaceSnapshot())
const deployRows = ref<EntryRow[]>(listRows('deploy'))
const dockerRows = ref<EntryRow[]>(listRows('docker'))

const deployRowId = ref<number>(
  deployRows.value.some((r) => Number(r.id) === SCENARIO_DEPLOY_ROW_ID)
    ? SCENARIO_DEPLOY_ROW_ID
    : Number(deployRows.value.find((r) => r.status === '待确认')?.id ?? deployRows.value[0]?.id ?? 1),
)
const layerRowId = ref<number>(
  state.value.selection?.sessionId
    ? state.value.sessions[0]?.layerRowId ?? SCENARIO_LAYER_ROW_ID
    : SCENARIO_LAYER_ROW_ID,
)

const checkMessage = ref('')
const checkOk = ref(false)
const actionMessage = ref('')
const actionOk = ref(false)
const newMessage = ref('')
const newOk = ref(false)
const newCompleteMessage = ref('')
const newCompleteOk = ref(false)

const selectedSession = computed(() => {
  const sel = state.value.selection
  return state.value.sessions.find((s) => s.id === sel?.sessionId) ?? state.value.sessions[0] ?? null
})

const originalReview = computed<ReviewRecord | undefined>(() =>
  state.value.reviews.find((r) => r.round === 'original' && r.deployRowId === deployRowId.value),
)
const newReview = computed<ReviewRecord | undefined>(() => state.value.reviews.find((r) => r.round === 'new'))

function refresh() {
  state.value = workspaceSnapshot()
  deployRows.value = listRows('deploy')
  dockerRows.value = listRows('docker')
}

function runCheck() {
  checkMessage.value = ''
  const result = runOriginalImageCheck({ deployRowId: deployRowId.value, layerRowId: layerRowId.value })
  checkOk.value = result.ok
  checkMessage.value = result.message
  refresh()
}

function completeOriginal() {
  actionMessage.value = ''
  actionOk.value = false
  const review = originalReview.value
  if (!review) return
  const result = completeReview(review.id)
  actionOk.value = result.ok
  actionMessage.value = result.message
  refresh()
}

function startNew() {
  newMessage.value = ''
  const result = startNewVerification()
  newOk.value = result.ok
  newMessage.value = result.message
  refresh()
}

function completeNew() {
  newCompleteMessage.value = ''
  newCompleteOk.value = false
  const review = newReview.value
  if (!review) return
  const result = completeReview(review.id)
  newCompleteOk.value = result.ok
  newCompleteMessage.value = result.message
  refresh()
}

function onEntriesChanged() {
  refresh()
}

onMounted(() => {
  window.addEventListener(ENTRIES_CHANGED_EVENT, onEntriesChanged)
  // 场景开场经办人已选定第一轮结果：进入部署验证即自动完成一次镜像版本核对，
  // 让复核台账与留档缺项立即可查；用户仍可切换记录后重新核对。
  if (state.value.selection) {
    runOriginalImageCheck({ deployRowId: deployRowId.value, layerRowId: layerRowId.value })
    refresh()
  }
})

onUnmounted(() => {
  window.removeEventListener(ENTRIES_CHANGED_EVENT, onEntriesChanged)
})

function kindText(kind: string): string {
  return kind === 'layer' ? '层证据' : kind === 'cache' ? '缓存证据' : '构建回执'
}
function stateText(s: string): string {
  return s === 'complete' ? '完整' : s === 'supplemented' ? '补件证明' : s === 'empty' ? '为空' : s
}
function statusText(status: ReviewRecord['status']): string {
  return status === 'confirmed' ? '已确认交验' : status === 'ready' ? '达到可交验条件' : '未达交验条件'
}
function statusBadgeClass(status: ReviewRecord['status']): string {
  return status === 'confirmed' ? 'badge-green' : status === 'ready' ? 'badge-blue' : 'badge-red'
}
</script>

<style scoped>
.deploy-evidence-panel { border-left: 4px solid #175849; }
.dep-panel-head { display: flex; justify-content: space-between; gap: 16px; align-items: flex-start; flex-wrap: wrap; margin-bottom: 14px; }
.dep-panel-head h3 { margin: 0 0 4px; font-size: 17px; }
.dep-prompt { border: 1px dashed var(--border); border-radius: 10px; padding: 18px; background: #fafbfc; display: flex; flex-direction: column; gap: 12px; align-items: flex-start; }
.selection-summary { background: #eef5ea; border: 1px solid #cddcc6; border-radius: 10px; padding: 12px 16px; margin-bottom: 14px; }
.summary-line { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; font-size: 14px; }
.summary-meta { margin: 8px 0 0; font-size: 12.5px; color: #3f574c; line-height: 1.7; }
.check-form { display: grid; grid-template-columns: 1fr 1fr auto; gap: 12px; align-items: end; background: #fff; border: 1px solid var(--border); border-radius: 10px; padding: 14px; margin-bottom: 12px; }
.check-field { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--muted); }
.check-field select { font: inherit; padding: 8px 10px; border: 1px solid #9eafa4; border-radius: 6px; background: #fff; min-width: 0; }
.panel-message { font-size: 13px; padding: 8px 12px; border-radius: 6px; background: #fef3c7; color: #92400e; margin: 8px 0; display: inline-block; }
.panel-message.ok { background: #dcfce7; color: #166534; }
.review-card { border: 1px solid var(--border); border-radius: 12px; padding: 16px 18px; margin-top: 14px; background: #fff; }
.new-card { border-color: #9fc3b2; background: #fbfdfb; }
.review-head { display: flex; justify-content: space-between; gap: 12px; align-items: flex-start; flex-wrap: wrap; }
.review-head h4 { margin: 0 0 4px; font-size: 15.5px; }
.review-sub { margin: 0; font-size: 12px; color: var(--muted); }
.version-check { display: flex; flex-direction: column; gap: 4px; border-radius: 8px; padding: 10px 14px; margin: 12px 0; font-size: 13px; }
.version-check.match { background: #dcfce7; color: #166534; }
.version-check.mismatch { background: #fee2e2; color: #991b1b; }
.block-title { font-size: 13.5px; margin: 16px 0 8px; color: #344e40; }
.ledger-scroll { max-height: 320px; overflow: auto; border: 1px solid var(--border); border-radius: 8px; }
.ledger-table th { position: sticky; top: 0; z-index: 1; }
.ledger-table td { white-space: normal; max-width: 320px; overflow: visible; text-overflow: clip; font-size: 12.5px; }
.ledger-note { color: var(--muted); font-size: 11.5px; }
.gap-list, .later-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
.gap-list li, .later-list li { border: 1px solid var(--border); border-radius: 8px; padding: 10px 14px; background: #fffdf5; }
.gap-list li.blocking { border-color: #f0a8a0; background: #fef2f2; }
.gap-head { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.gap-time { font-size: 11.5px; color: var(--muted); font-family: monospace; margin-left: auto; }
.gap-list p, .later-list p { margin: 6px 0 0; font-size: 12.5px; line-height: 1.65; }
.gap-resolution { color: #92400e; }
.later-origin { color: #3f574c; }
.no-gap { font-size: 12.5px; color: var(--muted); background: #f1f5f0; border-radius: 8px; padding: 10px 14px; margin: 0; }
.review-actions { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-top: 16px; }
.review-placeholder { border: 1px dashed var(--border); border-radius: 10px; padding: 22px; text-align: center; color: var(--muted); font-size: 13px; margin-top: 14px; }
.new-review-zone { margin-top: 22px; border-top: 2px dashed var(--border); padding-top: 18px; }
.new-head { display: flex; justify-content: space-between; gap: 16px; align-items: flex-start; flex-wrap: wrap; }
.new-head h4 { margin: 0 0 4px; font-size: 15.5px; }
@media (max-width: 900px) {
  .check-form { grid-template-columns: 1fr; }
  .gap-time { margin-left: 0; width: 100%; }
}
</style>
