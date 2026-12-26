# ClaudeGUI

A local macOS desktop app that manages many long-running **Claude Code** sessions in one window.
It replaces a screen full of terminal windows with a session sidebar (your own coloured groups, or a
pinned / recent list, ordered by your last prompt), a one-line statistics bar (how many sessions
are working, waiting for you, idle…), a rendered chat (markdown, tables, diffs, tool cards),
permission prompts in the GUI, clickable file and URL links, a file explorer + viewer rooted at each
session's working directory, a Git panel, and always-visible plan-usage and context-window meters.

Everything runs locally: each session is a real `claude` CLI process driven through the official
Claude Agent SDK, using your existing `~/.claude` settings, skills, hooks, CLAUDE.md files, MCP
servers and login. Nothing goes through a remote bridge. The Claude processes live in a small
background **session host** process, so the window can restart — for example to apply an update —
without stopping sessions, background shells, monitors or subagents.

Current version: **1.0.67** (see `CHANGELOG.md`). The app updates itself from the git tags of this
repository (ClaudeGUI → Check for Updates…).

## Features

- **Session sidebar** with two views (⌘⇧V): **Groups** — your own categories (Papers, Utilities,
  Tasks…), each with a colour (automatic, changeable) shown as a rail along the group — and
  **Recent** — a Pinned section followed by every other session. Sessions are ordered by the time of
  **your last prompt**; Claude answering never moves them (a manual drag & drop order is optional).
  Each row shows the chat name, the model beside it (Fable 5.2, Opus 5.6…) with the chat's **effort
  level**, the folder only while that chat's folder panel is shown, the state or last message, unread count, **background-shell /
  monitor count** (blue), **subagent count** (purple) and **context-window percentage**.
  Drag & drop (with a ghost that says what will happen) moves sessions between groups, pins them,
  reorders groups. ⌘-click / ⇧-click select several sessions for bulk start / stop / pin / archive /
  move. `⌘1…⌘9` jumps to a session, `⌘⇧[` / `⌘⇧]` cycles, `⌘K` searches, `⌘⇧A` selects all.
- **Statistics bar** above the chat: how many sessions are working, need input, idle with tasks
  running, idle, not running, in error; running shells / subagents; unread turns; a **Start all**
  button. Click a number to jump to the next session in that state. `⌘⇧S` toggles it.
- **Session states**, consistently coloured everywhere: working (blue, pulsing), needs input (amber,
  pulsing), idle with background tasks still running (teal), idle (green), not running (grey
  outline), error (red).
- **Long-running sessions**: one CLI process per session stays alive between turns inside the
  session host, so background shells, monitors and subagents keep running — even across an app
  restart or update. Turns finishing or prompts needing your input in a background session produce a
  macOS notification and a Dock badge. Sessions can be resumed automatically at launch.
- **One-click updates** (Settings → About or the ClaudeGUI menu): the app fetches the tags of this
  repository, builds the newest version in the background while you keep working, then restarts into
  it. Settings, sessions, window layout, open files and running sessions are all kept.
- **Plan usage limits in the top-right corner**: 5-hour session, weekly (all models), weekly
  per-model (e.g. Fable) and extra-usage credits, each with a bar, percentage and the time of the
  last check. Click for reset times and a manual "Check now". The data comes from the same claude.ai
  usage endpoint the CLI's `/usage` uses, refreshed on a timer, after every finished turn, and from
  the rate-limit headers of every API response.
- **The same corner can show the ChatGPT subscription instead**: click the meter and switch between
  **Claude** and **ChatGPT** (Settings → Usage has the same control, saved as the default). ChatGPT's
  numbers come from the usage endpoint the Codex CLI reads, called with the login Codex stores in
  `~/.codex/auth.json` and routed over the same network path as Claude; both subscriptions are read
  on every check, so the switch itself costs nothing.
- **Chat header with visible actions**: open the folder in Terminal, reveal in Finder, open in the
  editor, open the GitHub remote, show / hide the folder panel (remembered per chat), pin, start /
  stop the process. Model, permission mode and effort sit on one line (short label when closed, full
  text in the open list). A status row shows the group, folder, branch, remote, folder size, the time
  of your last prompt, the last activity and the **context bar** (tokens / window / percentage, amber
  above 60 %, red above 85 %; click for the `/context` breakdown, a recount and one-click `/compact`).
