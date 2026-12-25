import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { test } from 'node:test'
import { DEFAULT_SETTINGS } from '../src/shared/defaults'
import type { ChatMessage, SessionRecord } from '../src/shared/types'
import { SessionRuntime, type RuntimeDeps } from '../src/host/sessions/SessionRuntime'
import { promptsToPutBack, stillWaiting, stopTip } from '../src/renderer/src/lib/stoppedPrompts'

const root = process.env.CONFIGURATION_TEST_ROOT!
assert.ok(root && path.basename(root).startsWith('configuration-tests-'), 'Run through the isolated test script')

const user = (id: string): ChatMessage => ({ kind: 'user', id, ts: 1, text: id, parentToolUseId: null })
const reply = (blocks: unknown[], parentToolUseId: string | null = null) => ({ kind: 'assistant', id: randomUUID(), ts: 2, blocks, streaming: false, parentToolUseId }) as unknown as ChatMessage
const text = { type: 'text', text: 'word' }
const a = { id: 'a', text: 'a' }
const b = { id: 'b', text: 'b' }

test('a stopped turn puts a prompt back only when none waits and nothing has answered it', () => {
  assert.deepEqual(promptsToPutBack([a, b], ['b'], [user('a'), user('b')]), [], 'the waiting prompt is sent by Claude Code, so no copy goes into the box')
  assert.deepEqual(promptsToPutBack([a, { id: undefined }], [], [user('a')]), [], 'a prompt still on its way counts as waiting')
  assert.deepEqual(promptsToPutBack([a], [], [user('a'), reply([text])]), [], 'the answer has begun')
  assert.deepEqual(promptsToPutBack([a], [], [user('a'), reply([{ type: 'tool_use', id: 't', name: 'Bash', input: {} }])]), [], 'a tool is an answer too')
  assert.deepEqual(promptsToPutBack([a], [], [user('a')]), [a])
  assert.deepEqual(promptsToPutBack([a], [], [user('a'), reply([{ type: 'thinking', thinking: 'hm' }]), reply([{ type: 'text', text: ' ' }]), reply([text], 'task')]), [a], 'thinking, blanks and subagents answer nothing')
  assert.deepEqual(promptsToPutBack([a, b], [], [user('a'), reply([text]), user('b')]), [b], 'only the unanswered one')
  assert.deepEqual(promptsToPutBack([], [], [user('a')]), [])
  assert.deepEqual(stillWaiting([a, b], ['b']), [b])
  assert.deepEqual(stillWaiting([a, b], []), [])
  assert.equal(stopTip(0), 'Stop the current turn (⌘.)')
  assert.equal(stopTip(1), 'Stop the current turn (⌘.) and send your queued message right away')
  assert.equal(stopTip(2), 'Stop the current turn (⌘.) and send your 2 queued messages right away')
})

// The bundled Claude Code against a local stand-in for the Messages API: the first prompt is answered
// slowly, everything else at once. No request leaves this machine and the key is synthetic.
test('stopping a turn makes Claude Code send the waiting prompts at once, each a single time', { timeout: 45000 }, async () => {
  const requests: string[] = []
  const server = http.createServer(async (req, res) => {
    if (req.method !== 'POST' || !req.url?.startsWith('/v1/messages')) { res.writeHead(req.method === 'HEAD' ? 200 : 404); res.end(); return }
    let raw = ''
    for await (const chunk of req) raw += chunk
    const body = JSON.parse(raw)
    const message = { id: `msg_${randomUUID()}`, type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } }
    if (!body.stream) { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ...message, content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn' })); return }
    const sent = JSON.stringify(body.messages)
    if (body.tools?.length) requests.push(sent)
    let open = true
    res.on('close', () => { open = false })
    const event = (type: string, value: object) => { if (open) res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...value })}\n\n`) }
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    event('message_start', { message })
    event('content_block_start', { index: 0, content_block: { type: 'text', text: '' } })
    for (let i = 0; i < (sent.includes('waiting-one') ? 1 : 300) && open; i++) { event('content_block_delta', { index: 0, delta: { type: 'text_delta', text: `word${i} ` } }); await new Promise((r) => setTimeout(r, 50)) }
    event('content_block_stop', { index: 0 })
    event('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 5 } })
    event('message_stop', {})
    if (open) res.end()
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const cwd = path.join(root, 'stop-queued-project')
  fs.mkdirSync(cwd, { recursive: true })
  const id = randomUUID()
  const record: SessionRecord = { id, claudeSessionId: id, title: 'Stop fixture', cwd, model: 'claude-opus-5-6', permissionMode: 'default', createdAt: 1, lastActiveAt: 2, source: 'gui' }
  const env = { ...(process.env as Record<string, string>), ANTHROPIC_API_KEY: 'synthetic-test-key', ANTHROPIC_BASE_URL: `http://127.0.0.1:${(server.address() as { port: number }).port}` }
  const deps: RuntimeDeps = {
    getEnv: async () => env, launchProvider: async () => { throw new Error('No launcher allowed in this test') }, fastModel: async () => undefined, getExecutable: () => undefined,
    getSettings: () => ({ ...DEFAULT_SETTINGS, autoRecap: false, autoTitle: false }), appVersion: '1.0.88', onRateLimit: () => {}, emit: () => {}, saveRecord: () => {}, onTurnFinished: () => {}, onNeedsAttention: () => {}, onExit: () => {}, log: () => {}
  }
  const rt = new SessionRuntime(record, deps)
  const until = async (what: string, done: () => boolean) => {
    for (const end = Date.now() + 15000; !done(); await new Promise((r) => setTimeout(r, 20))) if (Date.now() > end) throw new Error(`Timed out: ${what}`)
  }
  try {
    await rt.send('first')
    await until('the first answer begins', () => rt.transcript.messages.some((m) => m.kind === 'assistant' && m.blocks.length > 0))
    const waiting = [await rt.send('waiting-one'), await rt.send('waiting-two')]
    await until('both wait', () => rt.live.queuedIds.length === 2)
    assert.deepEqual(rt.live.queuedIds, waiting)
    await rt.interrupt()
    await until('the waiting prompts are answered', () => requests.length === 2 && rt.live.status === 'idle' && !Object.keys(rt.live.promptDelivery).length)
    assert.equal(requests[1].split('waiting-one').length, 2)
    assert.equal(requests[1].split('waiting-two').length, 2)
    assert.deepEqual(rt.live.queuedIds, [])
    const rows = rt.transcript.messages.filter((m) => m.kind === 'user' && !m.synthetic).map((m) => m.id)
    assert.deepEqual(rows.slice(1), waiting, 'they stand in the chat once, in the order they were typed')
  } finally {
    await rt.stop()
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})
