import type { ModelSwitchView } from './types'

/**
 * The switch one of Claude Code's notices reports (see ModelSwitchView), read from the live message
 * (snake_case fields) or from its entry in the transcript file (camelCase fields); undefined for any
 * other notice, or one that does not name both models.
 */
export function modelSwitchOf(s: Record<string, unknown>, id: string, at: number): ModelSwitchView | undefined {
  const pick = (snake: string, camel: string): string | undefined => {
    const v = s[snake] ?? s[camel]
    return typeof v === 'string' && v ? v : undefined
  }
  const from = pick('original_model', 'originalModel')
  const to = pick('fallback_model', 'fallbackModel')
  if (!from || !to) return undefined
  const text = typeof s.content === 'string' ? s.content : ''
  switch (s.subtype) {
    case 'model_refusal_fallback':
      // "revert" and "sticky" came from older Claude Code versions; only a retry moves the chat.
      if (s.direction !== undefined && s.direction !== 'retry') return undefined
      return { id, at, from, to, cause: 'refusal', lasts: s.scope === 'local' ? 'reply' : 'session', trigger: pick('api_refusal_category', 'apiRefusalCategory'), text }
    case 'model_fallback':
      return { id, at, from, to, cause: 'failure', lasts: 'turn', trigger: typeof s.trigger === 'string' ? s.trigger : undefined, text }
    case 'model_consent_fallback': {
      const saved = (s.persisted_as_default ?? s.persistedAsDefault) === true
      return { id, at, from, to, cause: 'credits', lasts: 'session', trigger: typeof s.choice === 'string' ? s.choice : undefined, ...(saved && { savedAsDefault: true }), text }
    }
    default:
      return undefined
  }
}