- **Chat settings**: the visible button or `/config [search]` opens searchable controls for every
  setting declared by the bundled Claude Code SDK, including automatic compaction, its context
  limit, and background summary preparation. Choose chat-only overrides, user, project, or local
  project settings; use nested fields or the complete JSON editor for complex values. Shared edits
  require confirmation and refuse to overwrite concurrent changes. Saving sends no prompt and
  never restarts a process; startup-only changes and resets are labelled. Chat overrides need a
  session host from 1.0.64 or later. Detected secrets are hidden in the editor but remain in local
  JSON storage, so prefer credential helpers rather than storing secret values directly.
- **Idle compaction**: on by default, as in Claude Code; setting **Idle compaction → Off** in
  `/config idle` or Chat settings, in any scope, stops it. It keeps running when **Automatic compaction** is
  off (session hosts from 1.0.86), so idle compaction can be the only automatic compaction;
  `DISABLE_COMPACT`, which also blocks `/compact`, stops both. ClaudeGUI schedules Claude Code's native
  `/compact`, with a default 200,000-token minimum. Claude chats run at about 54 minutes only with a
  reported warm one-hour prompt cache; cold/five-minute caches and missed cache windows are skipped.
  GPT and other providers instead use 54 minutes from the latest finished turn or interaction in
  that chat, without a Claude cache report. Their overdue timers can run after sleep and may use
  uncached model tokens. Both schedules start only after a model response in the current process and
  never start stopped chats. The same field includes a minimum-token editor; values below 100,000
  are raised to 100,000. The app owns scheduling because Claude Code's terminal idle timer does not
  run in ordinary SDK sessions; native `/compact` owns summarization. It uses model tokens. Busy
  chats, queued prompts, permissions, request-setting changes, usage warnings/limits and fast mode
  prevent an automatic request. Eligibility is shown in the dialog. Requires session host 1.0.65 or
  later for Claude and 1.0.67 or later for other providers; hosts before 1.0.81 treat an unset value
  as Off; finish ongoing work before fully quitting and reopening to replace an older host. Updating
  the window alone keeps that host and its chats.
- **Rendered chat**: GitHub-flavoured markdown with tables and syntax-highlighted code, collapsible
  tool cards (Bash command + output, Edit diffs, Write previews, Read results, Grep/Glob, Agent
  subagents with nested transcripts, TodoWrite checklists), thinking blocks, per-turn duration.
- **Permissions in the GUI**: Allow / Always allow / Deny (with a message) cards, AskUserQuestion
  forms, plan approval. `⌘⏎` allows the first pending request.
- **Clickable links**: URLs open in the browser; file paths (absolute, `~`, relative, `file:line`)
  open with their **default macOS app** — every kind of file, `.md` and `.txt` included (Settings →
  Files can send text and images to the built-in viewer instead). `⌘`-click opens a file in your
  editor (auto-detected: Sublime `subl`, Cursor, VS Code, Zed). Right-click for viewer / default app /
  "Open with…" / editor / Finder / copy path.
- **File explorer** for the session's working directory (auto-refreshing, with git status badges and
  colours), a tabbed **file viewer** with line numbers, syntax highlighting, image preview, markdown
  preview and "open with" buttons, plus a **Tasks** tab listing background tasks (with stop buttons),
  active tools and the context breakdown.
- **Git panel** (`⌘⇧G`): branch switcher, remote with ahead/behind counters, Fetch / Pull / Push,
  commit box (amend, sign-off, template, `⌘⏎`), staged / changed / untracked / ignored / conflict
  sections with per-file stage, unstage, untrack, discard, add-to-.gitignore and delete, an inline
  diff of the selected file, recent commits (revert, undo last commit, details, open on GitHub),
  stash, "Initialize repository" and "Publish to GitHub…" (through the `gh` CLI).
- **Composer**: Enter to send (configurable), Shift+Enter for newline, `/` slash-command menu
  (your skills and built-ins, best matches first), image paste/drop, per-session drafts, message
  queueing while a turn is running, a clear (×) button, and a Stop button (`⌘.`) that works like
  Escape in the terminal: queued messages are sent at once, and a prompt that nothing has answered
  yet goes back into the empty box.
- **Model / permission mode / effort** switchable per session at any time; the option lists show the
  full names (model id, "acceptEdits — accept file edits automatically", "xhigh — extra high"…).
- **Automatic model switches you cannot miss**: when Claude Code moves a chat to another model by
  itself (a refused request sent again on another model, an overloaded or unavailable model, a model
  that needs usage credits), the chat shows an amber card where it happened and pins the latest
  switch above the conversation until you close it or choose a model.
