/**
 * 构建证据比对工作区服务
 *
 * 独立于通用 entries（build-trace-desk:entries）的本地持久化，保存：
 *  - 同层两轮构建批次的证据会话（含初始空缓存查询与后来补件）
 *  - 经办人选定的比较结果
 *  - 部署复核记录（原核验 / 新核验）、依据台账、缺项与后来材料来历
 *
 * 所有写操作都经过这里落盘；需要联动通用模块状态时调用 local-service。
 */
import { createEntry, runAction } from '@/api/local-service'
import { listRows } from '@/data/local-store'
import type { ActionResult } from '@/data/types'
import {
  buildCacheSupplement,
  buildLedger,
  buildNewReviewGaps,
  buildOriginalGaps,
  COMPARE_STORAGE_KEY,
  createSeedWorkspace,
  evaluateReviewStatus,
  formatNow,
  getSessionByLayer,
  resultOption,
  supplementToEvidence,
  verifyImageVersion,
  type ComparisonSession,
  type EvidenceWorkspace,
  type LaterMaterial,
  type ReviewRecord,
  type ResultOptionId,
  type SupplementRecord,
} from '@/domain/build-compare'

/** 通用工作台监听该事件后刷新列表（新核验会新增 deploy 记录、确认会改状态）。 */
export const ENTRIES_CHANGED_EVENT = 'build-trace-desk:entries-changed'

export function notifyEntriesChanged(moduleKey?: string): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent(ENTRIES_CHANGED_EVENT, { detail: { moduleKey } }))
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function readStorage(): EvidenceWorkspace {
  const fallback = createSeedWorkspace()
  if (typeof window === 'undefined' || !window.localStorage) return fallback
  const raw = window.localStorage.getItem(COMPARE_STORAGE_KEY)
  if (!raw) {
    window.localStorage.setItem(COMPARE_STORAGE_KEY, JSON.stringify(fallback))
    return fallback
  }
  try {
    const parsed = JSON.parse(raw) as EvidenceWorkspace
    if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.sessions) || parsed.sessions.length === 0) {
      window.localStorage.setItem(COMPARE_STORAGE_KEY, JSON.stringify(fallback))
      return fallback
    }
    return { ...fallback, ...parsed }
  } catch {
    window.localStorage.setItem(COMPARE_STORAGE_KEY, JSON.stringify(fallback))
    return fallback
  }
}

let cache: EvidenceWorkspace | null = null

export function loadWorkspace(): EvidenceWorkspace {
  if (cache === null) cache = readStorage()
  return cache
}

/** 给视图层用的不可变快照，避免直接操作缓存引用。 */
export function workspaceSnapshot(): EvidenceWorkspace {
  return clone(loadWorkspace())
}

function persist(next: EvidenceWorkspace): EvidenceWorkspace {
  cache = next
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(COMPARE_STORAGE_KEY, JSON.stringify(next))
  }
  return next
}

export function resetEvidenceWorkspace(): EvidenceWorkspace {
  return persist(createSeedWorkspace())
}

function nextReviewId(w: EvidenceWorkspace): string {
  w.reviewSeq += 1
  return `REV-${String(w.reviewSeq).padStart(4, '0')}`
}

function toLaterMaterial(sup: SupplementRecord): LaterMaterial {
  return {
    supplementId: sup.id,
    code: sup.code,
    origin: sup.sourceOrigin,
    arrivedAt: sup.arrivedAt,
    statement: sup.statement,
  }
}

// ===== 比较页动作 =====

/** 选定某一个比较结果；部署验证据此核对镜像版本。 */
export function chooseComparisonResult(
  sessionId: string,
  resultId: ResultOptionId,
  selectedBy: string,
): ActionResult {
  const w = loadWorkspace()
  const session = w.sessions.find((s) => s.id === sessionId) ?? w.sessions[0]
  const option = resultOption(resultId)
  if (option.requiresSupplement && session.supplements.length === 0) {
    return { ok: false, message: '该比较结果需要缓存补件到达后才能选定' }
  }
  const by = selectedBy.trim() || '经办人'
  w.selection = {
    sessionId: session.id,
    resultId,
    resultTitle: option.title,
    selectedBy: by,
    selectedAt: formatNow(),
  }
  session.updatedAt = formatNow()
  persist(w)
  return { ok: true, message: `已选定比较结果「${option.title}」，部署验证可据此核对镜像版本` }
}

/**
 * 缓存补件到达：登记来历明确的补件，把「未命中 + 新构建完成」的证据
 * 追加到第二轮批次，并保留初次空查询的历史缺项。幂等。
 */
