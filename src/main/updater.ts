/**
 * In-app updater for a locally built, unsigned app.
 *
 * Releases are git tags (v1.0.2 …) of the ClaudeGUI repository. "Check" clones or fetches the
 * repository into the update work folder and looks for a tag newer than the running version.
 * "Install" checks that tag out, installs dependencies when the lock file changed, builds the
 * bundle into a staging folder and verifies its version. "Apply" starts a small shell helper that
 * waits for the app to quit, swaps the bundle at the app's current location, reopens it and checks
 * that the new version came up (it deletes the marker file at start); otherwise the previous bundle
 * is restored. The session host (a separate process) keeps every Claude process alive meanwhile.
 */
import { spawn, type ChildProcess } from 'child_process'
import { createHash } from 'crypto'
import fs from 'fs'
import os from 'os'
import path from 'path'
import type { AppSettings, StartupNotice, UpdateState, UpdateStatus } from '@shared/types'
import { DEFAULT_UPDATE_REPO } from '@shared/defaults'
import { compareVersions, parseVersion } from '@shared/util'
import { findOnPath } from './shellService'
import { applyUpdateRoute, chooseUpdateRoute } from './systemProxy'

export interface UpdaterDeps {
  appVersion: string
  bundlePath: string | undefined
  userDataPath: string
  getSettings(): AppSettings
  getEnv(): Promise<Record<string, string>>
  emit(state: UpdateState): void
  /** Quit the app without stopping the session host; the helper script relaunches it. */
  requestRestart(): void
  log(...args: unknown[]): void
}

interface PendingMarker {
  from: string
  to: string
  at: number
  bundlePath: string
  logFile: string
  /** The session host running when the update began, which an update must leave running. */
  hostPid?: number
}

const LOG_TAIL = 400

/** Whether a process exists; one this user may not signal still counts as running. */
function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM'
  }
}
const STEP_COUNT = 4

export class Updater {
  state: UpdateState
  private child: ChildProcess | null = null
  private cancelled = false
  private busy = false
  private latestTag: string | undefined
  private emitTimer: NodeJS.Timeout | null = null
  private emitDirty = false

  constructor(private deps: UpdaterDeps) {
    const supported = Boolean(deps.bundlePath)
    this.state = {
      status: supported ? 'idle' : 'unsupported',
      currentVersion: deps.appVersion,
      log: [],
      autoRestart: deps.getSettings().updateAutoRestart !== false,
      bundlePath: deps.bundlePath,
      workDir: this.workDir,
      logFile: this.logFile,
      error: supported ? undefined : 'In-app updates work only when running the built ClaudeGUI.app (not in development mode).'
    }
  }

  // ------------------------------------------------------------- locations

  get workDir(): string {
    const custom = this.deps.getSettings().updateWorkDir?.trim()
    return process.env.CLAUDEGUI_UPDATE_DIR || custom || path.join(os.homedir(), 'Library', 'Caches', 'ClaudeGUI', 'update')
  }
  get srcDir(): string {
    return path.join(this.workDir, 'src')
  }
  get stagingDir(): string {
    return path.join(this.workDir, 'staging')
  }
  get logFile(): string {
    return path.join(this.workDir, 'update.log')
  }
  get repo(): string {
    return this.deps.getSettings().updateRepo?.trim() || DEFAULT_UPDATE_REPO
  }
  private get markerPath(): string {
    return path.join(this.deps.userDataPath, 'pending-update.json')
  }

