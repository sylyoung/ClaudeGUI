import type { ModelInfoView } from '@shared/types'
import type { PopupOption } from '@/components/common/PopupSelect'
import { modelLabel } from './format'

/** Concrete Claude choices shared by new chats and chats without a current CLI catalog. */
export const CLAUDE_MODELS = [
  'claude-fable-5-2',
  'claude-fable-5-2[1m]',
  'claude-opus-5-6',
  'claude-sonnet-5-6',
  'claude-haiku-5-5',
  'claude-opus-5-5',
  'claude-sonnet-5-5',
  'claude-fable-5-1',
  'claude-fable-5-1[1m]',
  'claude-opus-5',
  'claude-sonnet-5',
  'claude-haiku-4-5'
]

/** Keep the running CLI's aliases and descriptions, including concrete releases it predates. */
export function claudeModelOptions(reported: ModelInfoView[] = []): PopupOption[] {
  const options: PopupOption[] = reported.map((m) => ({ value: m.value, label: `${m.displayName} (${m.value})`, short: m.displayName, hint: m.description }))
  const known = new Set(options.map((m) => m.value))
  for (const value of CLAUDE_MODELS) {
    if (known.has(value)) continue
    const name = modelLabel(value)
    options.push({ value, label: `${name} (${value})`, short: name })
  }
  return options
}
