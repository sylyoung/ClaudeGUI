import type { ChatMessage, ModelSwitchView, SessionRecord } from '@shared/types'
import { modelLabel } from './format'

/** Claude Code's notices of a model it moved to by itself (see ModelSwitchView). */
export const MODEL_SWITCH_SUBTYPES = new Set(['model_refusal_fallback', 'model_fallback', 'model_consent_fallback'])

/** The switch pinned above a chat: the chat's own record of it, or a notice row standing in for it. */
export interface PinnedModelSwitch {
  id: string
  at: number
  text: string
  /** Absent for a row from a session host before 1.0.82, which hands notices on without the models. */
  view?: ModelSwitchView
}

/**
 * The automatic switch to pin above a chat, unless its notice was closed. The session host keeps the
 * chat's latest one with the chat and drops it when the user picks a model; an older host keeps
 * none, so the newest switch notice in the loaded part of the chat stands in for it there.
 */
export function pinnedModelSwitch(record: SessionRecord, messages: ChatMessage[], dismissed: readonly string[] = []): PinnedModelSwitch | undefined {
  let pin: PinnedModelSwitch | undefined
  const kept = record.modelSwitch
  if (kept) {
    pin = { id: kept.id, at: kept.at, text: kept.text, view: kept }
  } else {
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i]
      if (m.kind !== 'system' || !MODEL_SWITCH_SUBTYPES.has(m.subtype)) continue
      // A row with the models comes from a host that keeps the switch itself: it holds none now.
      if (!m.data?.modelSwitch) pin = { id: m.id, at: m.ts, text: m.text }
      break
    }
  }
  return pin && !dismissed.includes(pin.id) ? pin : undefined
}

/** The settings change that closes a switch notice for good; the newest 200 are remembered. */
export function dismissedWith(dismissed: readonly string[] | undefined, id: string): string[] {
  return [...(dismissed ?? []).filter((d) => d !== id), id].slice(-200)
}

const REFUSAL_CATEGORY: Record<string, string> = { cyber: 'cybersecurity', bio: 'biology' }

/** Why Claude Code left the model, in plain words. */
export function switchReason(s: ModelSwitchView): string {
  const from = modelLabel(s.from)
  const to = modelLabel(s.to)
  switch (s.cause) {
    case 'refusal': {
      const topic = s.trigger ? ` (${REFUSAL_CATEGORY[s.trigger] ?? s.trigger})` : ''
      return `${from}'s safeguards flagged this request${topic}, so Claude Code sent it again on ${to}`
    }
    case 'credits':
      return s.trigger === 'consent' ? `${from} needs usage credits, and they could not be set up` : `${from} uses usage credits, and they were not allowed`
    case 'failure':
      switch (s.trigger) {
        case 'overloaded':
          return `${from} was overloaded`
        case 'model_not_found':
          return `${from} is not available (retired, or unknown to this account)`
        case 'permission_denied':
          return `this account has no access to ${from}`
        case 'server_error':
          return `${from} kept returning server errors`
        case 'last_resort':
          return `${from} failed with an error that cannot be retried`
        case 'model_blocked':
          return `${from} is switched off for now`
        default:
          return `${from} could not answer`
      }
  }
}

/** How long the other model stays, in plain words. */
export function switchLasts(s: ModelSwitchView): string {
  const from = modelLabel(s.from)
  const to = modelLabel(s.to)
  switch (s.lasts) {
    case 'session':
      return `Claude Code moved this chat to ${to} for the rest of its session${s.savedAsDefault ? ` and made ${to} your default model` : ''}.`
    case 'turn':
      return `Only that turn ran on ${to}; the next turn tries ${from} again.`
    case 'reply':
      return `Only one subagent answer came from ${to}; the chat itself stays on ${from}.`
  }
}

/**
 * Whether going back to the model the chat left can work. A model that needs usage credits would be
 * left again at once, because ClaudeGUI cannot show Claude Code's prompt for allowing them.
 */
export function canSwitchBack(s: ModelSwitchView | undefined, record: SessionRecord): s is ModelSwitchView {
  return Boolean(s && s.lasts === 'session' && s.cause !== 'credits' && !record.provider)
}
