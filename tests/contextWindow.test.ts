import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { test } from 'node:test'
import { query, type SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import type { SessionLiveState } from '../src/shared/types'
import { contextUsageView, modelWindowFromResult, shownContextWindow } from '../src/shared/contextWindow'
import { AUTO_COMPACT_OFF_NOTE, compactionPoint, contextLevel, contextPercent, contextWindowOf, noCompactionPointNote } from '../src/renderer/src/lib/tasks'

const root = process.env.CONFIGURATION_TEST_ROOT!
if (!root) throw new Error('Run through scripts/test-configuration.mjs --context-window')

const live = (over: Partial<SessionLiveState>): SessionLiveState => ({ id: 'fixture', processAlive: true, status: 'idle', model: 'claude-opus-5-6', ...over }) as unknown as SessionLiveState
const usage = (totalTokens: number, maxTokens: number, percentage: number, extra: Record<string, unknown> = {}) => ({ totalTokens, maxTokens, percentage, model: 'claude-opus-5-6', categories: [], checkedAt: 0, ...extra })

test('the view keeps whether Claude Code compacts automatically, and the bar says so when it is off', () => {
  const base = { totalTokens: 450_010, maxTokens: 1_000_000, rawMaxTokens: 1_000_000, percentage: 45, categories: [] }
  // As Claude Code 2.1.354 reports it with autoCompactEnabled false (measured offline): no threshold, the model's 1M.
  const off = contextUsageView({ ...base, isAutoCompactEnabled: false, autoCompactThreshold: 967_000 }, 'claude-opus-5-6', 1)
  assert.equal(off.autoCompactEnabled, false)
  assert.equal(off.autoCompactThreshold, undefined)
  const on = contextUsageView({ ...base, isAutoCompactEnabled: true, autoCompactThreshold: 967_000 }, 'claude-opus-5-6', 1)
  assert.equal(on.autoCompactEnabled, true)
  assert.equal(on.autoCompactThreshold, 967_000)
  assert.equal(contextUsageView(base, 'claude-opus-5-6', 1).autoCompactEnabled, undefined)
  assert.equal(compactionPoint(live({ contextUsage: off })), undefined)
  assert.equal(noCompactionPointNote(live({ contextUsage: off })), AUTO_COMPACT_OFF_NOTE)
  assert.match(AUTO_COMPACT_OFF_NOTE, /Automatic compaction is off/)
  assert.match(AUTO_COMPACT_OFF_NOTE, /Prompt is too long/)
  // A session host before 1.0.87 does not say; the bar then claims nothing about automatic compaction.
  const unknown = noCompactionPointNote(live({ contextUsage: contextUsageView(base, 'claude-opus-5-6', 1) }))
  assert.equal(unknown, 'Claude Code has not reported where it compacts this chat.')
  assert.equal(noCompactionPointNote(undefined), unknown)
})

test("the chat's own model is read from a turn result; other models and bad values are not", () => {
  const modelUsage = {
    'claude-haiku-5-5': { contextWindow: 200_000, canonicalModel: 'claude-haiku-5-5' },
    'claude-opus-5-6': { contextWindow: 1_000_000, canonicalModel: 'claude-opus-5-6' }
  }
  assert.deepEqual(modelWindowFromResult(modelUsage, ['claude-opus-5-6']), { model: 'claude-opus-5-6', tokens: 1_000_000 })
  assert.deepEqual(modelWindowFromResult(modelUsage, ['claude-opus-5-6[1m]']), { model: 'claude-opus-5-6', tokens: 1_000_000 })
  assert.deepEqual(modelWindowFromResult({ 'claude-fable-5-2[1m]': { contextWindow: 1_000_000, canonicalModel: 'claude-fable-5-2' } }, [undefined, 'claude-fable-5-2']), { model: 'claude-fable-5-2', tokens: 1_000_000 })
  assert.equal(modelWindowFromResult(modelUsage, ['claude-sonnet-5-6']), undefined)
  assert.equal(modelWindowFromResult({ 'claude-opus-5-6': { contextWindow: 0 } }, ['claude-opus-5-6']), undefined)
  assert.equal(modelWindowFromResult(undefined, ['claude-opus-5-6']), undefined)
  assert.equal(modelWindowFromResult(modelUsage, [null, '']), undefined)
})

test("context is shown against the model's window when Claude Code measures against a lower one", () => {
  const modelWindow = { model: 'claude-opus-5-6', tokens: 1_000_000 }
  // Measured 2026-12-22 on Claude Code 2.1.354: a compacted chat on the "auto" window.
  const compacted = live({ contextUsage: usage(52_010, 400_000, 13, { autoCompactThreshold: 367_000, autoWindow: 400_000, autocompactSource: 'experiment' }), contextWindow: 400_000, modelWindow })
  assert.equal(contextWindowOf(compacted), 1_000_000)
  assert.equal(contextPercent(compacted), 5)
  assert.equal(contextLevel(compacted), 'ok')
  assert.deepEqual(compactionPoint(compacted), { at: 367_000, autoWindow: 400_000, ahead: undefined })
  // While Claude Code measures against the model's window, its own percentage is kept.
  const fresh = live({ contextUsage: usage(11_361, 1_000_000, 1, { autoCompactThreshold: 967_000, autoWindowAhead: 400_000 }), modelWindow })
  assert.equal(contextPercent(fresh), 1)
  assert.deepEqual(compactionPoint(fresh), { at: 967_000, autoWindow: undefined, ahead: 400_000 })
  // A window reported for another model (the chat has switched since) is not used.
  assert.equal(contextWindowOf(live({ model: 'claude-sonnet-5-6', contextUsage: usage(52_010, 400_000, 13, { model: 'claude-sonnet-5-6' }), modelWindow })), 400_000)
  // Claude Code's window is never shrunk: a provider chat it measures against 872k stays at 872k.
  assert.equal(shownContextWindow({ model: 'gpt-6.2-sol[1m]', contextUsage: usage(300_000, 872_000, 34, { model: 'gpt-6.2-sol[1m]' }), modelWindow: { model: 'gpt-6.2-sol', tokens: 200_000 } }, 200_000), 872_000)
  // Nothing measured yet: the last reply's tokens against the default window, as before.
  assert.equal(contextPercent(live({ contextTokens: 50_000 })), 25)
  assert.equal(contextPercent(live({})), undefined)
  assert.equal(compactionPoint(live({ contextUsage: usage(1, 1_000_000, 0) })), undefined)
})

/**
 * Native: the bundled Claude Code, a local stand-in API and a synthetic subscription login (made-up
 * plan details and ids, isolated config; other hosts go to a closed local port, so nothing leaves
 * the machine). Past 200k tokens Claude Code puts the chat on its lower "auto" window and measures
 * against it, while the turn result still reports the model's window.
 */
test("native: Claude Code's auto window lowers its own measure, the turn result keeps the model's window", async () => {
  const home = path.join(root, 'context-window-home')
  const config = path.join(home, '.claude')
  const work = path.join(root, 'context-window-work')
  fs.mkdirSync(config, { recursive: true })
  fs.mkdirSync(work, { recursive: true })
  const oauthAccount = { accountUuid: '00000000-0000-4000-8000-000000000001', organizationUuid: '00000000-0000-4000-8000-000000000002', emailAddress: 'fixture@example.invalid', billingType: 'stripe_subscription', organizationType: 'claude_max', organizationRateLimitTier: 'default_claude_max_5x', organizationRole: 'admin', hasExtraUsageEnabled: false, profileFetchedAt: Date.now() }
  fs.writeFileSync(path.join(config, '.claude.json'), JSON.stringify({ hasCompletedOnboarding: true, oauthAccount }))
  let reply = { input_tokens: 10, cache_creation_input_tokens: 0, cache_read_input_tokens: 300_000, output_tokens: 40 }
  const server = http.createServer(async (req, res) => {
    let raw = ''
    for await (const c of req) raw += c
    if (req.url?.startsWith('/v1/messages/count_tokens')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ input_tokens: Math.round(raw.length / 4) })); return }
    if (req.method === 'POST' && req.url?.startsWith('/v1/messages')) {
      const body = JSON.parse(raw || '{}') as { stream?: boolean }
      if (!body.stream) {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ id: 'msg_side', type: 'message', role: 'assistant', model: 'claude-opus-5-6', content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 5, output_tokens: 1 } }))
        return
      }
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      const ev = (type: string, data: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`)
      ev('message_start', { message: { id: 'msg_fixture', type: 'message', role: 'assistant', model: 'claude-opus-5-6', content: [], stop_reason: null, stop_sequence: null, usage: { ...reply, output_tokens: 1 } } })
      ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } })
      ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: '<summary>Fixture conversation.</summary>' } })
      ev('content_block_stop', { index: 0 })
      ev('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: reply.output_tokens } })
      ev('message_stop', {})
      res.end()
      return
    }
    res.writeHead(404, { 'content-type': 'application/json' }); res.end('{}')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as { port: number }).port
  const env = { PATH: process.env.PATH!, HOME: home, TMPDIR: root, CLAUDE_CONFIG_DIR: config, CLAUDE_CODE_OAUTH_TOKEN: 'synthetic-oauth-token', ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}`, DISABLE_TELEMETRY: '1', DISABLE_ERROR_REPORTING: '1', HTTPS_PROXY: 'http://127.0.0.1:9', HTTP_PROXY: 'http://127.0.0.1:9', NO_PROXY: '127.0.0.1,localhost' }
  const queue: SDKUserMessage[] = []
  let wake: (() => void) | undefined
  const prompt = { [Symbol.asyncIterator]: () => ({ next: async () => { while (!queue.length) await new Promise<void>((r) => (wake = r)); return { value: queue.shift()!, done: false as const } } }) }
  const q = query({ prompt, options: { cwd: work, model: 'claude-opus-5-6', settingSources: [], persistSession: false, env } })
  const it = q[Symbol.asyncIterator]()
  // The host's own steps: the result's model window, then Claude Code's context report.
  let state = live({})
  const turn = async (text: string) => {
    queue.push({ type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null, session_id: '' } as SDKUserMessage); wake?.()
    for (;;) {
      const { value: m, done } = await it.next()
      if (done) throw new Error('Claude Code ended')
      if (m.type === 'result') {
        const window = modelWindowFromResult((m as { modelUsage?: Parameters<typeof modelWindowFromResult>[0] }).modelUsage, ['claude-opus-5-6'])
        if (window) state = { ...state, modelWindow: window }
        break
      }
    }
    const view = contextUsageView(await q.getContextUsage(), 'claude-opus-5-6', Date.now())
    state = { ...state, contextUsage: view, contextWindow: view.maxTokens }
    return view
  }
  try {
    await q.initializationResult()
    const first = await turn('First question.')
    assert.deepEqual(state.modelWindow, { model: 'claude-opus-5-6', tokens: 1_000_000 })
    assert.ok(first.maxTokens < 1_000_000, `Claude Code's measure past 200k: ${first.maxTokens}`)
    assert.equal(first.autocompactSource, 'experiment')
    assert.equal(contextPercent(state), 30)
    const compacted = await turn('/compact')
    assert.equal(compacted.maxTokens, 400_000)
    assert.equal(compacted.autoWindow, 400_000)
    assert.equal(compacted.autoCompactThreshold, 367_000)
    assert.equal(compacted.autoCompactEnabled, true)
    assert.deepEqual(state.modelWindow, { model: 'claude-opus-5-6', tokens: 1_000_000 })
    assert.equal(contextWindowOf(state), 1_000_000)
    assert.ok(contextPercent(state)! <= 2, `after /compact: ${contextPercent(state)}% (Claude Code says ${compacted.percentage}%)`)
    assert.deepEqual(compactionPoint(state), { at: 367_000, autoWindow: 400_000, ahead: undefined })
    reply = { input_tokens: 10, cache_creation_input_tokens: 2_000, cache_read_input_tokens: 50_000, output_tokens: 40 }
    const next = await turn('Next question.')
    assert.equal(next.percentage, 13)
    assert.equal(contextPercent(state), 5)
  } finally {
    q.close()
    server.close()
  }
})