export function arriveCacheSupplement(sessionId?: string): { ok: boolean; message: string; supplement?: SupplementRecord } {
  const w = loadWorkspace()
  const session = sessionId ? w.sessions.find((s) => s.id === sessionId) ?? w.sessions[0] : w.sessions[0]
  const existing = session.supplements[0]
  if (existing) {
    return { ok: true, message: `补件 ${existing.code} 已登记，无需重复到达`, supplement: existing }
  }
  const supplement = buildCacheSupplement(session)
  session.supplements.push(supplement)
  const evidence = supplementToEvidence(supplement)
  const batchB = session.batches.find((b) => b.id === 'BATCH-B')
  batchB?.cacheEvidence.push(evidence)
  // 空查询事件补记结论，但不删除原始 empty 事件（缺项来历保留）。
  const emptyQuery = batchB?.cacheQueries.find((q) => q.outcome === 'empty')
  if (emptyQuery) emptyQuery.summary += `；补件 ${supplement.code} 已说明该空返回对应缓存未命中。`
  session.updatedAt = supplement.arrivedAt
  persist(w)
  return {
    ok: true,
    message: `缓存补件 ${supplement.code} 已到达并登记来历：证明第二轮缓存未命中、新构建已完成`,
    supplement,
  }
}

/** 比较页：用选定结果直接推进镜像层 DOCK 记录的「确认镜像」动作。 */
export function confirmLayerFromComparison(layerRowId: number): ActionResult {
  const w = loadWorkspace()
  if (!w.selection) {
    return { ok: false, message: '请先在比较页选定一项比较结果，再确认镜像层' }
  }
  return runAction('docker', layerRowId, '确认镜像')
}

// ===== 部署验证联动 =====

export type ImageCheckInput = { deployRowId: number; layerRowId: number }

/**
 * 对指定部署记录发起/打开「原部署复核」。
 * 同一 deployRow 只保留一笔原核验快照；重复核对不覆盖已留存的缺项与来历。
 */
export function runOriginalImageCheck(input: ImageCheckInput): { ok: boolean; message: string; review?: ReviewRecord } {
  const w = loadWorkspace()
  if (!w.selection) {
    return { ok: false, message: '尚未选定比较结果，请先从镜像层列表进入两次构建证据对比并选定结果' }
  }
  const existing = w.reviews.find((r) => r.round === 'original' && r.deployRowId === input.deployRowId)
  if (existing) {
    syncLaterMaterials(w, existing)
    persist(w)
    return { ok: true, message: `原部署复核 ${existing.deployCode} 已存在，展示本次实际采用的依据与留档缺项`, review: clone(existing) }
  }

  const session = getSessionByLayer(w, input.layerRowId) ?? w.sessions[0]
  const deployRow = listRows('deploy').find((r) => Number(r.id) === input.deployRowId)
  if (!deployRow) return { ok: false, message: `没有找到编号为 ${input.deployRowId} 的部署验证记录` }
  const layerRow = listRows('docker').find((r) => Number(r.id) === input.layerRowId)
  const version = verifyImageVersion(session, layerRow)
  const selectedResult = w.selection.resultId
  const option = resultOption(selectedResult)
  const gaps = buildOriginalGaps(session, selectedResult)
  const status = evaluateReviewStatus(gaps, version.matched)
  const review: ReviewRecord = {
    id: nextReviewId(w),
    round: 'original',
    title: `原部署复核 · ${String(deployRow['稿件标识'] ?? `DEPL-${input.deployRowId}`)}`,
    deployRowId: input.deployRowId,
    deployCode: String(deployRow['稿件标识'] ?? `DEPL-${String(input.deployRowId).padStart(4, '0')}`),
    deployEnv: String(deployRow['部署环境'] ?? ''),
    deployScript: String(deployRow['验证脚本'] ?? ''),
    sessionId: session.id,
    layerRowId: session.layerRowId,
    layerCode: session.layerCode,
    imageVersion: session.imageVersion,
    layerDigest: session.layerDigest,
    selectedResultId: selectedResult,
    selectedResultTitle: option.title,
    createdBy: w.selection.selectedBy,
    createdAt: formatNow(),
    checkedAt: formatNow(),
    status,
    versionMatched: version.matched,
    ledger: buildLedger(session, selectedResult),
    gaps,
    laterMaterials: session.supplements.map(toLaterMaterial),
  }
  w.reviews.push(review)
  persist(w)
  return {
    ok: status === 'ready',
    message: version.matched
      ? `已用选定比较结果核对 ${review.deployCode} 的镜像版本：${version.message}`
      : version.message,
    review: clone(review),
  }
}

/** 补登记会话中后来到达、但尚未挂到复核记录上的材料（不改写台账与缺项）。 */
function syncLaterMaterials(w: EvidenceWorkspace, review: ReviewRecord): void {
  const session = w.sessions.find((s) => s.id === review.sessionId)
  if (!session) return
  for (const sup of session.supplements) {
    if (!review.laterMaterials.some((m) => m.supplementId === sup.id)) {
      review.laterMaterials.push(toLaterMaterial(sup))
    }
  }
}

/**
 * 采用缓存补件发起一笔「新核验」：新建一条部署验证记录（下一笔），
 * 其台账包含补件，缺项只按当前证据闭合情况计算，不继承原核验旧缺项。
 */