- **Old Claude Code noticed**: if a chat still runs an older Claude Code that does not know the model
  it is set to (and so gives it a smaller context window), the chat says so and offers to restart
  its Claude Code on the version ClaudeGUI has now.
- **Context against the model's window**: the sidebar and the context bar show a chat's context as a
  share of the model's own window, also when Claude Code compacts earlier on its lower "auto"
  window; the bar's details say where Claude Code will compact and how `/autocompact` changes it.
- **Models of other providers in the same picker** — GPT through the Codex bridge of your ChatGPT
  subscription, DeepSeek, Kimi: Settings → Claude lists a launcher command per provider (the
  `cc-gpt`, `cc-ds`, `cc-kimi` functions of your shell). The app runs the launcher the way the
  terminal would, with a stand-in `claude`, to read the environment it sets, asks the provider for
  its current model list, and starts Claude Code with that environment and the model you pick.
  Switching a chat to another provider restarts Claude Code and continues the conversation there.
  A launcher runs its own checks before it hands over its environment (bridge started, route alive,
  login valid); when one of them fails the app keeps using the environment that launcher produced in
  its last successful run, as long as the provider still answers with it, so a bridge that is already
  running keeps serving chats. The reason a launcher refused stays visible in the picker and in
  Settings. Only models the account really offers are listed: the GPT list is the subscription's own
  list, and ids the bridge still carries that Codex refuses for a ChatGPT account are shown greyed.
- **Renamed or deleted folders**: a session whose working directory disappeared shows a clear banner;
  "Change working directory…" points it at the new location and moves the transcript along, so the
  history is kept.
- **Hover explanations** on nearly every control (can be switched off in Settings → Appearance).
- **macOS permissions** (Settings → Permissions): the state of every privacy grant relevant to
  Claude's tools, "Request" buttons for the prompts the app can trigger itself, and shortcuts to the
  right System Settings pane for the ones that must be switched on by hand.
- **Themes**: match macOS, light or dark; accent colour follows the macOS accent or any of the system
  colours; optional translucent sidebar; fonts, density and chat width are configurable.
- **Import existing CLI sessions** from `~/.claude/projects` (transcript is shown immediately;
  the session resumes on your next message with `--resume` semantics). Sessions created here can
  also be resumed from the terminal: use *Copy resume command* in the session menu.
- **Settings** (`⌘,`) organised in tabs: General, Appearance, Claude, Files, Git, Usage & status,
  Permissions, Advanced, About (updates and session host).

## Requirements

- macOS (Apple Silicon build configured), Node.js ≥ 22, npm, `git` (Xcode command line tools or
  Homebrew). The in-app updater runs `git`, `npm ci` and the build with your login-shell PATH.
- A working Claude Code login (`claude` CLI already authenticated). The app bundles the Agent SDK's
  own `claude` binary; Settings → About shows its version. You can select another binary in Settings.
- Optional: the GitHub CLI (`gh`, logged in) for "Publish to GitHub…".
- Optional: an **Apple Development** code-signing certificate in your keychain (created by Xcode).
  When present, builds are signed with it, which keeps macOS privacy grants (Full Disk Access,
  Accessibility…) across updates. Without it the app is built unsigned and runs fine locally, but
  macOS may forget grants when the binary changes.

## Run in development

```bash
npm install
npm run dev
```

`scripts/devctl.sh start` launches the same dev build with the debug endpoint enabled and an
isolated data directory (`sandbox/userdata`), so it never interferes with an installed copy.
`scripts/devctl.sh stop-gui` stops only the window (the dev session host keeps its sessions),
`scripts/devctl.sh stop` stops both.

If `npm install` cannot download the Electron binary through your proxy, run once, with your
proxy's address in place of `<proxy>`:

```bash
cd node_modules/electron && ELECTRON_GET_USE_PROXY=1 GLOBAL_AGENT_HTTPS_PROXY=http://<proxy> node install.js
```

## Build the app bundle

```bash
npm run build:mac      # -> dist/mac-arm64/ClaudeGUI.app
open dist/mac-arm64/ClaudeGUI.app
```

Quit any running ClaudeGUI before rebuilding into the same folder. Drag the `.app` to
`/Applications` if you like. electron-builder signs the bundle with an "Apple Development"
identity when it finds one in the keychain and otherwise skips signing.

Only the latest version is kept in `dist/`; every release is a git tag (`v1.0.0`, `v1.0.1`, …),
so an older version can be rebuilt with `git checkout v1.0.0 && npm run build:mac`.