  /** Read (and clear) the note left by the previous run's apply step. */
  takeStartupNotice(): StartupNotice | null {
    let marker: PendingMarker | null = null
    try {
      marker = JSON.parse(fs.readFileSync(this.markerPath, 'utf8')) as PendingMarker
      fs.unlinkSync(this.markerPath)
    } catch {
      return null
    }
    if (!marker) return null
    // Running the target version or a newer one (e.g. a build installed by hand meanwhile) counts as applied.
    const applied = parseVersion(marker.to) ? compareVersions(this.deps.appVersion, marker.to) >= 0 : marker.to === this.deps.appVersion
    if (applied) {
      this.deps.log(`[update] applied ${marker.from} -> ${this.deps.appVersion}`)
      if (marker.hostPid && !isAlive(marker.hostPid)) {
        this.deps.log(`[update] the session host (pid ${marker.hostPid}) did not survive the update`)
        return { kind: 'error', text: `Updated to ClaudeGUI ${this.deps.appVersion}, but the session host stopped during the update, so every chat's Claude Code process ended. A chat starts again with its next message; background tasks that were running in it have to be started again. See the update log in Settings → About.` }
      }
      return { kind: 'success', text: `Updated to ClaudeGUI ${this.deps.appVersion}. Sessions and their background tasks kept running.` }
    }
    this.deps.log(`[update] marker says ${marker.to} but running ${this.deps.appVersion}`)
    return { kind: 'error', text: `The update to ${marker.to} was not applied (still running ${this.deps.appVersion}). See the update log in Settings → About.` }
  }

  // ---------------------------------------------------------------- state

  private set(patch: Partial<UpdateState>): void {
    this.state = { ...this.state, ...patch, workDir: this.workDir, logFile: this.logFile, autoRestart: this.deps.getSettings().updateAutoRestart !== false }
    this.emit(patch.status !== undefined)
  }

  private emit(now = false): void {
    this.emitDirty = true
    if (now) {
      if (this.emitTimer) {
        clearTimeout(this.emitTimer)
        this.emitTimer = null
      }
      this.emitDirty = false
      this.deps.emit(this.state)
      return
    }
    if (this.emitTimer) return
    this.emitTimer = setTimeout(() => {
      this.emitTimer = null
      if (this.emitDirty) {
        this.emitDirty = false
        this.deps.emit(this.state)
      }
    }, 120)
  }

  private logLine(line: string): void {
    const text = line.replace(/\r/g, '').trimEnd()
    if (!text) return
    const log = this.state.log.length >= LOG_TAIL ? this.state.log.slice(-LOG_TAIL + 1) : this.state.log.slice()
    log.push(text)
    this.state = { ...this.state, log }
    try {
      fs.mkdirSync(this.workDir, { recursive: true })
      fs.appendFileSync(this.logFile, `[${new Date().toISOString()}] ${text}\n`)
    } catch {
      /* logging only */
    }
    this.emit()
  }

  private step(index: number, label: string): void {
    this.logLine(`── ${label}`)
    this.set({ step: label, stepIndex: index, stepCount: STEP_COUNT })
  }

  private fail(err: unknown, fallbackStatus: UpdateStatus = 'error'): void {
    const message = (err as Error)?.message ?? String(err)
    this.logLine(`✗ ${message}`)
    this.deps.log(`[update] ${message}`)
    if (this.cancelled) this.set({ status: this.latestTag ? 'available' : 'idle', step: undefined, error: undefined })
    else this.set({ status: fallbackStatus, step: undefined, error: message })
  }

  // ---------------------------------------------------------- processes

  private async toolEnv(): Promise<Record<string, string>> {
    const env = { ...(await this.deps.getEnv()) }
    // The tools an update runs (git, npm) take their route from the environment, while the app's own
    // requests go through Chromium, which reads the macOS proxy settings without being told. When the
    // direct route to GitHub is blocked, an update only works if those tools are given the proxy the
    // system already declares — otherwise they fail where every browser on the machine succeeds.
    const route = await chooseUpdateRoute(env)
    applyUpdateRoute(env, route)
    this.deps.log(route.proxy
      ? `[update] update tools use ${route.proxy} (${route.reason})`
      : `[update] update tools go direct (${route.reason})`)
    const https = env.HTTPS_PROXY || env.https_proxy
    const http = env.HTTP_PROXY || env.http_proxy
    if (https || http) {
      // @electron/get (Electron download during npm ci / electron-builder) needs these to use a proxy.
      env.ELECTRON_GET_USE_PROXY = '1'
      env.GLOBAL_AGENT_HTTPS_PROXY = https || http || ''
      env.GLOBAL_AGENT_HTTP_PROXY = http || https || ''
      const noProxy = env.NO_PROXY || env.no_proxy
      if (noProxy) env.GLOBAL_AGENT_NO_PROXY = noProxy
    }
    env.FORCE_COLOR = '0'
    env.NO_COLOR = '1'
    env.npm_config_color = 'false'
    env.npm_config_progress = 'false'
    delete env.ELECTRON_RUN_AS_NODE
    return env
  }

