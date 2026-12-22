import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { DEFAULT_SETTINGS } from '../src/shared/defaults'
import { APPLY_SCRIPT, Updater } from '../src/main/updater'

const root = process.env.CONFIGURATION_TEST_ROOT!
if (!root) throw new Error('Run through scripts/test-configuration.mjs --updater')

function updater(dir: string): Updater {
  fs.mkdirSync(dir, { recursive: true })
  return new Updater({
    appVersion: '1.0.84', bundlePath: path.join(dir, 'ClaudeGUI.app'), userDataPath: dir,
    getSettings: () => ({ ...DEFAULT_SETTINGS, updateWorkDir: path.join(dir, 'update') }), getEnv: async () => ({}),
    emit: () => {}, requestRestart: () => {}, log: () => {}
  })
}

const pending = (dir: string, hostPid?: number) =>
  fs.writeFileSync(path.join(dir, 'pending-update.json'), JSON.stringify({ from: '1.0.83', to: '1.0.84', at: 0, bundlePath: path.join(dir, 'ClaudeGUI.app'), logFile: path.join(dir, 'update.log'), ...(hostPid && { hostPid }) }))

test('after an update the app says plainly whether the session host survived it', () => {
  const dir = path.join(root, 'startup-notice')
  const u = updater(dir)
  // A process that has ended stands for a session host that did not survive.
  const ended = spawnSync('/usr/bin/true').pid!
  pending(dir, ended)
  const lost = u.takeStartupNotice()
  assert.equal(lost?.kind, 'error')
  assert.match(lost!.text, /Updated to ClaudeGUI 1\.0\.84, but the session host stopped during the update/)
  pending(dir, process.pid)
  assert.deepEqual(u.takeStartupNotice(), { kind: 'success', text: 'Updated to ClaudeGUI 1.0.84. Sessions and their background tasks kept running.' })
  // A note from a version that did not record the host.
  pending(dir)
  assert.equal(u.takeStartupNotice()?.kind, 'success')
  assert.equal(u.takeStartupNotice(), null)
})

test('the apply script leaves the installed bundle alone until macOS has finished with the exited app', { timeout: 60000 }, async () => {
  const dir = path.join(root, 'apply-script')
  const target = path.join(dir, 'install/ClaudeGUI.app')
  const fresh = path.join(dir, 'staging/ClaudeGUI.app')
  for (const [bundle, version] of [[target, 'old'], [fresh, 'new']]) {
    fs.mkdirSync(path.join(bundle, 'Contents/MacOS'), { recursive: true })
    fs.writeFileSync(path.join(bundle, 'Contents/version'), version)
  }
  const marker = path.join(dir, 'pending-update.json')
  fs.writeFileSync(marker, '{}')
  // Stand-in for open(1): the "new app" starts and removes the marker, as the real app does.
  const bin = path.join(dir, 'bin')
  fs.mkdirSync(bin, { recursive: true })
  fs.writeFileSync(path.join(bin, 'open'), `#!/bin/bash\nrm -f '${marker}'\n`, { mode: 0o755 })
  const script = path.join(dir, 'apply-update.sh')
  fs.writeFileSync(script, APPLY_SCRIPT, { mode: 0o755 })
  const log = path.join(dir, 'update.log')
  const app = spawn('/bin/sleep', ['1'])
  const exited = new Promise<number>((resolve) => app.on('exit', () => resolve(Date.now())))
  const helper = spawn('/bin/bash', [script, String(app.pid), target, fresh, log, marker], { env: { PATH: `${bin}:/usr/bin:/bin`, HOME: path.join(root, 'home') }, stdio: 'ignore' })
  const finished = new Promise<number | null>((resolve) => helper.on('exit', resolve))
  const appExit = await exited
  let swappedAt = 0
  while (!swappedAt) {
    if (fs.existsSync(path.join(target, 'Contents/version')) && fs.readFileSync(path.join(target, 'Contents/version'), 'utf8') === 'new') swappedAt = Date.now()
    else await new Promise((r) => setTimeout(r, 50))
  }
  assert.equal(await finished, 0)
  assert.ok(swappedAt - appExit >= 4800, `the bundle was swapped ${swappedAt - appExit} ms after the app exited`)
  assert.ok(!fs.existsSync(path.join(dir, 'install/ClaudeGUI.previous.app')), 'the previous bundle is removed once the new one runs')
  const said = fs.readFileSync(log, 'utf8')
  for (const step of ['waiting for pid', 'the app has exited; waiting 5 s for macOS to finish with it', 'installed new bundle', 'the new version is running', 'done']) assert.ok(said.includes(step), step)
})