## Updating

ClaudeGUI → **Check for Updates…** (or Settings → About) compares the running version with the
newest tag of the repository configured in Settings → About (this repository by default). Updating
checks that tag out into `~/Library/Caches/ClaudeGUI/update/src`, runs `npm ci` when the lock file
changed, builds the bundle into a staging folder while the app stays usable, then a small helper
script swaps the bundle at the app's location, reopens it and checks that the new version came up
(the previous version is restored otherwise). Running sessions continue because they live in the
session host process. A pill in the top-right corner shows the progress; the update log
is available from Settings → About.

## Session host

`ClaudeGUI Session Host` is a detached process (the app's own binary run as plain Node) that owns
every Claude process. The window connects to it over a Unix socket in the data folder. Closing or
restarting the window leaves it running; **Quit** (`⌘Q`) stops it together with all sessions. A host
started by an older version is replaced automatically once none of its sessions is running.
Settings → About shows its state; its log is `~/Library/Logs/ClaudeGUI/session-host.log`.

## Environment and proxies

When you launch the app from Finder/Dock it does not inherit your terminal environment. ClaudeGUI
therefore starts your login shell once, invokes `claude` there with a stand-in executable that
prints its environment, and gives that environment (PATH, `HTTPS_PROXY`, `EDITOR`, …) to every
Claude process, to `git`/`gh`, to the updater and to the usage check. Shell functions or aliases
wrapping `claude` are honoured automatically. Settings → Claude → "Extra environment variables"
adds or overrides variables if needed; Settings shows what was captured.

## Where things live

| Item | Location |
|---|---|
| Session index (with groups and order), app settings, window state, permission probe results | `~/Library/Application Support/ClaudeGUI/` |
| Session host socket and descriptor | `~/Library/Application Support/ClaudeGUI/session-host.{sock,json}` |
| Conversation transcripts (source of truth) | `~/.claude/projects/<project>/<session-id>.jsonl` (written by Claude Code) |
| App log · session host log | `~/Library/Logs/ClaudeGUI/claudegui.log` · `session-host.log` |
| Update checkout, dependencies, staging build and log | `~/Library/Caches/ClaudeGUI/update/` |
| Plan-usage login token (read only) | macOS Keychain item `Claude Code-credentials` or `~/.claude/.credentials.json` |
| ChatGPT plan-usage token (read only) | `~/.codex/auth.json`, written by the Codex CLI; `CODEX_HOME` moves it |

Deleting a session in the app only removes it from the index unless you confirm deleting the
transcript as well. `CLAUDEGUI_USER_DATA=<dir>` moves the settings/session index elsewhere and
`CLAUDEGUI_UPDATE_DIR=<dir>` the update folder (used by the dev and test scripts).

## Keyboard shortcuts

| Keys | Action |
|---|---|
| `⌘N` | New session |
| `⌘⇧I` | Import a CLI session |
| `⌘1` … `⌘9` | Switch to the n-th session (sidebar order) |
| `⌘⇧[` / `⌘⇧]` | Previous / next session |
| `⌘K` | Search sessions |
| `⌘F` / `⌘G` | Find in the chat (prompts and replies) / next match; ⇧⏎ in the box goes to the previous one |
| `⌘L` | Focus the composer |
| `⌘B` / `⌘⇧E` / `⌘⇧G` / `⌘⇧S` | Toggle sidebar / files panel / Git panel / status board |
| `⌘.` | Interrupt the current turn (the prompt returns to the input box) |
| `⌘⏎` | Allow the pending permission request (in the chat) · commit (in the Git commit box) |
| `⌘,` | Settings |

## Development notes

- `scripts/devctl.sh` drives a dev instance through a debug HTTP endpoint
  (`CLAUDEGUI_DEBUG=1`, or Settings → Advanced): screenshots, state dumps, host and updater state,
  sending messages, evaluating JS in the renderer.
- `npm run test:configuration` checks the settings catalogue, scoped persistence, conflicts, secret
  preservation and native startup/live controls in an isolated home and Git repository. It sends no
  inference prompts and does not use real credentials or chats.
- `npm run test:idle-compaction` also checks idle timing, cache eligibility, presence and message
  races, host compatibility, and native compaction against a local synthetic API fixture. No
  provider inference is sent, no fast-mode prompts run, and no real credentials or chats are used.
- Architecture: `docs/ARCHITECTURE.md`; release notes: `CHANGELOG.md`.
