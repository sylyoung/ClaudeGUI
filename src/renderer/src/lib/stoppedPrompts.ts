import type { ChatMessage } from '@shared/types'

/**
 * Which prompts go back into the input box when a turn is stopped. This is what Escape does in
 * Claude Code's own terminal chat (measured with 2.1.354):
 * - a prompt waits in the queue: Claude Code sends it as soon as the turn has stopped, so nothing
 *   goes back — a copy in the box would be sent a second time;
 * - the answer has begun: the prompt stays in the chat and the box stays as it is;
 * - nothing has been answered yet: the prompt goes back, so it can be changed and sent again.
 */
export function promptsToPutBack<T extends { id?: string }>(sent: T[], waiting: string[], messages: ChatMessage[]): T[] {
  // A prompt without an id is still on its way to Claude Code, which will take it like a waiting one.
  if (waiting.length || sent.some((p) => !p.id)) return []
  return sent.filter((p) => !hasAnswer(p.id!, messages))
}

/** The prompts that Claude Code has not taken yet, which outlive the turn that is ending. */
export function stillWaiting<T extends { id?: string }>(sent: T[], waiting: string[]): T[] {
  return sent.filter((p) => !p.id || waiting.includes(p.id))
}

/** Has Claude written something or used a tool since this prompt? Thinking alone does not count. */
function hasAnswer(id: string, messages: ChatMessage[]): boolean {
  const at = messages.findIndex((m) => m.id === id)
  if (at < 0) return false
  return messages.slice(at + 1).some((m) => m.kind === 'assistant' && !m.parentToolUseId && m.blocks.some((b) => (b.type === 'text' ? b.text.trim() !== '' : b.type === 'tool_use')))
}

/** What the Stop button says it does. */
export function stopTip(queued?: number): string {
  if (!queued) return 'Stop the current turn (⌘.)'
  return `Stop the current turn (⌘.) and send your ${queued === 1 ? 'queued message' : `${queued} queued messages`} right away`
}
