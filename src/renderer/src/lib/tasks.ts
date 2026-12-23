import type { BackgroundTaskView, SessionLiveState } from '@shared/types'
import { shownContextWindow } from '@shared/contextWindow'

export function isAgentTask(t: BackgroundTaskView): boolean {
  return /agent|teammate/i.test(t.taskType)
}

export function isTaskActive(t: BackgroundTaskView): boolean {
  return !t.status || t.status === 'running' || t.status === 'pending' || t.status === 'paused'
}

/** Live counts of background shells/monitors and subagents for a session. */
export function taskCounts(live: SessionLiveState | undefined): { background: number; subagents: number } {
  if (!live) return { background: 0, subagents: 0 }
  const tasks = live.backgroundTasks.filter((t) => !t.ambient && isTaskActive(t))
  const taskToolIds = new Set(tasks.map((t) => t.toolUseId).filter(Boolean))
  const foregroundAgents = live.activeTools.filter((t) => (t.toolName === 'Agent' || t.toolName === 'Task') && !taskToolIds.has(t.toolUseId)).length
  return {
    background: tasks.filter((t) => !isAgentTask(t)).length,
    subagents: tasks.filter(isAgentTask).length + foregroundAgents
  }
}

export const DEFAULT_CONTEXT_WINDOW = 200_000

/**
 * Percentage of the model's context window in use (0-100+), or undefined when nothing is known yet.
 * Claude Code's own percentage is used while it measures against the model's window; when it
 * measures against a lower "auto" window, the share of the model's window is shown instead, so a
 * compacted chat reads as small as it is (shared/contextWindow.ts).
 */
export function contextPercent(live: SessionLiveState | undefined): number | undefined {
  if (!live) return undefined
  const window = contextWindowOf(live)
  if (live.contextUsage) {
    if (window === live.contextUsage.maxTokens) return live.contextUsage.percentage
    return Math.round((live.contextUsage.totalTokens / window) * 100)
  }
  if (live.contextTokens) return Math.round((live.contextTokens / window) * 100)
  return undefined
}

/** The window context is shown against: the model's own window when Claude Code reported it. */
export function contextWindowOf(live: SessionLiveState | undefined): number {
  return shownContextWindow(live, DEFAULT_CONTEXT_WINDOW)
}

/**
 * Where Claude Code compacts this chat automatically, and the lower "auto" window behind it when
 * there is one, for the context bar's details; undefined when Claude Code did not say.
 */
export function compactionPoint(live: SessionLiveState | undefined): { at: number; autoWindow?: number; ahead?: number } | undefined {
  const cu = live?.contextUsage
  if (!cu?.autoCompactThreshold) return undefined
  const lowered = cu.maxTokens < contextWindowOf(live)
  return { at: cu.autoCompactThreshold, autoWindow: lowered ? cu.autoWindow ?? cu.maxTokens : undefined, ahead: !lowered ? cu.autoWindowAhead : undefined }
}

/** Said when Claude Code reports that it does not compact this chat automatically. */
export const AUTO_COMPACT_OFF_NOTE = 'Automatic compaction is off. /compact frees space, and idle compaction runs it when it is on. Near the full window Claude Code refuses new prompts with “Prompt is too long”.'

/** The context bar's line about automatic compaction when Claude Code reports no compaction point. */
export function noCompactionPointNote(live: SessionLiveState | undefined): string {
  return live?.contextUsage?.autoCompactEnabled === false ? AUTO_COMPACT_OFF_NOTE : 'Claude Code has not reported where it compacts this chat.'
}

/** Tokens in the context, as far as the session has reported them. */
export function contextTokens(live: SessionLiveState | undefined): number | undefined {
  return live?.contextUsage?.totalTokens ?? live?.contextTokens
}

/** Colour cut-offs of the terminal status line (~/.claude/statusline-command.sh). */
export const CTX_GREEN_MAX_TOKENS = 200_000
export const CTX_YELLOW_MAX_TOKENS = 500_000
export const CTX_FULL_PERCENT = 85

/**
 * Colour of the context indicators, following the same rule as the Claude Code status line in the
 * terminal: green up to 200k input tokens, yellow up to 500k, red above that. A window smaller
 * than 200k tokens would never leave green with that rule alone, so a context at least 85 % full
 * is red as well.
 */
export function contextLevel(live: SessionLiveState | undefined): 'ok' | 'warn' | 'high' | 'none' {
  const percent = contextPercent(live)
  if (percent == null) return 'none'
  const tokens = contextTokens(live) ?? 0
  if (tokens > CTX_YELLOW_MAX_TOKENS || percent >= CTX_FULL_PERCENT) return 'high'
  if (tokens > CTX_GREEN_MAX_TOKENS) return 'warn'
  return 'ok'
}

/** Wording of the rule above, for tooltips. */
export const CONTEXT_COLOUR_RULE =
  'Colours follow your terminal status line: green up to 200k tokens, yellow up to 500k, red above — and red as well from 85% of the window.'

/** Bars in the context breakdown are scaled to the largest occupied category (free space is capped). */
export function barScale(categories: { name: string; tokens: number; kind?: string }[]): number {
  let max = 1
  for (const c of categories) if (!/free/i.test(c.name) && c.kind !== 'free' && c.tokens > max) max = c.tokens
  return max
}
