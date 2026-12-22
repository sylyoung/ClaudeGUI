import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { test } from 'node:test'
import { query, type Query, type SDKMessage, type SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import { DEFAULT_SETTINGS } from '../src/shared/defaults'
import { modelSwitchOf } from '../src/shared/modelSwitch'
import type { ChatMessage, ModelSwitchView, SessionRecord, SystemChatMessage } from '../src/shared/types'
import { TranscriptState } from '../src/host/sessions/transcript'
import { SessionRuntime, type RuntimeDeps } from '../src/host/sessions/SessionRuntime'
import { canSwitchBack, dismissedWith, pinnedModelSwitch, switchLasts, switchReason } from '../src/renderer/src/lib/modelSwitch'

const root = process.env.CONFIGURATION_TEST_ROOT!
assert.ok(root && path.basename(root).startsWith('configuration-tests-'), 'Run through the isolated test script')

const refusalLive = {
  type: 'system', subtype: 'model_refusal_fallback', trigger: 'refusal', direction: 'retry', scope: 'session',
  original_model: 'claude-opus-5-6', fallback_model: 'claude-opus-5-5', request_id: null, api_refusal_category: 'cyber',
  content: "Opus 5.6's safeguards flagged this session.", uuid: 'refusal-0001', session_id: 'fixture'
}
const failureLive = {
  type: 'system', subtype: 'model_fallback', trigger: 'overloaded', original_model: 'claude-fable-5-2', fallback_model: 'claude-opus-5-6',
  content: 'Fable 5.2 is overloaded; this turn uses Opus 5.6.', uuid: 'failure-0001', session_id: 'fixture'
}
const creditsLive = {
  type: 'system', subtype: 'model_consent_fallback', choice: 'cancelled', original_model: 'claude-fable-5-2', fallback_model: 'claude-opus-5-6',
  persisted_as_default: false, content: 'Switched to Opus 5.6 for this session · Fable 5.2 requires usage credits · /model to change', uuid: 'credits-0001', session_id: 'fixture'
}
// The same notices as Claude Code writes them into the transcript file.
const refusalEntry = { type: 'system', subtype: 'model_refusal_fallback', level: 'warning', trigger: 'refusal', direction: 'retry', scope: 'session', originalModel: 'claude-opus-5-5', fallbackModel: 'claude-opus-5', apiRefusalCategory: null, content: "Opus 5.5's safeguards flagged this session.", uuid: 'refusal-entry', timestamp: '2026-01-01T00:00:00.000Z' }
const failureEntry = { type: 'system', subtype: 'model_fallback', level: 'warning', trigger: 'model_not_found', originalModel: 'claude-opus-5-6', fallbackModel: 'claude-opus-5-5', content: 'Opus 5.6 is not available.', uuid: 'failure-entry', timestamp: '2026-01-01T00:01:00.000Z' }

test('every automatic switch notice is read from the live message and from the transcript file', () => {
  assert.deepEqual(modelSwitchOf(refusalLive, 'r', 5), { id: 'r', at: 5, from: 'claude-opus-5-6', to: 'claude-opus-5-5', cause: 'refusal', lasts: 'session', trigger: 'cyber', text: refusalLive.content })
  assert.deepEqual(modelSwitchOf(failureLive, 'f', 6), { id: 'f', at: 6, from: 'claude-fable-5-2', to: 'claude-opus-5-6', cause: 'failure', lasts: 'turn', trigger: 'overloaded', text: failureLive.content })
  assert.deepEqual(modelSwitchOf(creditsLive, 'c', 7), { id: 'c', at: 7, from: 'claude-fable-5-2', to: 'claude-opus-5-6', cause: 'credits', lasts: 'session', trigger: 'cancelled', text: creditsLive.content })
  assert.equal(modelSwitchOf({ ...creditsLive, persisted_as_default: true }, 'c', 7)?.savedAsDefault, true)
  assert.deepEqual(modelSwitchOf(refusalEntry, 'e', 8), { id: 'e', at: 8, from: 'claude-opus-5-5', to: 'claude-opus-5', cause: 'refusal', lasts: 'session', trigger: undefined, text: refusalEntry.content })
  assert.equal(modelSwitchOf(failureEntry, 'e', 8)?.trigger, 'model_not_found')
  // A subagent's or side question's own fallback leaves the chat's model alone.
  assert.equal(modelSwitchOf({ ...refusalLive, scope: 'local' }, 'r', 5)?.lasts, 'reply')
  // Older Claude Code versions called a refusal notice without a scope a switch of the session.
  assert.equal(modelSwitchOf({ ...refusalLive, scope: undefined }, 'r', 5)?.lasts, 'session')
  assert.equal(modelSwitchOf({ ...refusalLive, direction: 'revert' }, 'r', 5), undefined)
  assert.equal(modelSwitchOf({ ...failureLive, fallback_model: undefined }, 'f', 6), undefined)
  assert.equal(modelSwitchOf({ type: 'system', subtype: 'informational', content: 'x' }, 'i', 1), undefined)
})

test('switch notices become rows with both models, including the two the chat used to drop', () => {
  const live = new TranscriptState()
  for (const m of [refusalLive, failureLive, creditsLive]) live.apply(m as unknown as SDKMessage, 10)
  const rows = live.messages.filter((m): m is SystemChatMessage => m.kind === 'system')
  assert.deepEqual(rows.map((r) => [r.subtype, r.id, r.level, (r.data?.modelSwitch as ModelSwitchView | undefined)?.cause]), [
    ['model_refusal_fallback', 'refusal-0001', 'warning', 'refusal'],
    ['model_fallback', 'failure-0001', 'warning', 'failure'],
    ['model_consent_fallback', 'credits-0001', 'warning', 'credits']
  ])
  assert.equal(rows[2].text, creditsLive.content)
  const history = new TranscriptState()
  for (const e of [refusalEntry, failureEntry]) history.applyHistoryEntry(e as never, 20)
  const read = history.messages as SystemChatMessage[]
  assert.deepEqual(read.map((r) => [r.id, (r.data?.modelSwitch as ModelSwitchView).from, (r.data?.modelSwitch as ModelSwitchView).to]), [
    ['refusal-entry', 'claude-opus-5-5', 'claude-opus-5'],
    ['failure-entry', 'claude-opus-5-6', 'claude-opus-5-5']
  ])
})

function runtime(model = 'claude-opus-5-6') {
  const cwd = path.join(root, 'model-switch-project')
  fs.mkdirSync(cwd, { recursive: true })
  const record: SessionRecord = { id: randomUUID(), claudeSessionId: randomUUID(), title: 'Model switch fixture', cwd, model, permissionMode: 'default', createdAt: 1, lastActiveAt: 2, source: 'gui' }
  const saved: SessionRecord[] = []
  const models: (string | undefined)[] = []
  const deps: RuntimeDeps = {
    getEnv: async () => { throw new Error('No process start is allowed') }, launchProvider: async () => { throw new Error('No launcher allowed in this test') }, fastModel: async () => undefined,
    getExecutable: () => undefined, getSettings: () => ({ ...DEFAULT_SETTINGS }), appVersion: '1.0.82',
    onRateLimit: () => {}, emit: () => {}, saveRecord: (r) => saved.push(structuredClone(r)), onTurnFinished: () => {}, onNeedsAttention: () => {}, onExit: () => {}, log: () => {}
  }
  const rt = new SessionRuntime(record, deps)
  ;(rt as unknown as { q: unknown }).q = { setModel: async (m?: string) => { models.push(m) } }
  const handle = (m: unknown) => (rt as unknown as { handle(msg: SDKMessage): void }).handle(m as SDKMessage)
  return { rt, record, saved, models, handle }
}

test('the chat keeps its latest switch until a model is chosen, and a subagent fallback is not one', async () => {
  const { rt, record, saved, models, handle } = runtime()
  handle({ ...refusalLive, scope: 'local', uuid: 'local-0001' })
  assert.equal(record.modelSwitch, undefined)
  assert.ok(rt.transcript.messages.some((m) => m.id === 'local-0001'), 'the subagent fallback is still written in the chat')
  handle(refusalLive)
  assert.equal(record.modelSwitch?.id, 'refusal-0001')
  assert.equal(saved.at(-1)?.modelSwitch?.to, 'claude-opus-5-5', 'kept in sessions.json, so it survives restarts')
  handle(failureLive)
  assert.equal(record.modelSwitch?.id, 'failure-0001', 'the latest switch is the one kept')
  await rt.setModel('claude-opus-5-6')
  assert.equal(record.modelSwitch, undefined)
  assert.equal(saved.at(-1)?.modelSwitch, undefined)
  assert.deepEqual(models, ['claude-opus-5-6'], 'switching back to the same model still tells Claude Code')
})

const row = (id: string, data?: Record<string, unknown>): ChatMessage => ({ kind: 'system', id, ts: 30, subtype: 'model_refusal_fallback', level: 'warning', text: `notice ${id}`, data })
const answer: ChatMessage = { kind: 'assistant', id: 'a', ts: 31, blocks: [], streaming: false, parentToolUseId: null }

test('the pinned notice follows the chat record, stands in an old host row, and stays closed once closed', () => {
  const base: SessionRecord = { id: 's', claudeSessionId: 'c', title: 't', cwd: '/', model: 'claude-opus-5-6', permissionMode: 'default', createdAt: 1, lastActiveAt: 1, source: 'gui' }
  const view = modelSwitchOf(refusalLive, 'refusal-0001', 30)!
  assert.equal(pinnedModelSwitch({ ...base, modelSwitch: view }, [answer])?.view, view)
  // A session host before 1.0.82 keeps no switch and gives its rows no models.
  assert.deepEqual(pinnedModelSwitch(base, [row('old-1'), answer, row('old-2'), answer]), { id: 'old-2', at: 30, text: 'notice old-2' })
  // A newer host's row with the models but no switch on the record: the user has picked a model since.
  assert.equal(pinnedModelSwitch(base, [row('old-1'), row('new-1', { modelSwitch: view })]), undefined)
  assert.equal(pinnedModelSwitch(base, [answer]), undefined)
  assert.equal(pinnedModelSwitch({ ...base, modelSwitch: view }, [], ['refusal-0001']), undefined)
  assert.deepEqual(dismissedWith(['a', 'b'], 'a'), ['b', 'a'])
  assert.equal(dismissedWith(Array.from({ length: 200 }, (_, i) => `id-${i}`), 'new').length, 200)
  assert.equal(dismissedWith(undefined, 'x')[0], 'x')
})

test('the notice says in plain words why the model changed, for how long, and offers only a switch back that can work', () => {
  const refusal = modelSwitchOf(refusalLive, 'r', 1)!
  assert.equal(switchReason(refusal), "Opus 5.6's safeguards flagged this request (cybersecurity), so Claude Code sent it again on Opus 5.5")
  assert.equal(switchLasts(refusal), 'Claude Code moved this chat to Opus 5.5 for the rest of its session.')
  const failure = modelSwitchOf(failureLive, 'f', 1)!
  assert.equal(switchReason(failure), 'Fable 5.2 was overloaded')
  assert.equal(switchLasts(failure), 'Only that turn ran on Opus 5.6; the next turn tries Fable 5.2 again.')
  assert.equal(switchReason(modelSwitchOf(failureEntry, 'e', 1)!), 'Opus 5.6 is not available (retired, or unknown to this account)')
  const credits = modelSwitchOf({ ...creditsLive, persisted_as_default: true }, 'c', 1)!
  assert.equal(switchReason(credits), 'Fable 5.2 uses usage credits, and they were not allowed')
  assert.equal(switchLasts(credits), 'Claude Code moved this chat to Opus 5.6 for the rest of its session and made Opus 5.6 your default model.')
  assert.equal(switchLasts(modelSwitchOf({ ...refusalLive, scope: 'local' }, 'l', 1)!), 'Only one subagent answer came from Opus 5.5; the chat itself stays on Opus 5.6.')
  const native = { id: 's', claudeSessionId: 'c', title: 't', cwd: '/', permissionMode: 'default', createdAt: 1, lastActiveAt: 1, source: 'gui' } as SessionRecord
  assert.equal(canSwitchBack(refusal, native), true)
  assert.equal(canSwitchBack(failure, native), false, 'the next turn goes back by itself')
  assert.equal(canSwitchBack(credits, native), false, 'ClaudeGUI cannot show the usage-credit prompt, so it would switch again at once')
  assert.equal(canSwitchBack(refusal, { ...native, provider: 'codex' }), false)
  assert.equal(canSwitchBack(undefined, native), false)
})

/**
 * Runs the bundled Claude Code against a local stand-in for the Messages API that answers the first
 * model with `primary` and every other model normally. No request leaves this machine and the key is
 * synthetic.
 */
async function nativeSwitch(t: { signal: AbortSignal }, primary: 'not_found' | 'refusal') {
  const calls: string[] = []
  const unexpected: string[] = []
  const server = http.createServer(async (req, res) => {
    const route = new URL(req.url ?? '/', 'http://localhost').pathname
    if (req.method === 'HEAD' && route === '/api/hello') { res.writeHead(200); res.end(); return }
    if (req.method !== 'POST' || route !== '/v1/messages') { unexpected.push(`${req.method} ${route}`); res.writeHead(503); res.end(); return }
    const chunks: Buffer[] = []
    for await (const chunk of req) chunks.push(Buffer.from(chunk))
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    calls.push(body.model)
    if (body.model.startsWith('claude-opus-5-6') && primary === 'not_found') {
      res.writeHead(404, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ type: 'error', error: { type: 'not_found_error', message: `model: ${body.model}` } }))
      return
    }
    const refuse = body.model.startsWith('claude-opus-5-6') && primary === 'refusal'
    const usage = { input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }
    const text = refuse ? '' : 'Fixture response from the fallback model.'
    const stop = refuse ? 'refusal' : 'end_turn'
    const message = { id: `msg_fixture_${calls.length}`, type: 'message', role: 'assistant', model: body.model, content: text ? [{ type: 'text', text }] : [], stop_reason: stop, stop_sequence: null, usage, ...(refuse && { stop_details: { type: 'refusal', category: 'cyber', explanation: null } }) }
    if (!body.stream) { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(message)); return }
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    const event = (type: string, value: unknown) => res.write(`event: ${type}\ndata: ${JSON.stringify(value)}\n\n`)
    event('message_start', { type: 'message_start', message: { ...message, content: [], stop_reason: null, usage: { ...usage, output_tokens: 0 } } })
    if (text) {
      event('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } })
      event('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } })
      event('content_block_stop', { type: 'content_block_stop', index: 0 })
    }
    event('message_delta', { type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null, ...(refuse && { stop_details: message.stop_details }) }, usage: { output_tokens: refuse ? 0 : 20 } })
    event('message_stop', { type: 'message_stop' })
    res.end()
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address() as { port: number }
  const cwd = path.join(root, `model-switch-native-${primary}`)
  fs.mkdirSync(cwd, { recursive: true })
  const items: SDKUserMessage[] = []
  let waiter: ((value: IteratorResult<SDKUserMessage>) => void) | undefined
  const prompt: AsyncIterable<SDKUserMessage> = { [Symbol.asyncIterator]: () => ({ next: () => items.length ? Promise.resolve({ value: items.shift()!, done: false }) : new Promise((resolve) => { waiter = resolve }) }) }
  const messages: SDKMessage[] = []
  const app = runtime('claude-opus-5-6')
  let finished: (() => void) | undefined
  let q: Query | undefined
  let consume: Promise<void> | undefined
  t.signal.addEventListener('abort', () => finished?.(), { once: true })
  try {
    q = query({ prompt, options: {
      cwd, model: 'claude-opus-5-6', fallbackModel: 'claude-opus-5-5', settingSources: [], persistSession: false, maxTurns: 1,
      settings: { fastMode: false, autoCompactEnabled: false, autoMemoryEnabled: false, promptSuggestionEnabled: false },
      env: { ...process.env, ANTHROPIC_API_KEY: 'synthetic-test-key', ANTHROPIC_BASE_URL: `http://127.0.0.1:${address.port}`, DISABLE_TELEMETRY: '1', DISABLE_ERROR_REPORTING: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' }
    } })
    const done = new Promise<void>((resolve) => { finished = resolve })
    consume = (async () => { try { for await (const m of q!) { messages.push(m); app.handle(m); if (m.type === 'result') finished?.() } } catch { /* owned query closing */ } })()
    await q.initializationResult()
    const message: SDKUserMessage = { type: 'user', message: { role: 'user', content: 'Fixture prompt' }, parent_tool_use_id: null, uuid: randomUUID() as never }
    if (waiter) { const deliver = waiter; waiter = undefined; deliver({ value: message, done: false }) } else items.push(message)
    await done
    if (t.signal.aborted) throw new Error('Local model switch fixture timed out')
  } finally {
    waiter?.({ done: true, value: undefined as never }); q?.close(); await consume
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
  const notices = messages.filter((m) => m.type === 'system' && String((m as { subtype?: string }).subtype).startsWith('model_'))
  return { calls, unexpected, notices, app }
}

test('the bundled Claude Code reports a model it cannot use as a switch, and the chat keeps it', { timeout: 60000 }, async (t) => {
  const { calls, unexpected, notices, app } = await nativeSwitch(t, 'not_found')
  assert.deepEqual(unexpected, [])
  assert.deepEqual(notices.map((n) => [n.subtype, (n as { trigger?: string }).trigger]), [['model_fallback', 'model_not_found']])
  assert.ok(calls.some((m) => m.startsWith('claude-opus-5-6')) && calls.some((m) => m.startsWith('claude-opus-5-5')))
  assert.equal(app.record.modelSwitch?.cause, 'failure')
  assert.equal(app.record.modelSwitch?.from.replace(/\[1m\]$/, ''), 'claude-opus-5-6')
  assert.equal(app.record.modelSwitch?.to.replace(/\[1m\]$/, ''), 'claude-opus-5-5')
  const rows = app.rt.transcript.messages.filter((m) => m.kind === 'system' && m.subtype === 'model_fallback')
  assert.equal(rows.length, 1)
})

test('the bundled Claude Code reports a refusal retried on the fallback model as a switch of the chat', { timeout: 60000 }, async (t) => {
  const { calls, unexpected, notices, app } = await nativeSwitch(t, 'refusal')
  assert.deepEqual(unexpected, [])
  assert.deepEqual(notices.map((n) => n.subtype), ['model_refusal_fallback'])
  // Claude Code picks the model for a refused request itself (by the refusal's category), not the
  // configured fallback: 2.1.354 sent this cybersecurity refusal to Opus 4.8.
  const notice = notices[0] as unknown as { fallback_model: string; uuid: string }
  assert.equal(calls.at(-1), notice.fallback_model)
  assert.equal(app.record.modelSwitch?.id, notice.uuid)
  assert.equal(app.record.modelSwitch?.cause, 'refusal')
  assert.equal(app.record.modelSwitch?.lasts, 'session')
  assert.equal(app.record.modelSwitch?.trigger, 'cyber')
  assert.equal(app.record.modelSwitch?.from.replace(/\[1m\]$/, ''), 'claude-opus-5-6')
  assert.equal(app.record.modelSwitch?.to, notice.fallback_model)
  assert.notEqual(app.record.modelSwitch?.to, app.record.modelSwitch?.from)
})
