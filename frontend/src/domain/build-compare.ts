/**
 * 构建证据比对领域模型
 *
 * 业务背景：构建缓存(cache2)与镜像层(docker)各有自己的清单。部署人员需要从
 * 镜像层列表进入「同层两次构建批次」的证据对比页，核对两轮构建的层证据与缓存
 * 复用情况；选定比较结果后，部署验证(deploy)用这份结果核对被选镜像版本。
 *
 * 本模块只放类型、示例场景与纯计算，不碰 localStorage / Vue，便于复用与校验。
 * 持久化与状态流转在 src/api/evidence-service.ts。
 */

import type { EntryRow } from '@/data/types'

export const COMPARE_STORAGE_KEY = 'build-trace-desk:evidence-workspace:v1'

/** 场景锚点：种子数据中待确认的依赖安装层 DOCK-0003（RUN npm ci --production）。 */
export const SCENARIO_LAYER_ROW_ID = 3
/** 场景锚点：原部署复核 DEPL-0003（测试环境 e2e-check.sh，警告，赵强）。 */
export const SCENARIO_DEPLOY_ROW_ID = 3

export const OPERATOR_DEFAULT = '赵强'

export type EvidenceKind = 'layer' | 'cache' | 'build'
export type EvidenceState = 'complete' | 'empty' | 'supplemented'
export type EvidenceStage = 'initial' | 'supplement'

/** 单条可出示的构建证据（层证据 / 缓存取证 / 构建回执）。 */
export interface EvidenceRecord {
  id: string
  kind: EvidenceKind
  title: string
  detail: string
  /** 证据来源：清单名或取证通道。 */
  source: string
  /** 关联模块稿件标识 / 运行编号，如 DOCK-0003、CACH-0001、PIPE-1203。 */
  refCode?: string
  observedAt: string
  state: EvidenceState
  stage: EvidenceStage
  /** 缓存命中次数等可核对数值。 */
  hits?: number
}

/** 一次缓存查询的返回事件（用于保留「先返回为空」这一历史事实）。 */
export interface CacheQueryEvent {
  id: string
  batchId: string
  target: string
  queriedAt: string
  outcome: 'hit' | 'empty' | 'miss'
  summary: string
}

/** 后来到达的缓存补件及其来历。 */
export interface SupplementRecord {
  id: string
  code: string
  batchId: string
  arrivedAt: string
  /** 来历：补件由哪个通道/批次/经办人带来。 */
  sourceOrigin: string
  receivedBy: string
  /** 补件证明结论。 */
  statement: string
  provesCacheMiss: boolean
  provesBuildCompleted: boolean
  evidenceId: string
}

/** 同一镜像层的一轮实际构建批次。 */
export interface BuildBatch {
  id: 'BATCH-A' | 'BATCH-B'
  batchCode: string
  round: 1 | 2
  roundLabel: string
  builder: string
  startedAt: string
  finishedAt: string
  pipelineRun: string
  layerRowId: number
  layerCode: string
  layerDigest: string
  instruction: string
  buildCompleted: boolean
  completionNote: string
  layerEvidence: EvidenceRecord[]
  /** 批次级缓存取证：第二轮初次比对时为空数组（查询先返回为空）。 */
  cacheEvidence: EvidenceRecord[]
  cacheQueries: CacheQueryEvent[]
}

/** 比对中发现的缺项事实（始终保留在会话时间线上）。 */
export interface GapFact {
  id: string
  batchId: string
  title: string
  detail: string
  openedAt: string
}

/** 比较页可选定的比较结果。 */
export type ResultOptionId = 'first-complete' | 'second-empty' | 'supplemented-closed'

export interface ResultOption {
  id: ResultOptionId
  title: string
  description: string
  /** 是否需要缓存补件到达后才可选定。 */
  requiresSupplement: boolean
  /** 选定该结果时，本次依据是否齐备（用于部署复核的可交验判定）。 */
  basisComplete: boolean
}

export const RESULT_OPTIONS: ResultOption[] = [
  {
    id: 'first-complete',
    title: '以第一轮完整结果为准',
    description:
      '第一轮构建的层证据与缓存结果均可查且完整（npm-cache 命中 156 次、docker-layer-cache 命中 89 次），层摘要与 DOCK-0003 一致，可作为确认镜像与原部署复核的依据。',
    requiresSupplement: false,
    basisComplete: true,
  },
  {
    id: 'second-empty',
    title: '第二轮缓存为空，暂缓确认',
    description:
      '第二轮构建的缓存查询先返回为空，缓存复用情况无法核对，选定该结果时本次依据不足，不能完成部署交验。',
    requiresSupplement: false,
    basisComplete: false,
  },
  {
    id: 'supplemented-closed',
    title: '采用缓存补件，两轮证据闭合',
    description:
      '缓存补件证明第二轮该层此前为缓存未命中、新构建已完成且产出相同层摘要；两轮层证据与缓存取证闭合，可用于新发布的核验。',
    requiresSupplement: true,
    basisComplete: true,
  },
]

