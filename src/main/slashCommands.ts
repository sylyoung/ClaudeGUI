import { query, type Options, type SDKUserMessage, type SettingSource } from '@anthropic-ai/claude-agent-sdk'
import type { AppSettings, SessionRecord, SlashCommandView } from '@shared/types'
import { splitList } from '@shared/util'

interface CommandsHost {
  list(): Promise<{ records: SessionRecord[] }>
  commands(id: string): Promise<SlashCommandView[]>
}

export interface SlashCommandDeps {
  host: CommandsHost
  getSettings(): AppSettings
  getEnv(): Promise<Record<string, string>>
  getExecutable(): string
  appVersion: string
  log(...args: unknown[]): void
}

/** A folder's list is asked again after this long, so skills added on disk show up. */
const KEEP_MS = 60_000
const LIST_TIMEOUT_MS = 20_000

/**
 * The slash commands of a chat, for the input box's menu. A running chat has the list its own
 * Claude Code process reported. A chat whose process is not running yet (it starts when a message
 * is sent) has none, so the list is asked from Claude Code itself: a process started in the chat's
 * folder with the chat's settings that is never given a prompt, which reports what the chat will
 * offer once it starts — built-in commands, skills, and the user's and project's own commands. It
 * sends no request, keeps no transcript and runs no hooks, and it is closed as soon as it has
 * answered.
 */
export class SlashCommandLister {
  private folders = new Map<string, { at: number; list: Promise<SlashCommandView[]> }>()

  constructor(private deps: SlashCommandDeps) {}

  async forChat(id: string): Promise<SlashCommandView[]> {
    const own = await this.deps.host.commands(id)
    if (own.length) return own
    const record = (await this.deps.host.list()).records.find((r) => r.id === id)
    const exe = this.deps.getExecutable()
    if (!record || !exe) return own
    const settings = this.deps.getSettings()
    const sources: SettingSource[] = ['user', ...(settings.useProjectSettings ? ['project' as const] : []), ...(settings.useLocalSettings ? ['local' as const] : [])]
    // The chat's own settings, as its process gets them (SessionRuntime.start).
    const native = !record.provider || record.provider === 'anthropic'
    const chatSettings: Record<string, unknown> = { ...record.claudeSettings }
    if (native && record.claudeSettings === undefined) chatSettings.fastMode = record.fastMode === true
    if (!native) delete chatSettings.fastMode
    const allowed = splitList(settings.allowedTools || '')
    const disallowed = splitList(settings.disallowedTools || '')
    const key = JSON.stringify([record.cwd, sources, chatSettings, allowed, disallowed, exe, settings.extraEnv])
    const known = this.folders.get(key)
    if (known && Date.now() - known.at < KEEP_MS) return known.list
    const list = this.ask(record.cwd, {
      cwd: record.cwd,
      settingSources: sources,
      settings: { ...chatSettings, disableAllHooks: true } as Options['settings'],
      allowedTools: allowed.length ? allowed : undefined,
      disallowedTools: disallowed.length ? disallowed : undefined,
      persistSession: false,
      // MCP servers would only be started to be stopped again a moment later.
      strictMcpConfig: true,
      mcpServers: {},
      pathToClaudeCodeExecutable: exe,
      env: { ...(await this.deps.getEnv()), CLAUDE_AGENT_SDK_CLIENT_APP: `ClaudeGUI/${this.deps.appVersion}` }
    })
    this.folders.set(key, { at: Date.now(), list })
    // A failed answer is not kept: the next menu asks again.
    void list.then((l) => { if (!l.length && this.folders.get(key)?.list === list) this.folders.delete(key) })
    return list
  }

  private async ask(cwd: string, options: Options): Promise<SlashCommandView[]> {
    let end: () => void = () => undefined
    const ended = new Promise<IteratorResult<SDKUserMessage>>((resolve) => (end = () => resolve({ done: true, value: undefined })))
    const prompt: AsyncIterable<SDKUserMessage> = { [Symbol.asyncIterator]: () => ({ next: () => ended }) }
    const abort = new AbortController()
    const timer = setTimeout(() => abort.abort(), LIST_TIMEOUT_MS)
    const q = query({ prompt, options: { ...options, abortController: abort, stderr: () => undefined } })
    const drained = (async () => { try { for await (const _ of q) { /* nothing is sent, so nothing to read */ } } catch { /* closed */ } })()
    try {
      const commands = await q.supportedCommands()
      return commands.map((c) => ({ name: c.name, description: c.description, argumentHint: c.argumentHint, aliases: c.aliases }))
    } catch {
      // Claude Code's own error can carry settings, so only the outcome is logged.
      this.deps.log(abort.signal.aborted ? `[commands] Claude Code took longer than ${LIST_TIMEOUT_MS / 1000} s to list the commands of ${cwd}` : `[commands] Claude Code could not list the commands of ${cwd}`)
      return []
    } finally {
      clearTimeout(timer)
      end()
      q.close()
      await drained
    }
  }
}
