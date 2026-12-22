import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { test } from 'node:test'
import { query, type SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import type { ModelInfoView, SessionLiveState, SessionRecord } from '../src/shared/types'
import { claudeModelVersion, compareVersions, modelTooNewFor, newestKnownModels } from '../src/renderer/src/lib/claudeCodeModels'
import { CLAUDE_MODELS } from '../src/renderer/src/lib/models'

const root = process.env.CONFIGURATION_TEST_ROOT!
if (!root) throw new Error('Run through scripts/test-configuration.mjs --claude-code-models')

/** The models Claude Code reports (supportedModels), in its own words, read from 2.1.301 and 2.1.354. */
const reported = (rows: [string, string, string][]): ModelInfoView[] => rows.map(([value, displayName, description]) => ({ value, displayName, description }))
const REPORTED_2_1_301 = reported([
  ['default', 'Default (recommended)', 'Use the default model (currently Opus 5.5) · $4/$20 per Mtok'],
  ['opus', 'Opus', 'Opus 5.5 · Best for everyday, complex tasks · $4/$20 per Mtok'],
  ['fable', 'Fable', 'Fable 5.1 · Most capable for your hardest and longest-running tasks · $10/$50 per Mtok'],
  ['sonnet', 'Sonnet', 'Sonnet 5.5 · Efficient for routine tasks · $2/$10 per Mtok'],
  ['haiku', 'Haiku', 'Haiku 5.5 · Fastest for quick answers · $0.10/$0.50 per Mtok ($0.50/$2.50 for prompts over 100k)']
])
const REPORTED_2_1_354 = reported([
  ['default', 'Default (recommended)', 'Use the default model (currently Opus 5.6) · $4/$20 per Mtok'],
  ['opus', 'Opus', 'Opus 5.6 · For complex work and everyday tasks · $4/$20 per Mtok'],
  ['fable', 'Fable', 'Fable 5.2 · For your toughest challenges · $8/$40 per Mtok'],
  ['sonnet', 'Sonnet', 'Sonnet 5.6 · Most efficient for simpler tasks · $2/$10 per Mtok'],
  ['haiku', 'Haiku', 'Haiku 5.5 · Fastest for quick answers · $0.10/$0.50 per Mtok ($0.50/$2.50 for prompts over 100k)'],
  ['claude-opus-5-5', 'Opus 5.5', 'Newer version available · select Opus for Opus 5.6']
])

const record = (over: Partial<SessionRecord> = {}): SessionRecord => ({ id: 'fixture', claudeSessionId: 'fixture', title: 'Fixture', cwd: root, permissionMode: 'default', createdAt: 0, lastActiveAt: 0, lastPromptAt: 0, source: 'gui', ...over })
const live = (model: string, models: ModelInfoView[]): SessionLiveState => ({ id: 'fixture', processAlive: true, status: 'idle', model, models, claudeVersion: '2.1.301' }) as unknown as SessionLiveState

test('Claude model ids are read as family and version; aliases and other companies are not', () => {
  assert.deepEqual(claudeModelVersion('claude-opus-5-6'), { family: 'opus', version: [5, 6] })
  assert.deepEqual(claudeModelVersion('claude-opus-5-6[1m]'), { family: 'opus', version: [5, 6] })
  assert.deepEqual(claudeModelVersion('claude-haiku-4-5-20251001'), { family: 'haiku', version: [4, 5] })
  assert.deepEqual(claudeModelVersion('claude-opus-5'), { family: 'opus', version: [5, 0] })
  assert.deepEqual(claudeModelVersion('claude-sonnet-5-20260101'), { family: 'sonnet', version: [5, 0] })
  for (const other of ['opus', 'opus[1m]', 'default', 'gpt-6.1-sol[1m]', 'deepseek-flash', '', undefined]) assert.equal(claudeModelVersion(other), undefined, String(other))
  assert.ok(compareVersions('2.1.354', '2.1.301') > 0)
  assert.equal(compareVersions('2.1.301', '2.1.301'), 0)
  assert.ok(compareVersions([5, 6], [5]) > 0)
})

test('the newest model of each family is read from what each Claude Code reports', () => {
  assert.deepEqual(Object.fromEntries(newestKnownModels(REPORTED_2_1_301)), { opus: [5, 5], fable: [5, 1], sonnet: [5, 5], haiku: [5, 5] })
  assert.deepEqual(Object.fromEntries(newestKnownModels(REPORTED_2_1_354)), { opus: [5, 6], fable: [5, 2], sonnet: [5, 6], haiku: [5, 5] })
})

test('a chat on Claude Code 2.1.301 set to a model newer than it knows is found, and only that', () => {
  for (const m of ['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-fable-5-2', 'claude-fable-5-2[1m]']) assert.equal(modelTooNewFor(record({ model: m }), live(m, REPORTED_2_1_301)), m)
  for (const m of ['claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-5', 'claude-fable-5-1[1m]', 'claude-haiku-4-5', 'opus', 'default']) assert.equal(modelTooNewFor(record({ model: m }), live(m, REPORTED_2_1_301)), undefined, m)
  // The model the process runs is what counts; the record follows it.
  assert.equal(modelTooNewFor(record({ model: 'claude-opus-5-5' }), live('claude-opus-5-6', REPORTED_2_1_301)), 'claude-opus-5-6')
  // Another provider's models, a stopped chat (its next start runs the new Claude Code) and an unreported list are left alone.
  assert.equal(modelTooNewFor(record({ model: 'claude-opus-5-6', provider: 'codex' }), live('claude-opus-5-6', REPORTED_2_1_301)), undefined)
  assert.equal(modelTooNewFor(record({ model: 'claude-opus-5-6' }), { ...live('claude-opus-5-6', REPORTED_2_1_301), processAlive: false }), undefined)
  assert.equal(modelTooNewFor(record({ model: 'claude-opus-5-6' }), live('claude-opus-5-6', [])), undefined)
  for (const m of CLAUDE_MODELS) assert.equal(modelTooNewFor(record({ model: m }), live(m, REPORTED_2_1_354)), undefined, m)
})

test('the bundled Claude Code knows every Claude model ClaudeGUI offers, and gives Opus 5.6 its 1M window', { timeout: 60000 }, async () => {
  const requests: string[] = []
  const server = http.createServer(async (req, res) => {
    for await (const _ of req) { /* drain */ }
    const route = new URL(req.url ?? '/', 'http://localhost').pathname
    requests.push(`${req.method} ${route}`)
    if (req.method === 'POST' && route === '/v1/messages/count_tokens') { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"input_tokens":1000}'); return }
    res.writeHead(req.method === 'HEAD' ? 200 : 503)
    res.end()
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const cwd = path.join(root, 'claude-code-models')
  fs.mkdirSync(cwd, { recursive: true })
  const idle: AsyncIterable<SDKUserMessage> = { [Symbol.asyncIterator]: () => ({ next: () => new Promise<IteratorResult<SDKUserMessage>>(() => {}) }) }
  const q = query({ prompt: idle, options: {
    cwd, model: 'claude-opus-5-6', settingSources: [], persistSession: false,
    settings: { fastMode: false, autoMemoryEnabled: false, promptSuggestionEnabled: false },
    env: { ...process.env, ANTHROPIC_API_KEY: 'synthetic-test-key', ANTHROPIC_BASE_URL: `http://127.0.0.1:${(server.address() as { port: number }).port}`, DISABLE_TELEMETRY: '1', DISABLE_ERROR_REPORTING: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' }
  } })
  try {
    const init = await q.initializationResult()
    const models = init.models.map((m) => ({ value: m.value, displayName: m.displayName, description: m.description }))
    for (const m of CLAUDE_MODELS) {
      assert.ok(claudeModelVersion(m), `${m} is read as a Claude model, so the check covers it`)
      assert.equal(modelTooNewFor(record({ model: m }), live(m, models)), undefined, `the bundled Claude Code does not know ${m}`)
    }
    const usage = await q.getContextUsage()
    assert.equal(usage.rawMaxTokens || usage.maxTokens, 1_000_000)
  } finally {
    q.close()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
  assert.deepEqual(requests.filter((r) => !/^(HEAD \/api\/hello|POST \/v1\/messages\/count_tokens)$/.test(r)), [])
})