  private need(cmd: string, env: Record<string, string>): string {
    const found = findOnPath(cmd, env.PATH)
    if (!found) throw new Error(`"${cmd}" was not found on your shell PATH. Install it (or fix PATH) and try again.`)
    return found
  }

  private run(cmd: string, args: string[], opts: { cwd?: string; env: Record<string, string>; label: string; capture?: boolean }): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      if (this.cancelled) return reject(new Error('Cancelled'))
      this.logLine(`$ ${[path.basename(cmd), ...args].join(' ')}`)
      const child = spawn(cmd, args, { cwd: opts.cwd, env: opts.env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
      this.child = child
      let out = ''
      let rest = { out: '', err: '' }
      const feed = (key: 'out' | 'err', chunk: string) => {
        const text = rest[key] + chunk
        const lines = text.split('\n')
        rest[key] = lines.pop() ?? ''
        for (const l of lines) {
          if (opts.capture && key === 'out') out += l + '\n'
          else this.logLine(l)
        }
      }
      // Decoded by the stream itself, which holds back the trailing bytes of a character split
      // between two chunks; decoding each chunk here would turn such a character into a question
      // mark in the update log.
      child.stdout?.setEncoding('utf8')
      child.stderr?.setEncoding('utf8')
      child.stdout?.on('data', (c: string) => feed('out', c))
      child.stderr?.on('data', (c: string) => feed('err', c))
      child.on('error', (err) => {
        this.child = null
        reject(new Error(`${opts.label}: ${err.message}`))
      })
      child.on('close', (code, signal) => {
        this.child = null
        if (rest.out) (opts.capture ? (out += rest.out) : this.logLine(rest.out))
        if (rest.err) this.logLine(rest.err)
        rest = { out: '', err: '' }
        if (this.cancelled) return reject(new Error('Cancelled'))
        if (code === 0) return resolve(out)
        reject(new Error(`${opts.label} failed (exit ${code ?? signal ?? '?'})`))
      })
    })
  }

  cancel(): void {
    if (!this.busy) return
    this.cancelled = true
    const child = this.child
    if (child?.pid) {
      try {
        process.kill(-child.pid, 'SIGTERM')
      } catch {
        child.kill('SIGTERM')
      }
    }
    this.logLine('cancelled by user')
  }

  // ----------------------------------------------------------------- source

  private async ensureSource(git: string, env: Record<string, string>): Promise<void> {
    fs.mkdirSync(this.workDir, { recursive: true })
    const gitDir = path.join(this.srcDir, '.git')
    if (fs.existsSync(gitDir)) {
      const url = (await this.run(git, ['-C', this.srcDir, 'remote', 'get-url', 'origin'], { env, label: 'git remote', capture: true })).trim()
      if (url !== this.repo) await this.run(git, ['-C', this.srcDir, 'remote', 'set-url', 'origin', this.repo], { env, label: 'git remote set-url' })
      try {
        await this.run(git, ['-C', this.srcDir, 'fetch', '--tags', '--prune', '--force', '--quiet', 'origin'], { env, label: 'git fetch' })
        return
      } catch (err) {
        if (this.cancelled) throw err
        this.logLine(`fetch failed (${(err as Error).message}); cloning again`)
        fs.rmSync(this.srcDir, { recursive: true, force: true })
      }
    }
    fs.rmSync(this.srcDir, { recursive: true, force: true })
    await this.run(git, ['clone', '--quiet', this.repo, this.srcDir], { env, label: 'git clone' })
  }

  private async notesFor(git: string, env: Record<string, string>, tag: string, version: string): Promise<string | undefined> {
    try {
      const md = await this.run(git, ['-C', this.srcDir, 'show', `${tag}:CHANGELOG.md`], { env, label: 'git show', capture: true })
      const lines = md.split('\n')
      const start = lines.findIndex((l) => new RegExp(`^##\\s+v?${version.replace(/\./g, '\\.')}(\\s|$)`).test(l))
      if (start < 0) return undefined
      let end = lines.length
      for (let i = start + 1; i < lines.length; i++) {
        if (/^##\s/.test(lines[i])) {
          end = i
          break
        }
      }
      return lines.slice(start, end).join('\n').trim()
    } catch {
      return undefined
    }
  }

  // ------------------------------------------------------------------ check

  async check(): Promise<UpdateState> {
    if (this.state.status === 'unsupported' || this.busy) return this.state
    this.busy = true
    this.cancelled = false
    try {
      this.set({ status: 'checking', error: undefined, step: 'Fetching release tags', stepIndex: undefined, log: [], notes: undefined })
      const env = await this.toolEnv()
      const git = this.need('git', env)
      this.logLine(`repository: ${this.repo}`)
      await this.ensureSource(git, env)
      const out = await this.run(git, ['-C', this.srcDir, 'tag', '--list'], { env, label: 'git tag', capture: true })
      const tags = out
        .split('\n')
        .map((t) => t.trim())
        .filter((t) => parseVersion(t) !== null)
        .sort(compareVersions)
      const latestTag = tags[tags.length - 1]
      const latest = latestTag ? latestTag.replace(/^v/, '') : undefined
      const checkedAt = Date.now()
      this.logLine(`tags: ${tags.join(', ') || '(none)'}; running ${this.state.currentVersion}`)
      if (!latest || compareVersions(latest, this.state.currentVersion) <= 0) {
        this.latestTag = undefined
        this.set({ status: 'up-to-date', latestVersion: latest, checkedAt, step: undefined, notes: undefined })
        return this.state
      }
      this.latestTag = latestTag
      const notes = await this.notesFor(git, env, latestTag, latest)
      this.set({ status: 'available', latestVersion: latest, notes, checkedAt, step: undefined })
      return this.state
    } catch (err) {
      this.fail(err)
      return this.state
    } finally {
      this.busy = false
    }
  }

  // ---------------------------------------------------------------- install

  private lockChanged(): boolean {
    const lock = path.join(this.srcDir, 'package-lock.json')
    const marker = path.join(this.srcDir, 'node_modules', '.claudegui-lock-sha256')
    if (!fs.existsSync(path.join(this.srcDir, 'node_modules')) || !fs.existsSync(lock)) return true
    const hash = createHash('sha256').update(fs.readFileSync(lock)).digest('hex')
    try {
      return fs.readFileSync(marker, 'utf8').trim() !== hash
    } catch {
      return true
    }
  }

  private writeLockMarker(): void {
    const lock = path.join(this.srcDir, 'package-lock.json')
    const marker = path.join(this.srcDir, 'node_modules', '.claudegui-lock-sha256')
    try {
      fs.writeFileSync(marker, createHash('sha256').update(fs.readFileSync(lock)).digest('hex'))
    } catch {
      /* next time: reinstall */
    }
  }

  private newBundlePath(): string {
    return path.join(this.stagingDir, 'mac-arm64', 'ClaudeGUI.app')
  }

  private bundleVersion(bundle: string): string | undefined {
    try {
      const plist = fs.readFileSync(path.join(bundle, 'Contents', 'Info.plist'), 'utf8')
      const m = /<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/.exec(plist)
      return m?.[1]
    } catch {
      return undefined
    }
  }

  /** Build the latest version into the staging folder; restarts automatically when configured. */
  async install(): Promise<UpdateState> {
    if (this.state.status === 'unsupported' || this.busy) return this.state
    if (!this.latestTag) {
      await this.check()
      if (this.state.status !== 'available' || !this.latestTag) return this.state
    }
    const tag = this.latestTag
    const version = this.state.latestVersion || tag.replace(/^v/, '')
    this.busy = true
    this.cancelled = false
    try {
      this.set({ status: 'building', error: undefined, startedAt: Date.now(), finishedAt: undefined, log: [] })
      const env = await this.toolEnv()
      const git = this.need('git', env)
      const npm = this.need('npm', env)
      this.need('node', env)

      this.step(1, `Checking out ${tag}`)
      await this.ensureSource(git, env)
      await this.run(git, ['-C', this.srcDir, 'checkout', '--force', '--detach', `tags/${tag}`], { env, label: 'git checkout' })
      await this.run(git, ['-C', this.srcDir, 'clean', '-fdx', '-e', 'node_modules', '--quiet'], { env, label: 'git clean' })

      this.step(2, 'Installing dependencies')
      if (this.lockChanged()) {
        await this.run(npm, ['ci', '--no-audit', '--no-fund', '--loglevel', 'error'], { cwd: this.srcDir, env, label: 'npm ci' })
        this.writeLockMarker()
      } else this.logLine('dependencies unchanged (lock file hash matches); skipping npm ci')

      this.step(3, `Building ClaudeGUI ${version}`)
      fs.rmSync(this.stagingDir, { recursive: true, force: true })
      await this.run(npm, ['run', 'build:mac', '--', `--config.directories.output=${this.stagingDir}`], { cwd: this.srcDir, env, label: 'build' })

      this.step(4, 'Verifying the new bundle')
      const bundle = this.newBundlePath()
      const built = this.bundleVersion(bundle)
      if (!built) throw new Error(`No app bundle found at ${bundle}`)
      if (built !== version) throw new Error(`Built bundle reports version ${built}, expected ${version}`)
      this.logLine(`✓ ClaudeGUI ${built} built at ${bundle}`)
      this.set({ status: 'ready', step: undefined, finishedAt: Date.now() })
      if (this.state.autoRestart) {
        this.logLine('restarting into the new version in 2 seconds…')
        setTimeout(() => void this.apply().catch((err) => this.fail(err)), 2000)
      }
      return this.state
    } catch (err) {
      this.fail(err)
      return this.state
    } finally {
      this.busy = false
    }
  }

  // ------------------------------------------------------------------ apply

  /** The pid of the running session host, from the file it keeps in the data folder. */
  private hostPid(): number | undefined {
    try {
      const pid = (JSON.parse(fs.readFileSync(path.join(this.deps.userDataPath, 'session-host.json'), 'utf8')) as { pid?: unknown }).pid
      return typeof pid === 'number' && pid > 0 ? pid : undefined
    } catch {
      return undefined
    }
  }

  /** Hand over to the helper script and quit; the script swaps the bundle and reopens the app. */
  async apply(): Promise<void> {
    if (this.state.status !== 'ready') throw new Error('No update has been built yet')
    const target = this.deps.bundlePath
    const source = this.newBundlePath()
    if (!target) throw new Error('Cannot determine the running app bundle')
    if (!fs.existsSync(source)) throw new Error(`Built bundle is missing: ${source}`)
    this.set({ status: 'applying', step: 'Restarting into the new version…' })
    const script = path.join(this.workDir, 'apply-update.sh')
    fs.writeFileSync(script, APPLY_SCRIPT, { mode: 0o755 })
    const marker: PendingMarker = { from: this.state.currentVersion, to: this.state.latestVersion || '?', at: Date.now(), bundlePath: target, logFile: this.logFile, hostPid: this.hostPid() }
    fs.writeFileSync(this.markerPath, JSON.stringify(marker, null, 2))
    this.logLine(`handing over to ${script}`)
    // `open` does not forward the environment; keep ClaudeGUI's own overrides (isolated data dir, debug port…).
    const envArgs: string[] = []
    for (const [k, v] of Object.entries(process.env)) if (k.startsWith('CLAUDEGUI_') && typeof v === 'string') envArgs.push('--env', `${k}=${v}`)
    const child = spawn('/bin/bash', [script, String(process.pid), target, source, this.logFile, this.markerPath, ...envArgs], { detached: true, stdio: 'ignore', cwd: this.workDir })
    child.unref()
    this.deps.requestRestart()
  }
}