export function resultOption(id: ResultOptionId): ResultOption {
  return RESULT_OPTIONS.find((item) => item.id === id) ?? RESULT_OPTIONS[0]
}

export interface ComparisonSession {
  id: string
  code: string
  layerRowId: number
  layerCode: string
  layerDigest: string
  instruction: string
  layerSize: string
  /** 被核对的镜像版本（与种子世界的 3.2.0 发布线一致）。 */
  imageVersion: string
  batches: BuildBatch[]
  supplements: SupplementRecord[]
  gapFacts: GapFact[]
  createdAt: string
  updatedAt: string
}

/** 已选定的比较结果（跨页面持久化，部署验证据此核对镜像版本）。 */
export interface ComparisonSelection {
  sessionId: string
  resultId: ResultOptionId
  resultTitle: string
  selectedBy: string
  selectedAt: string
}

/** 部署复核台账中的一条依据（本次实际采用了哪些材料的快照）。 */
export interface LedgerEntry {
  evidenceId: string
  batchCode: string
  kind: EvidenceKind
  title: string
  source: string
  state: EvidenceState
  stage: EvidenceStage
  adoptedAt: string
  note?: string
}

/** 原核验留存的缺项。 */
export interface ReviewGap {
  id: string
  title: string
  detail: string
  openedAt: string
  /** 缺项是否永久留档（原核验的历史快照不被后来补件改写）。 */
  retained: boolean
  /** 该缺项是否阻塞本次复核确认。 */
  blocking: boolean
  /** 若后来由补件闭合，记录闭合来源，但缺项本身仍保留。 */
  resolution?: string
}

/** 原核验之后到达的材料及其来历。 */
export interface LaterMaterial {
  supplementId: string
  code: string
  origin: string
  arrivedAt: string
  statement: string
}

export type ReviewStatus = 'ready' | 'blocked' | 'confirmed'

export interface ReviewRecord {
  id: string
  round: 'original' | 'new'
  title: string
  deployRowId: number
  deployCode: string
  deployEnv: string
  deployScript: string
  sessionId: string
  layerRowId: number
  layerCode: string
  imageVersion: string
  layerDigest: string
  selectedResultId: ResultOptionId
  selectedResultTitle: string
  createdBy: string
  createdAt: string
  checkedAt: string
  status: ReviewStatus
  versionMatched: boolean
  /** 本次复核实际采用的依据台账（快照）。 */
  ledger: LedgerEntry[]
  /** 本笔核验自己的缺项；新核验不会继承原核验的旧缺项。 */
  gaps: ReviewGap[]
  /** 与本核验相关的后来材料来历留痕。 */
  laterMaterials: LaterMaterial[]
  confirmMessage?: string
  confirmedAt?: string
}

export interface EvidenceWorkspace {
  version: 1
  sessions: ComparisonSession[]
  selection: ComparisonSelection | null
  reviews: ReviewRecord[]
  reviewSeq: number
  deploySeq: number
}

// ===== 场景种子：同一镜像层 DOCK-0003 的两轮构建批次 =====

const LAYER_DIGEST =
  'sha256:c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4'