export function startNewVerification(): { ok: boolean; message: string; review?: ReviewRecord; deployRowId?: number } {
  const w = loadWorkspace()
  const session = w.sessions[0]
  if (session.supplements.length === 0) {
    return { ok: false, message: '缓存补件尚未到达，暂时不能发起采用补件的新核验' }
  }
  const existingNew = w.reviews.find((r) => r.round === 'new')
  if (existingNew) {
    syncLaterMaterials(w, existingNew)
    persist(w)
    return {
      ok: true,
      message: `新核验 ${existingNew.deployCode} 已发起，不继承原核验缺项`,
      review: clone(existingNew),
      deployRowId: existingNew.deployRowId,
    }
  }

  w.deploySeq += 1
  const code = `DEPL-${String(w.deploySeq).padStart(4, '0')}`
  const by = w.selection?.selectedBy ?? '赵强'
  const created = createEntry('deploy', {
    部署环境: '测试环境',
    验证脚本: 'e2e-check.sh',
    通过标记: '通过',
    稿件标识: code,
    经手编辑: by,
    登记日期: new Date().toISOString().slice(0, 10),
    备注: `采用缓存补件 ${session.supplements[0].code} 发起的新发布核验；依据来自比较结果「${resultOption('supplemented-closed').title}」`,
  })
  if (!created.ok) return { ok: false, message: created.message }

  const deployRow = listRows('deploy').find((r) => String(r['稿件标识']) === code)
  const deployRowId = deployRow ? Number(deployRow.id) : Math.max(0, ...listRows('deploy').map((r) => Number(r.id) || 0))
  const option = resultOption('supplemented-closed')
  const gaps = buildNewReviewGaps(session)
  const review: ReviewRecord = {
    id: nextReviewId(w),
    round: 'new',
    title: `新发布核验 · ${code}`,
    deployRowId,
    deployCode: code,
    deployEnv: '测试环境',
    deployScript: 'e2e-check.sh',
    sessionId: session.id,
    layerRowId: session.layerRowId,
    layerCode: session.layerCode,
    imageVersion: session.imageVersion,
    layerDigest: session.layerDigest,
    selectedResultId: 'supplemented-closed',
    selectedResultTitle: option.title,
    createdBy: by,
    createdAt: formatNow(),
    checkedAt: formatNow(),
    status: evaluateReviewStatus(gaps, true),
    versionMatched: true,
    ledger: buildLedger(session, 'supplemented-closed'),
    gaps,
    laterMaterials: session.supplements.map(toLaterMaterial),
  }
  w.reviews.push(review)
  persist(w)
  notifyEntriesChanged('deploy')
  return { ok: true, message: `已发起新核验并登记部署验证 ${code}；新核验按当前完整依据独立计算缺项`, review: clone(review), deployRowId }
}

/**
 * 完成一笔复核：先过可交验条件（版本一致 + 无阻塞缺项），
 * 通过后调用通用部署动作把对应 deploy 记录置为「已确认」。
 */
export function completeReview(reviewId: string): ActionResult & { review?: ReviewRecord } {
  const w = loadWorkspace()
  const review = w.reviews.find((r) => r.id === reviewId)
  if (!review) return { ok: false, message: `没有找到复核记录 ${reviewId}` }
  if (review.status === 'confirmed') {
    return { ok: true, message: `复核 ${review.deployCode} 已完成确认`, review: clone(review) }
  }
  const blocking = review.gaps.filter((g) => g.blocking)
  if (!review.versionMatched) {
    review.status = 'blocked'
    review.confirmMessage = '镜像版本核对不一致，不能确认'
    persist(w)
    return { ok: false, message: review.confirmMessage, review: clone(review) }
  }
  if (blocking.length > 0) {
    review.status = 'blocked'
    review.confirmMessage = `仍有 ${blocking.length} 项阻塞缺项：${blocking.map((g) => g.title).join('；')}`
    persist(w)
    return { ok: false, message: `未达可交验条件，不能确认：${review.confirmMessage}`, review: clone(review) }
  }

  const action = runAction('deploy', review.deployRowId, '确认部署')
  if (!action.ok) {
    review.confirmMessage = action.message
    persist(w)
    return { ok: false, message: action.message, review: clone(review) }
  }
  review.status = 'confirmed'
  review.confirmedAt = formatNow()
  review.confirmMessage = action.message
  persist(w)
  notifyEntriesChanged('deploy')
  return { ok: true, message: `已达到可交验条件，${review.deployCode} 完成部署确认`, review: clone(review) }
}

/** 视图辅助：按部署行找原核验。 */
export function findOriginalReview(deployRowId: number): ReviewRecord | undefined {
  return loadWorkspace().reviews.find((r) => r.round === 'original' && r.deployRowId === deployRowId)
}

/** 视图辅助：当前工作区里的新核验。 */
export function findNewReview(): ReviewRecord | undefined {
  return loadWorkspace().reviews.find((r) => r.round === 'new')
}

export function sessionOf(review: ReviewRecord): ComparisonSession | undefined {
  return loadWorkspace().sessions.find((s) => s.id === review.sessionId)
}