export const APPLY_SCRIPT = `#!/bin/bash
# ClaudeGUI update helper: wait for the app to exit, swap the bundle in place, reopen the app and
# make sure it came back (the app deletes the marker file as soon as it starts).
# Usage: apply-update.sh <app pid> <installed bundle> <new bundle> <log file> <marker file> [--env VAR=value ...]
PID="$1"; TARGET="$2"; NEW="$3"; LOG="$4"; MARKER="$5"; shift 5
exec >>"$LOG" 2>&1
stamp() { date '+%Y-%m-%dT%H:%M:%S'; }
say() { echo "[$(stamp)] apply: $*"; }
notify() { osascript -e "display notification \\"$1\\" with title \\"ClaudeGUI update\\"" >/dev/null 2>&1; }
exe_name() { /usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$1/Contents/Info.plist" 2>/dev/null || basename "\${1%.app}"; }
# The app removes the marker when it starts; wait up to $1 seconds for that.
started() { local i; for i in $(seq 1 $(( $1 * 4 ))); do [ -e "$MARKER" ] || return 0; sleep 0.25; done; return 1; }
# "-n": the session host keeps running from this bundle, and hosts started by older versions are
# registered with LaunchServices as an instance of the app; asking to activate that fails with
# error -600, so always request a new instance.
try_open() { local i; for i in $(seq 1 20); do open -n "$@" "$TARGET" && return 0; sleep 0.5; done; return 1; }
# Last resort: start the executable directly, with the CLAUDEGUI_* overrides exported.
try_exec() {
  local exe="$TARGET/Contents/MacOS/$(exe_name "$TARGET")" a
  for a in "$@"; do case "$a" in --env) ;; *=*) export "$a" ;; esac; done
  [ -x "$exe" ] || return 1
  nohup "$exe" >/dev/null 2>&1 &
  return 0
}
launch() {
  if try_open "$@"; then
    started 45 && return 0
    say "open(1) accepted the request but the app did not start within 45 s"
  else
    say "open(1) kept failing"
  fi
  say "starting the executable directly"
  try_exec "$@" && started 30 && return 0
  return 1
}
say "waiting for pid $PID to exit"
for i in $(seq 1 240); do kill -0 "$PID" 2>/dev/null || break; sleep 0.25; done
if kill -0 "$PID" 2>/dev/null; then say "app still running after 60 s, giving up"; exit 1; fi
# When the app exits, macOS decides whether the processes it started (the session host, and this
# script) may keep running, and reads the installed bundle's signature to ask. A bundle being
# swapped at that moment makes the check fail, and macOS then ends those processes ("askBTM: Error
# -98 ... scheduling its subordinates' termination" from loginwindow); that is how two updates
# stopped every chat. The check comes within a tenth of a second of the exit: let it finish first.
say "the app has exited; waiting 5 s for macOS to finish with it"
sleep 5
OLD="\${TARGET%.app}.previous.app"
rm -rf "$OLD"
if [ -e "$TARGET" ]; then
  mv "$TARGET" "$OLD" || { say "cannot move the installed bundle aside"; launch "$@"; exit 1; }
fi
if ! mv "$NEW" "$TARGET"; then
  say "moving the new bundle into place failed, restoring the previous one"
  mv "$OLD" "$TARGET"
  launch "$@"
  exit 1
fi
say "installed new bundle at $TARGET"
if launch "$@"; then
  say "the new version is running; removing the previous bundle"
  rm -rf "$OLD"
  say "done"
  exit 0
fi
FAILED="\${NEW%.app}.failed.app"
say "the new version did not start; restoring the previous one (the new bundle is kept at $FAILED)"
rm -rf "$FAILED"
mv "$TARGET" "$FAILED"
mv "$OLD" "$TARGET"
if launch "$@"; then say "previous version restored and running"; exit 1; fi
say "the previous version did not start either; open $TARGET yourself"
notify "ClaudeGUI could not be reopened automatically. Open it from its folder."
exit 1
`