function seedBatchA(): BuildBatch {
  return {
    id: 'BATCH-A',
    batchCode: 'BUILD-20251202-01',
    round: 1,
    roundLabel: '第一轮构建',
    builder: '赵强',
    startedAt: '2025-12-02 09:02',
    finishedAt: '2025-12-02 09:18',
    pipelineRun: '#1203',
    layerRowId: SCENARIO_LAYER_ROW_ID,
    layerCode: 'DOCK-0003',
    layerDigest: LAYER_DIGEST,
    instruction: 'RUN npm ci --production',
    buildCompleted: true,
    completionNote: '依赖安装层构建完成，产出层摘要已登记为 DOCK-0003。',
    layerEvidence: [
      {
        id: 'EV-LAYER-A1',
        kind: 'layer',
        title: '镜像层清单回执 DOCK-0003',
        detail: `层摘要 ${LAYER_DIGEST}，创建指令 RUN npm ci --production，层体积 256MB，与镜像层清单一致。`,
        source: '镜像层清单(docker)',
        refCode: 'DOCK-0003',
        observedAt: '2025-12-02 09:18',
        state: 'complete',
        stage: 'initial',
      },
    ],
    cacheEvidence: [
      {
        id: 'EV-CACHE-A1',
        kind: 'cache',
        title: 'npm-cache 缓存复用结果',
        detail:
          '缓存键 npm-cache 对该依赖安装层命中，命中次数 156，失效规则「内容哈希变更」，本轮直接复用锁定依赖缓存。',
        source: '构建缓存清单(cache2) / 缓存查询',
        refCode: 'CACH-0001',
        observedAt: '2025-12-02 09:12',
        state: 'complete',
        stage: 'initial',
        hits: 156,
      },
      {
        id: 'EV-CACHE-A2',
        kind: 'cache',
        title: 'docker-layer-cache 层级缓存结果',
        detail:
          '缓存键 docker-layer-cache 命中 89 次，该 RUN 指令层复用既有层级缓存，失效规则「手动清理」。',
        source: '构建缓存清单(cache2) / 缓存查询',
        refCode: 'CACH-0002',
        observedAt: '2025-12-02 09:13',
        state: 'complete',
        stage: 'initial',
        hits: 89,
      },
    ],
    cacheQueries: [
      {
        id: 'CQ-A1',
        batchId: 'BATCH-A',
        target: 'npm-cache@' + LAYER_DIGEST.slice(7, 19),
        queriedAt: '2025-12-02 09:10',
        outcome: 'hit',
        summary: '缓存查询返回完整结果：命中，可查复用明细。',
      },
    ],
  }
}

function seedBatchB(): BuildBatch {
  return {
    id: 'BATCH-B',
    batchCode: 'BUILD-20251203-02',
    round: 2,
    roundLabel: '第二轮构建',
    builder: '赵强',
    startedAt: '2025-12-03 09:26',
    finishedAt: '2025-12-03 09:41',
    pipelineRun: '#1203',
    layerRowId: SCENARIO_LAYER_ROW_ID,
    layerCode: 'DOCK-0003',
    layerDigest: LAYER_DIGEST,
    instruction: 'RUN npm ci --production',
    buildCompleted: true,
    completionNote: '按同一 Dockerfile 指令重建该层，产出层摘要与第一轮一致。',
    layerEvidence: [
      {
        id: 'EV-LAYER-B1',
        kind: 'layer',
        title: '第二轮镜像层产物回执',
        detail: `第二轮构建产出同一层摘要 ${LAYER_DIGEST}，指令与体积一致，层证据完整可查。`,
        source: '镜像层清单(docker) / 构建产物回执',
        refCode: 'DOCK-0003',
        observedAt: '2025-12-03 09:41',
        state: 'complete',
        stage: 'initial',
      },
    ],
    // 关键场景：第二轮的缓存证据初次比对时为空（缓存查询先返回为空）。
    cacheEvidence: [],
    cacheQueries: [
      {
        id: 'CQ-B1-EMPTY',
        batchId: 'BATCH-B',
        target: 'npm-cache@' + LAYER_DIGEST.slice(7, 19),
        queriedAt: '2025-12-03 09:35',
        outcome: 'empty',
        summary: '缓存查询首次返回为空列表：当时无法提供该层的缓存复用结果。',
      },
    ],
  }
}

export function seedSession(): ComparisonSession {
  const now = '2025-12-03 09:45'
  return {
    id: 'CMP-SESSION-DOCK-0003',
    code: 'CMP-DOCK-0003',
    layerRowId: SCENARIO_LAYER_ROW_ID,
    layerCode: 'DOCK-0003',
    layerDigest: LAYER_DIGEST,
    instruction: 'RUN npm ci --production',
    layerSize: '256MB',
    imageVersion: '3.2.0',
    batches: [seedBatchA(), seedBatchB()],
    supplements: [],
    gapFacts: [
      {
        id: 'GAP-B2-CACHE-EMPTY',
        batchId: 'BATCH-B',
        title: '第二轮构建缓存证据初次查询为空',
        detail:
          '比较两轮批次时，第二轮 BUILD-20251203-02 的缓存查询先返回为空，而第一轮 BUILD-20251202-01 同时有完整可查结果；空返回当时不能区分「未命中」与「未构建」。',
        openedAt: '2025-12-03 09:36',
      },
    ],
    createdAt: '2025-12-03 09:45',
    updatedAt: now,
  }
}

