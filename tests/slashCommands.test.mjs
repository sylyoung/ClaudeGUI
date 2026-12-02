import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createRequire } from 'node:module'
import ts from 'typescript'

function moduleUrl(file, imports = {}) {
  let source = fs.readFileSync(new URL(file, import.meta.url), 'utf8')
  for (const [name, url] of Object.entries(imports)) source = source.replaceAll(`'${name}'`, `'${url}'`)
  const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText
  return `data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`
}

const { SlashCommandLister } = await import(moduleUrl('../src/main/slashCommands.ts', {
  '@anthropic-ai/claude-agent-sdk': import.meta.resolve('@anthropic-ai/claude-agent-sdk'),
  '@shared/util': moduleUrl('../src/shared/util.ts')
}))

let exe = ''
try { exe = path.join(path.dirname(createRequire(import.meta.url).resolve('@anthropic-ai/claude-agent-sdk-darwin-arm64/package.json')), 'claude') } catch { /* another platform */ }

/** A folder and a home of its own, with a skill and a command at each level and hooks that leave a mark. */
function scratch(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'slash-commands-')))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const home = path.join(root, 'home')
  const cwd = path.join(root, 'project')
  const marks = path.join(root, 'marks')
  const skill = (dir, name) => {
    fs.mkdirSync(path.join(dir, name), { recursive: true })
    fs.writeFileSync(path.join(dir, name, 'SKILL.md'), `---\nname: ${name}\ndescription: Test skill\n---\n\nTest.\n`)
  }
  const hook = (name) => JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: 'command', command: `touch ${JSON.stringify(path.join(marks, name))}` }] }] } })
  fs.mkdirSync(marks, { recursive: true })
  skill(path.join(home, '.claude', 'skills'), 'user-test-skill')
  skill(path.join(cwd, '.claude', 'skills'), 'project-test-skill')
  fs.mkdirSync(path.join(cwd, '.claude', 'commands'), { recursive: true })
  fs.writeFileSync(path.join(cwd, '.claude', 'commands', 'project-test-command.md'), '---\ndescription: Test command\nargument-hint: <thing>\n---\n\nTest $ARGUMENTS\n')
  fs.writeFileSync(path.join(home, '.claude', 'settings.json'), hook('user'))
  fs.writeFileSync(path.join(cwd, '.claude', 'settings.json'), hook('project'))
  // A fake key and a closed port: nothing may leave the machine.
  const env = {
    PATH: process.env.PATH, HOME: home, CLAUDE_CONFIG_DIR: path.join(home, '.claude'), TMPDIR: root + '/',
    CLAUDE_CODE_DISABLE_KEYCHAIN_STORAGE: '1', ANTHROPIC_API_KEY: 'test-key', ANTHROPIC_BASE_URL: 'http://127.0.0.1:9',
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_TELEMETRY: '1', NO_PROXY: '*'
  }
  return { home, cwd, marks, env }
}

function lister(s, own = [], executable = exe) {
  const calls = { commands: 0, list: 0 }
  const logs = []
  const record = { id: 'chat', cwd: s.cwd, claudeSessionId: 'chat', permissionMode: 'default', createdAt: 0, lastActiveAt: 0 }
  const host = {
    commands: async () => { calls.commands += 1; return own },
    list: async () => { calls.list += 1; return { records: [record] } }
  }
  const settings = { useProjectSettings: true, useLocalSettings: true, allowedTools: '', disallowedTools: '', extraEnv: '' }
  return { calls, logs, lister: new SlashCommandLister({ host, getSettings: () => settings, getEnv: async () => s.env, getExecutable: () => executable, appVersion: 'test', log: (m) => logs.push(m) }) }
}

test('a running chat keeps the list its own process reported', async (t) => {
  const s = scratch(t)
  const own = [{ name: 'compact', description: 'Compact', argumentHint: '' }]
  const { lister: l, calls } = lister(s, own)
  assert.deepEqual(await l.forChat('chat'), own)
  assert.equal(calls.list, 0)
})

test('a chat without a process gets Claude Code’s list for its folder, without hooks or a transcript', { skip: !exe && 'no bundled Claude Code for this platform' }, async (t) => {
  const s = scratch(t)
  const { lister: l, logs } = lister(s)
  const list = await l.forChat('chat')
  const names = list.map((c) => c.name)
  for (const name of ['user-test-skill', 'project-test-skill', 'project-test-command', 'compact']) assert.ok(names.includes(name), name)
  assert.equal(list.find((c) => c.name === 'project-test-command').argumentHint, '<thing>')
  assert.deepEqual(logs, [])
  await new Promise((r) => setTimeout(r, 1000))
  assert.deepEqual(fs.readdirSync(s.marks), [], 'no SessionStart hook ran')
  assert.equal(fs.existsSync(path.join(s.home, '.claude', 'projects')) && fs.readdirSync(path.join(s.home, '.claude', 'projects'), { recursive: true }).some((f) => String(f).endsWith('.jsonl')), false, 'no transcript was written')
  const t0 = Date.now()
  assert.deepEqual(await l.forChat('chat'), list)
  assert.ok(Date.now() - t0 < 200, 'the folder’s list is kept for the next menu')
})

test('without a Claude Code executable the menu keeps its own entries', async (t) => {
  const { lister: l } = lister(scratch(t), [], '')
  assert.deepEqual(await l.forChat('chat'), [])
})
