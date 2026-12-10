<template>
  <section class="page compare-page" data-testid="build-compare-page">
    <header class="page-head">
      <div>
        <p class="crumb">
          <RouterLink class="link" data-testid="back-to-docker" to="/docker">← 返回镜像层列表</RouterLink>
          <span class="crumb-sep">/</span>
          <span>构建证据比对</span>
        </p>
        <h2>同层两次实际构建证据对比</h2>
        <p class="page-desc">
          对同一镜像层的两轮不同构建批次，核对镜像层清单证据与构建缓存复用结果；选定比较结果后，部署验证可据此核对被选镜像版本。
        </p>
      </div>
      <div class="page-actions">
        <label class="layer-switch">
          <span>被比较镜像层</span>
          <select :value="routeLayerId" data-testid="compare-layer-select" @change="onLayerChange">
            <option v-for="row in dockerRows" :key="row.id" :value="String(row.id)">
              {{ row['稿件标识'] }} · {{ String(row['创建指令']) }} · {{ String(row['层摘要']).slice(0, 18) }}…
            </option>
          </select>
        </label>
        <RouterLink class="btn" data-testid="compare-to-deploy" to="/deploy">前往部署验证核对镜像版本</RouterLink>
      </div>
    </header>

    <!-- 该层没有登记两轮批次证据时的空态 -->
    <div v-if="!session" class="compare-empty card" data-testid="compare-no-session">
      <h3>该镜像层暂未登记两轮构建证据</h3>
      <p>
        镜像层 {{ routeLayerCode || `#${routeLayerId}` }} 的清单已存在，但还没有两次实际构建批次的比对材料。
        示例场景为 DOCK-0003（RUN npm ci --production）的两轮批次。
      </p>
      <RouterLink class="btn primary" data-testid="open-scenario-session" to="/docker/compare/3">
        打开 DOCK-0003 两次构建证据
      </RouterLink>
    </div>

    <template v-else>
      <!-- 被比较的镜像层清单上下文 -->
      <section class="card layer-context" data-testid="compare-layer-context">
        <div class="context-main">
          <div class="context-title">
            <span class="badge badge-green">{{ session.layerCode }}</span>
            <strong>{{ session.instruction }}</strong>
            <span class="badge badge-gray">镜像版本 {{ session.imageVersion }}</span>
            <span class="badge" :class="dockerLayer?.status === '已确认' ? 'badge-green' : 'badge-yellow'" data-testid="context-layer-status">
              清单状态：{{ dockerLayer?.status ?? '未知' }}
            </span>
          </div>
          <p class="mono digest" data-testid="compare-layer-digest">{{ session.layerDigest }}</p>
          <p class="context-meta">层体积 {{ session.layerSize }} · 两轮批次产出同一层摘要 · 经办人 {{ session.batches[0]?.builder }}</p>
        </div>
        <div class="context-action">
          <button
            class="btn primary"
            type="button"
            data-testid="compare-confirm-layer"
            :disabled="!state.selection"
            @click="confirmLayer"
          >
            用选定结果确认镜像层
          </button>
          <p v-if="!state.selection" class="hint-text">需先在下方选定一项比较结果</p>
          <p v-if="actionMessage" class="action-message" :class="{ ok: actionOk }" data-testid="compare-action-message">
            {{ actionMessage }}
          </p>
        </div>
      </section>

      <!-- 模块清单对照：镜像层清单 + 构建缓存清单 -->
      <details class="cross-module-panel manifest-panel" open>
        <summary>模块清单对照（镜像层清单 / 构建缓存清单）</summary>
        <div class="manifest-grid">
          <div class="manifest-col">
            <h4>镜像层清单 docker</h4>
            <table class="data-table">
              <thead><tr><th>稿件标识</th><th>创建指令</th><th>层体积</th><th>状态</th></tr></thead>
              <tbody>
                <tr v-for="row in dockerRows" :key="row.id" :data-testid="`manifest-docker-${row.id}`" :class="{ active: Number(row.id) === session.layerRowId }">
                  <td>{{ row['稿件标识'] }}</td>
                  <td>{{ row['创建指令'] }}</td>
                  <td>{{ row['层体积'] }}</td>
                  <td>{{ row.status }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="manifest-col">
            <h4>构建缓存清单 cache2</h4>
            <table class="data-table">
              <thead><tr><th>缓存键</th><th>命中次数</th><th>失效规则</th><th>状态</th></tr></thead>
              <tbody>
                <tr v-for="row in cacheRows" :key="row.id" :data-testid="`manifest-cache-${row.id}`" :class="{ active: relatedCacheCodes.includes(String(row['稿件标识'])) }">
                  <td>{{ row['缓存键'] }}</td>
                  <td>{{ row['命中次数'] }}</td>
                  <td>{{ row['失效规则'] }}</td>
                  <td>{{ row.status }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </details>

      <!-- 两轮实际构建证据 -->
      <h3 class="section-title">两次实际构建证据</h3>
      <div class="batch-grid">
        <article
          v-for="batch in session.batches"
          :key="batch.id"
          class="card batch-card"
          :data-testid="`batch-${batch.round}`"
          :data-batch="batch.batchCode"
        >
          <header class="batch-head">
            <div>
              <h4 :data-testid="`batch-${batch.round}-title`">{{ batch.roundLabel }} · {{ batch.batchCode }}</h4>
              <p class="batch-meta">
                流水线 {{ batch.pipelineRun }} · 经办人 {{ batch.builder }} · {{ batch.startedAt }} ~ {{ batch.finishedAt }}
              </p>
            </div>
            <span class="build-status passed">构建已完成</span>
          </header>

          <section class="evidence-block">
            <h5>层证据</h5>
            <ul class="evidence-list">
              <li v-for="ev in batch.layerEvidence" :key="ev.id" :data-testid="`evidence-${ev.id}`">
                <div class="evidence-head">
                  <strong>{{ ev.title }}</strong>
                  <span class="badge badge-green">完整</span>
                </div>
                <p class="evidence-detail">{{ ev.detail }}</p>
                <p class="evidence-source">{{ ev.source }} · {{ ev.refCode }} · {{ ev.observedAt }}</p>
              </li>
            </ul>
            <p class="batch-note">{{ batch.completionNote }}</p>
          </section>

          <section class="evidence-block" :data-testid="`batch-${batch.round}-cache`">
            <h5>缓存复用情况</h5>
            <ul v-if="batch.cacheEvidence.length" class="evidence-list">
              <li v-for="ev in batch.cacheEvidence" :key="ev.id" :data-testid="`evidence-${ev.id}`">
                <div class="evidence-head">
                  <strong>{{ ev.title }}</strong>
                  <span class="badge" :class="ev.state === 'supplemented' ? 'badge-yellow' : 'badge-green'">
                    {{ ev.state === 'supplemented' ? '补件证明' : '完整结果' }}
                  </span>
                  <span v-if="typeof ev.hits === 'number'" class="badge badge-blue">命中 {{ ev.hits }}</span>
                </div>
                <p class="evidence-detail">{{ ev.detail }}</p>
                <p class="evidence-source">{{ ev.source }} · {{ ev.refCode }} · {{ ev.observedAt }}</p>
              </li>
            </ul>
            <div v-else class="cache-empty" data-testid="batch-2-cache-empty">
              <p><strong>缓存证据查询返回为空</strong></p>
              <p>该轮构建的缓存清单查询首次没有返回任何可查结果（空响应），暂时无法核对缓存复用；此时不能据此判定「未命中」或「未构建」。</p>
              <ul class="query-events">
                <li v-for="q in batch.cacheQueries" :key="q.id" :data-testid="`query-${q.id}`">
                  <span class="badge badge-gray">{{ q.queriedAt }}</span>
                  {{ q.summary }}
                </li>
              </ul>
            </div>
          </section>
        </article>
      </div>

      <!-- 取证时间线：空查询 → 补件到达 -->
      <section class="card timeline-card" data-testid="evidence-timeline">
        <h3>取证时间线与材料来历</h3>
        <ol class="trace-timeline">
          <li v-for="q in timelineEvents" :key="q.key" :data-testid="`timeline-${q.key}`">
            <span class="trace-time">{{ q.time }}</span>
            <span class="trace-dot" :class="q.tone"></span>
            <div class="trace-body">
              <strong>{{ q.title }}</strong>
              <p>{{ q.detail }}</p>
            </div>
          </li>
        </ol>
      </section>

      <!-- 缓存补件 -->
      <section class="card supplement-panel" data-testid="supplement-panel">
        <div class="supplement-head">
          <div>
            <h3>缓存补件</h3>
            <p class="page-desc">补件到达后在此登记其来历与证明结论；补件只追加证据，不改写初次空查询的缺项事实。</p>
          </div>
          <button
            v-if="!session.supplements.length"
            class="btn primary"
            type="button"
            data-testid="arrive-supplement"
            @click="arriveSupplement"
          >
            缓存补件到达：登记补件
          </button>
          <span v-else class="badge badge-green" data-testid="supplement-registered">补件已登记</span>
        </div>
        <article
          v-for="sup in session.supplements"
          :key="sup.id"
          class="supplement-card"
          data-testid="supplement-card"
        >
          <div class="supplement-title-row">
            <strong data-testid="supplement-code">{{ sup.code }}</strong>
            <span class="badge badge-yellow">后来材料</span>
            <span class="badge" :class="sup.provesCacheMiss ? 'badge-red' : 'badge-gray'">证明缓存未命中</span>
            <span class="badge badge-green">证明新构建已完成</span>
          </div>
          <dl class="supplement-dl">
            <div><dt>到达时间</dt><dd data-testid="supplement-arrived">{{ sup.arrivedAt }}</dd></div>
            <div><dt>来历</dt><dd data-testid="supplement-origin">{{ sup.sourceOrigin }}</dd></div>
          </dl>
          <p class="supplement-statement" data-testid="supplement-conclusion">{{ sup.statement }}</p>
        </article>
      </section>

      <!-- 选定比较结果 -->
      <section class="card selection-card" data-testid="result-selection">
        <h3>选定比较结果</h3>
        <p class="page-desc">选定后结果会持久化，部署验证页将用它核对被选的镜像版本。</p>
        <fieldset class="option-list">
          <label
            v-for="option in options"
            :key="option.id"
            class="option-item"
            :class="{ disabled: !option.available, checked: choice === option.id }"
          >
            <input
              v-model="choice"
              type="radio"
              name="compare-result"
              :value="option.id"
              :data-testid="`result-option-${option.id}`"
              :disabled="!option.available"
            />
            <span class="option-body">
              <strong>{{ option.title }}<em v-if="!option.available" class="option-lock">（等待缓存补件到达）</em></strong>
              <span>{{ option.description }}</span>
            </span>
          </label>
        </fieldset>
        <div class="selection-actions">
          <label class="operator-field">
            <span>经办人</span>
            <input v-model="operator" data-testid="selection-operator" placeholder="经办人姓名" />
          </label>
          <button class="btn primary" type="button" data-testid="choose-result" @click="chooseResult">
            选定比较结果
          </button>
          <span v-if="state.selection && state.selection.sessionId === session.id" class="selection-saved" data-testid="selection-state" :data-result="state.selection.resultId">
            已选定：{{ state.selection.resultTitle }}（{{ state.selection.selectedBy }} · {{ state.selection.selectedAt }}）
          </span>
        </div>
        <p v-if="selectionMessage" class="action-message" :class="{ ok: selectionOk }" data-testid="selection-message">
          {{ selectionMessage }}
        </p>
      </section>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { listRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'
import {
  availableResultOptions,
  OPERATOR_DEFAULT,
  SCENARIO_LAYER_ROW_ID,
  type ResultOptionId,
  type TimelineLike,
} from '@/domain/build-compare'
import {
  arriveCacheSupplement,
  chooseComparisonResult,
  confirmLayerFromComparison,
  workspaceSnapshot,
} from '@/api/evidence-service'

const route = useRoute()
const router = useRouter()

const routeLayerId = computed(() => {
  const raw = route.params.layerId ?? route.query.layerId
  const n = Number(Array.isArray(raw) ? raw[0] : raw)
  return Number.isFinite(n) && n > 0 ? n : SCENARIO_LAYER_ROW_ID
})
const routeLayerCode = computed(() => {
  const row = dockerRows.value.find((r) => Number(r.id) === routeLayerId.value)
  return row ? String(row['稿件标识'] ?? '') : ''
})

const state = ref(workspaceSnapshot())
const dockerRows = ref<EntryRow[]>(listRows('docker'))
const cacheRows = ref<EntryRow[]>(listRows('cache2'))

const session = computed(() => {
  if (routeLayerId.value) {
    return state.value.sessions.find((s) => s.layerRowId === routeLayerId.value) ?? null
  }
  return state.value.sessions[0] ?? null
})

const dockerLayer = computed(() =>
  session.value ? dockerRows.value.find((r) => Number(r.id) === session.value!.layerRowId) : undefined,
)

const relatedCacheCodes = ['CACH-0001', 'CACH-0002']

const options = computed(() => (session.value ? availableResultOptions(session.value) : []))

const initialSelection = state.value.selection
const choice = ref<ResultOptionId>(
  initialSelection && (!session.value || initialSelection.sessionId === session.value.id)
    ? initialSelection.resultId
    : 'first-complete',
)
const operator = ref(initialSelection?.selectedBy ?? OPERATOR_DEFAULT)

const actionMessage = ref('')
const actionOk = ref(false)
const selectionMessage = ref('')
const selectionOk = ref(false)

const timelineEvents = computed<TimelineLike[]>(() => {
  if (!session.value) return []
  const events: TimelineLike[] = []
  for (const batch of session.value.batches) {
    for (const q of batch.cacheQueries) {
      events.push({
        key: q.id,
        time: q.queriedAt,
        tone: q.outcome === 'empty' ? 'warn' : q.outcome === 'miss' ? 'warn' : 'ok',
        title: `${batch.roundLabel}缓存查询：${q.outcome === 'hit' ? '返回完整结果' : q.outcome === 'empty' ? '返回为空' : '缓存未命中'}`,
        detail: q.summary,
      })
    }
  }
  for (const sup of session.value.supplements) {
    events.push({
      key: sup.id,
      time: sup.arrivedAt,
      tone: 'supp',
      title: `缓存补件 ${sup.code} 到达（来历已登记）`,
      detail: sup.statement,
    })
  }
  return events.sort((a, b) => String(a.time).localeCompare(String(b.time)))
})

function refreshWorkspace() {
  state.value = workspaceSnapshot()
  dockerRows.value = listRows('docker')
  cacheRows.value = listRows('cache2')
  const sel = state.value.selection
  if (sel && session.value && sel.sessionId === session.value.id) {
    choice.value = sel.resultId
    operator.value = sel.selectedBy
  }
}

function switchLayer(value: string) {
  void router.push(`/docker/compare/${value}`)
}

function onLayerChange(event: Event) {
  switchLayer((event.target as HTMLSelectElement).value)
}

function chooseResult() {
  selectionMessage.value = ''
  selectionOk.value = false
  if (!session.value) return
  const result = chooseComparisonResult(session.value.id, choice.value, operator.value)
  selectionOk.value = result.ok
  selectionMessage.value = result.message
  refreshWorkspace()
}

function arriveSupplement() {
  actionMessage.value = ''
  const result = arriveCacheSupplement(session.value?.id)
  actionOk.value = result.ok
  actionMessage.value = result.message
  refreshWorkspace()
}

function confirmLayer() {
  actionMessage.value = ''
  const layerId = session.value?.layerRowId ?? 0
  const result = confirmLayerFromComparison(layerId)
  actionOk.value = result.ok
  actionMessage.value = result.message
  refreshWorkspace()
}
</script>

<style scoped>
.crumb { font-size: 13px; color: var(--muted); margin: 0 0 6px; display: flex; gap: 8px; align-items: center; }
.crumb-sep { color: #9aa7a0; }
.layer-switch { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--muted); }
.layer-switch select { min-width: 280px; }
.card { background: #fff; border: 1px solid var(--border); border-radius: 12px; padding: 18px 20px; margin-bottom: 16px; }
.compare-empty { text-align: center; padding: 48px 20px; }
.compare-empty h3 { margin-top: 0; }
.layer-context { display: flex; justify-content: space-between; gap: 20px; align-items: flex-start; flex-wrap: wrap; border-left: 4px solid #708c70; }
.context-title { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; font-size: 15px; }
.digest { font-size: 12.5px; word-break: break-all; background: #f4f7f4; border-radius: 6px; padding: 8px 10px; margin: 10px 0 6px; }
.context-meta { margin: 0; font-size: 12.5px; color: var(--muted); }
.context-action { min-width: 240px; text-align: right; }
.hint-text { font-size: 12px; color: var(--muted); margin: 6px 0 0; }
.action-message { font-size: 13px; margin: 8px 0 0; padding: 8px 10px; border-radius: 6px; background: #fef3c7; color: #92400e; }
.action-message.ok { background: #dcfce7; color: #166534; }
.manifest-panel { margin-bottom: 16px; }
.manifest-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-top: 10px; }
.manifest-col h4 { margin: 4px 0 8px; font-size: 14px; color: #344e40; }
.manifest-col .data-table td { white-space: normal; max-width: none; overflow: visible; text-overflow: clip; }
.manifest-col tr.active td { background: #eef5ea; font-weight: 600; }
.section-title { font-size: 18px; margin: 22px 0 12px; }
.batch-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
.batch-card { margin-bottom: 0; }
.batch-head { display: flex; justify-content: space-between; gap: 12px; align-items: flex-start; border-bottom: 1px solid var(--border); padding-bottom: 10px; margin-bottom: 12px; }
.batch-head h4 { margin: 0 0 4px; font-size: 15px; }
.batch-meta { margin: 0; font-size: 12px; color: var(--muted); }
.evidence-block + .evidence-block { margin-top: 14px; }
.evidence-block h5 { margin: 0 0 8px; font-size: 13px; color: #344e40; }
.evidence-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
.evidence-list li { border: 1px solid var(--border); border-radius: 8px; padding: 10px 12px; background: #fbfdfb; }
.evidence-head { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.evidence-detail { margin: 6px 0 4px; font-size: 13px; line-height: 1.65; }
.evidence-source { margin: 0; font-size: 11.5px; color: var(--muted); }
.batch-note { font-size: 12px; color: var(--muted); margin: 8px 0 0; }
.cache-empty { border: 1px dashed #ca8a04; background: #fffbeb; border-radius: 8px; padding: 12px 14px; }
.cache-empty p { margin: 4px 0; font-size: 13px; line-height: 1.6; }
.query-events { list-style: none; margin: 8px 0 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.query-events li { font-size: 12px; display: flex; gap: 8px; align-items: flex-start; }
.timeline-card h3, .supplement-panel h3, .selection-card h3 { margin: 0 0 10px; font-size: 16px; }
.trace-timeline { list-style: none; margin: 0; padding: 0; }
.trace-timeline li { display: flex; gap: 12px; position: relative; padding: 0 0 16px; }
.trace-timeline li:last-child { padding-bottom: 0; }
.trace-time { width: 132px; flex-shrink: 0; font-size: 12px; color: var(--muted); padding-top: 2px; font-family: "IBM Plex Mono", monospace; }
.trace-dot { width: 12px; height: 12px; border-radius: 50%; margin-top: 4px; flex-shrink: 0; background: #94a3b8; border: 2px solid #fff; box-shadow: 0 0 0 1px var(--border); z-index: 1; }
.trace-dot.ok { background: #16a34a; }
.trace-dot.warn { background: #d97706; }
.trace-dot.supp { background: #1f6feb; }
.trace-body strong { font-size: 13.5px; }
.trace-body p { margin: 3px 0 0; font-size: 12.5px; color: var(--muted); line-height: 1.6; }
.supplement-head { display: flex; justify-content: space-between; gap: 16px; align-items: flex-start; margin-bottom: 12px; }
.supplement-card { border: 1px solid #e7c873; background: #fffdf5; border-radius: 10px; padding: 14px 16px; margin-top: 12px; }
.supplement-title-row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.supplement-dl { display: grid; grid-template-columns: 120px 1fr; gap: 6px 12px; margin: 10px 0; }
.supplement-dl dt { font-size: 12px; color: var(--muted); }
.supplement-dl dd { margin: 0; font-size: 13px; line-height: 1.6; }
.supplement-statement { margin: 0; font-size: 13px; line-height: 1.7; }
.selection-card { border-left: 4px solid var(--brand); }
.option-list { border: 0; margin: 0 0 14px; padding: 0; display: flex; flex-direction: column; gap: 10px; }
.option-item { display: flex; gap: 12px; border: 1px solid var(--border); border-radius: 10px; padding: 12px 14px; cursor: pointer; background: #fff; }
.option-item.checked { border-color: var(--brand); box-shadow: 0 0 0 1px var(--brand) inset; background: #f5f9ff; }
.option-item.disabled { opacity: 0.55; cursor: not-allowed; }
.option-item input { margin-top: 3px; min-height: auto; }
.option-body { display: flex; flex-direction: column; gap: 4px; font-size: 13px; line-height: 1.6; }
.option-lock { font-style: normal; font-size: 12px; color: var(--muted); font-weight: 400; }
.selection-actions { display: flex; gap: 12px; align-items: flex-end; flex-wrap: wrap; }
.operator-field { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--muted); }
.operator-field input { width: 160px; }
.selection-saved { font-size: 13px; color: #166534; background: #dcfce7; border-radius: 999px; padding: 7px 14px; }
@media (max-width: 960px) {
  .batch-grid, .manifest-grid { grid-template-columns: 1fr; }
  .context-action { text-align: left; min-width: 0; }
  .supplement-dl { grid-template-columns: 1fr; gap: 2px; }
}
</style>