/** 缓存补件的固定场景内容（经办人点击「补件到达」即登记这份来历明确的补件）。 */
export function buildCacheSupplement(session: ComparisonSession): SupplementRecord {
  return {
    id: 'SUP-CACHE-20251203-01',
    code: 'CACHE-SUPP-20251203-01',
    batchId: 'BATCH-B',
    arrivedAt: '2025-12-03 16:42',
    sourceOrigin:
      '构建缓存归档补查通道（cache-archive）回传；对应第二轮批次 BUILD-20251203-02 / 流水线 #1203；由经办人赵强于 2025-12-03 16:42 接收登记，补件编号 CACHE-SUPP-20251203-01。',
    receivedBy: OPERATOR_DEFAULT,
    statement:
      '补查证明：该层（sha256:c3d4…c3d4，RUN npm ci --production）在第二轮构建时缓存此前未命中（CACHE MISS），没有可复用缓存条目，因此首次缓存查询返回为空；新构建已按指令完成，产出的层摘要与第一轮完全一致。',
    provesCacheMiss: true,
    provesBuildCompleted: true,
    evidenceId: 'EV-CACHE-B-SUPP1',
  }
}

/** 把补件转成第二轮批次上的一条缓存证据。 */
export function supplementToEvidence(supplement: SupplementRecord): EvidenceRecord {
  return {
    id: supplement.evidenceId,
    kind: 'cache',
    title: `缓存补件 ${supplement.code}：未命中与新构建完成证明`,
    detail: supplement.statement,
    source: `缓存补件 / ${supplement.sourceOrigin.split('；')[0]}`,
    refCode: supplement.code,
    observedAt: supplement.arrivedAt,
    state: 'supplemented',
    stage: 'supplement',
  }
}

export function createSeedWorkspace(): EvidenceWorkspace {
  const session = seedSession()
  // 场景开场：经办人已经选中第一轮的完整材料，准备确认镜像。
  const selection: ComparisonSelection = {
    sessionId: session.id,
    resultId: 'first-complete',
    resultTitle: resultOption('first-complete').title,
    selectedBy: OPERATOR_DEFAULT,
    selectedAt: '2025-12-02 10:05',
  }
  return {
    version: 1,
    sessions: [session],
    selection,
    reviews: [],
    reviewSeq: 0,
    deploySeq: 4,
  }
}

// ===== 纯计算 =====

export function getSession(workspace: EvidenceWorkspace, sessionId?: string): ComparisonSession | undefined {
  if (sessionId) return workspace.sessions.find((s) => s.id === sessionId)
  return workspace.sessions[0]
}

export function getSessionByLayer(workspace: EvidenceWorkspace, layerRowId: number): ComparisonSession | undefined {
  return workspace.sessions.find((s) => s.layerRowId === layerRowId)
}

export function findBatch(session: ComparisonSession, batchId: string): BuildBatch | undefined {
  return session.batches.find((b) => b.id === batchId)
}

export function allEvidence(session: ComparisonSession): EvidenceRecord[] {
  return session.batches.flatMap((b) => [...b.layerEvidence, ...b.cacheEvidence])
}

/** 比较页当前可选的结果项（补件项在补件到达前标记为不可用）。 */
export function availableResultOptions(session: ComparisonSession): (ResultOption & { available: boolean })[] {
  const hasSupplement = session.supplements.length > 0
  return RESULT_OPTIONS.map((option) => ({
    ...option,
    available: !option.requiresSupplement || hasSupplement,
  }))
}

/**
 * 从会话证据构造部署复核台账快照（按批次轮次、层证据→缓存证据排序）。
 * 台账严格对应「本次选定结果」的依据范围，保证无论补件何时到达，
 * 原核验的初次依据快照都不会被后来材料改写：
 *  - first-complete / second-empty：只入账初次取证证据（stage=initial）；
 *  - supplemented-closed（新核验）：初次证据 + 每条补件各入账一次（带来历备注）。
 */
