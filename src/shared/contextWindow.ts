import type { ContextUsageView, SessionLiveState } from './types'

/**
 * The model's own context window, read from what Claude Code reports at the end of every turn
 * (the result's modelUsage[model].contextWindow).
 *
 * Claude Code may measure a chat against a smaller window than the model has: from 2.1.354 an
 * account can be put on an "auto" window (400k for every Claude model, measured 2026-12-22), which
 * getContextUsage() then reports as maxTokens and rawMaxTokens alike, and its percentage follows.
 * The result's contextWindow stays the model's (1M for those models, measured on the same chats),
 * so this is where the model's window is still known.
 */
export interface ModelWindow {
  /** The model the window belongs to, as Claude Code names it (canonical id, no "[1m]"). */
  model: string
  tokens: number
}

/** A model id without the "[1m]" suffix, in lower case, so ids from different reports compare. */
export function baseModelId(model: string | null | undefined): string {
  return (model ?? '').trim().toLowerCase().replace(/\[1m\]$/, '')
}

type ModelUsageEntry = { contextWindow?: number; canonicalModel?: string }

/**
 * The context window of the chat's own model in a turn result's modelUsage. Other entries (a
 * subagent's or a side request's model) are not the chat's and are ignored; nothing is returned
 * when the chat's model is not there.
 */
export function modelWindowFromResult(modelUsage: Record<string, ModelUsageEntry> | null | undefined, chatModels: Array<string | null | undefined>): ModelWindow | undefined {
  const wanted = new Set(chatModels.map(baseModelId).filter(Boolean))
  if (!modelUsage || !wanted.size) return undefined
  for (const [key, entry] of Object.entries(modelUsage)) {
    const names = [baseModelId(key), baseModelId(entry?.canonicalModel)].filter(Boolean)
    if (!names.some((n) => wanted.has(n))) continue
    const tokens = entry?.contextWindow
    if (typeof tokens !== 'number' || !Number.isFinite(tokens) || tokens <= 0) return undefined
    return { model: baseModelId(entry.canonicalModel) || baseModelId(key), tokens }
  }
  return undefined
}

/**
 * The window a chat's context is shown against: the model's own window when Claude Code reported
 * it for the model it is measuring, otherwise the window Claude Code measures against. Never less
 * than Claude Code's window.
 */
export function shownContextWindow(live: Pick<SessionLiveState, 'contextUsage' | 'contextWindow' | 'modelWindow' | 'model'> | undefined, fallback: number): number {
  const measured = live?.contextUsage?.maxTokens || live?.contextWindow || 0
  const mw = live?.modelWindow
  const model = baseModelId(live?.contextUsage?.model || live?.model)
  const own = mw && model && baseModelId(mw.model) === model ? mw.tokens : 0
  return Math.max(measured, own) || fallback
}

/** The parts of Claude Code's getContextUsage() answer the app keeps (older versions lack the auto fields). */
export interface ReportedContextUsage {
  totalTokens: number
  maxTokens: number
  rawMaxTokens?: number
  percentage: number
  model?: string
  categories: { name: string; tokens: number; color?: string; isDeferred?: boolean }[]
  autoCompactThreshold?: number
  isAutoCompactEnabled?: boolean
  autoWindow?: unknown
  autoWindowAhead?: unknown
  autocompactSource?: unknown
}

const positive = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined)

/** Claude Code's context report as the window shows it, with its compaction point and "auto" window. */
export function contextUsageView(r: ReportedContextUsage, chatModel: string | null | undefined, checkedAt: number): ContextUsageView {
  const view: ContextUsageView = {
    totalTokens: r.totalTokens,
    maxTokens: r.rawMaxTokens || r.maxTokens,
    percentage: r.percentage,
    model: r.model ?? chatModel ?? undefined,
    categories: r.categories.map((c) => ({ name: c.name, tokens: c.tokens, color: c.color, kind: c.isDeferred ? 'deferred' : undefined })),
    checkedAt
  }
  if (typeof r.isAutoCompactEnabled === 'boolean') view.autoCompactEnabled = r.isAutoCompactEnabled
  if (r.isAutoCompactEnabled && positive(r.autoCompactThreshold)) view.autoCompactThreshold = r.autoCompactThreshold
  if (positive(r.autoWindow)) view.autoWindow = r.autoWindow as number
  if (positive(r.autoWindowAhead)) view.autoWindowAhead = r.autoWindowAhead as number
  if (typeof r.autocompactSource === 'string' && r.autocompactSource) view.autocompactSource = r.autocompactSource
  return view
}
