import type { ModelInfoView, SessionLiveState, SessionRecord } from '@shared/types'

/** "claude-opus-5-6[1m]" is Opus 5.6, "claude-haiku-4-5-20251001" Haiku 4.5; aliases and other companies' models are undefined. */
export function claudeModelVersion(model: string | undefined): { family: string; version: number[] } | undefined {
  const m = /^claude-(opus|sonnet|haiku|fable)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?(?:\[1m\])?$/.exec(model ?? '')
  return m ? { family: m[1], version: [Number(m[2]), Number(m[3] ?? 0)] } : undefined
}

/** Order of two versions, "2.1.301" or [5, 6]; a missing part counts as 0. */
export function compareVersions(a: string | number[], b: string | number[]): number {
  const parts = (v: string | number[]) => (typeof v === 'string' ? v.split('.').map((p) => Number.parseInt(p, 10) || 0) : v)
  const x = parts(a)
  const y = parts(b)
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0)
    if (d) return d
  }
  return 0
}

/**
 * The newest model of each family a running Claude Code knows, read from the models it reports.
 * It names them in its own words: "Opus 5.5 · Best for everyday, complex tasks", "Use the default
 * model (currently Opus 5.5)".
 */
export function newestKnownModels(reported: readonly ModelInfoView[]): Map<string, number[]> {
  const newest = new Map<string, number[]>()
  const note = (family: string, version: number[]) => {
    const known = newest.get(family)
    if (!known || compareVersions(version, known) > 0) newest.set(family, version)
  }
  for (const m of reported) {
    const id = claudeModelVersion(m.value)
    if (id) note(id.family, id.version)
    for (const said of `${m.displayName} ${m.description}`.matchAll(/\b(Opus|Sonnet|Haiku|Fable) (\d+)(?:\.(\d+))?\b/g)) note(said[1].toLowerCase(), [Number(said[2]), Number(said[3] ?? 0)])
  }
  return newest
}

/**
 * The Claude model a chat runs that its own Claude Code is too old to know: that Claude Code
 * reports only older models of the family. Such a model still answers, but Claude Code runs it with
 * the limits it gives an unknown model; Claude Code 2.1.301 gave Opus 5.6 a window of 200k tokens
 * where 2.1.354 gives 1M, and compacted the chat at about 167k.
 */
export function modelTooNewFor(record: SessionRecord, live: SessionLiveState | undefined): string | undefined {
  if (record.provider || !live?.processAlive || !live.models?.length) return undefined
  const model = live.model || record.model
  const id = claudeModelVersion(model)
  const newest = id && newestKnownModels(live.models).get(id.family)
  return newest && compareVersions(id.version, newest) > 0 ? model : undefined
}