export function buildLedger(session: ComparisonSession, adoptedResult: ResultOptionId): LedgerEntry[] {
  const entries: LedgerEntry[] = []
  const adoptedAt = formatNow()
  const includeSupplements = adoptedResult === 'supplemented-closed'
  for (const batch of session.batches) {
    const evidence = [...batch.layerEvidence, ...batch.cacheEvidence]
    for (const ev of evidence) {
      // 补件证据统一在下方专用循环入账（含来历备注），此处跳过避免重复。
      if (ev.stage === 'supplement') continue
      entries.push({
        evidenceId: ev.id,
        batchCode: batch.batchCode,
        kind: ev.kind,
        title: ev.title,
        source: ev.source,
        state: ev.state,
        stage: ev.stage,
        adoptedAt,
      })
    }
  }
  if (includeSupplements) {
    for (const sup of session.supplements) {
      const ev = supplementToEvidence(sup)
      entries.push({
        evidenceId: ev.id,
        batchCode: findBatch(session, sup.batchId)?.batchCode ?? sup.batchId,
        kind: 'cache',
        title: ev.title,
        source: ev.source,
        state: ev.state,
        stage: 'supplement',
        adoptedAt,
        note: `后来材料，来历：${sup.sourceOrigin}`,
      })
    }
  }
  return entries
}

/**
 * 原部署复核的缺项快照：始终保留「第二轮缓存初次为空」这一缺项事实。
 * 当选定依据本身完整（第一轮结果）时，该对比范围缺项不阻塞原复核交验，
 * 但永久留档；若选定的是「第二轮为空、暂缓确认」，则成为阻塞缺项。
 */
export function buildOriginalGaps(session: ComparisonSession, selectedResult: ResultOptionId): ReviewGap[] {
  const blocking = selectedResult === 'second-empty'
  return session.gapFacts.map((fact) => {
    const sup = session.supplements.find((s) => s.batchId === fact.batchId)
    return {
      id: fact.id,
      title: fact.title,
      detail: fact.detail,
      openedAt: fact.openedAt,
      retained: true,
      blocking,
      resolution: sup
        ? `后来补件 ${sup.code} 已到达并证明缓存未命中、新构建完成（来历见后来材料）；原核验缺项按留痕规则保留，采用补件须发起新核验。`
        : undefined,
    }
  })
}

/** 新核验的缺项：只按「当前证据是否闭合」计算，绝不继承原核验的旧缺项。 */
export function buildNewReviewGaps(session: ComparisonSession): ReviewGap[] {
  const gaps: ReviewGap[] = []
  for (const batch of session.batches) {
    const hasLayer = batch.layerEvidence.some((e) => e.state === 'complete')
    if (!hasLayer) {
      gaps.push({
        id: `NEW-GAP-LAYER-${batch.id}`,
        title: `${batch.roundLabel}缺少完整层证据`,
        detail: `${batch.batchCode} 的镜像层证据不完整，不能用于新发布核验。`,
        openedAt: new Date().toISOString(),
        retained: false,
        blocking: true,
      })
    }
    const cacheClosed =
      batch.cacheEvidence.some((e) => e.state === 'complete') ||
      batch.cacheEvidence.some((e) => e.state === 'supplemented')
    if (!cacheClosed) {
      gaps.push({
        id: `NEW-GAP-CACHE-${batch.id}`,
        title: `${batch.roundLabel}缓存复用证据未闭合`,
        detail: `${batch.batchCode} 当前仍无缓存取证或补件，新发布核验不能采用该轮结果。`,
        openedAt: new Date().toISOString(),
        retained: false,
        blocking: true,
      })
    }
  }
  return gaps
}

export function evaluateReviewStatus(gaps: ReviewGap[], versionMatched: boolean): ReviewStatus {
  if (!versionMatched) return 'blocked'
  return gaps.some((g) => g.blocking) ? 'blocked' : 'ready'
}

/** 核对部署所选镜像版本与比较结果绑定的层摘要是否一致。 */
export function verifyImageVersion(
  session: ComparisonSession,
  selectedLayerRow: EntryRow | undefined,
): { matched: boolean; expectedDigest: string; actualDigest: string; message: string } {
  const expectedDigest = session.layerDigest
  const actualDigest = String(selectedLayerRow?.['层摘要'] ?? '').trim()
  const matched = actualDigest === expectedDigest
  return {
    matched,
    expectedDigest,
    actualDigest: actualDigest || '（未选择镜像层）',
    message: matched
      ? `被选镜像版本 ${session.layerCode}（${session.imageVersion}）层摘要与比较结果一致`
      : `被选镜像层摘要与比较结果绑定的 ${session.layerCode} 不一致，不能用该比较结果核对`,
  }
}

export function formatNow(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function shortDigest(digest: string): string {
  return digest.length > 22 ? `${digest.slice(0, 19)}…${digest.slice(-4)}` : digest
}

/** 比较页取证时间线的展示项。 */
export interface TimelineLike {
  key: string
  time: string
  tone: 'ok' | 'warn' | 'supp'
  title: string
  detail: string
}
