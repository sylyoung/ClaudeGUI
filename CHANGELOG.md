# Changelog

## 1.0.89 — 2026-12-26

### Effort level of every chat in the sidebar

- Each chat in the sidebar shows its effort level right after the model name ("Opus 5.6 xhigh"), in
  grey, with `max` in bold. A chat with no level of its own shows `default`. It is the level set for
  the chat, the same one its header shows, so chats that are not running show it too, and a change in
  the header appears at once. The row's hover text says what the level means.
- **Settings → Usage & status → Session indicators** has a switch for it, on by default. In a narrow sidebar
  long chat names are cut a little earlier to make room.
- This is in the window only, so it works with the session host that is already running.

## 1.0.88 — 2026-12-25

### Stop sends the messages waiting in the queue

- Stopping a turn (the red **Stop** button, Escape or `⌘.`) copied every prompt of that turn, the
  queued ones included, into the input box. Claude Code keeps its queue when a turn is stopped and
  sends the waiting messages at once, so a queued message was answered and also stood in the box,
  where sending it again would have sent it twice.
- Stop now does what Escape does in the terminal chat (measured with Claude Code 2.1.354):
  - messages waiting in the queue are sent as soon as the turn has stopped, and the box stays as it is;
  - with none waiting and an answer already begun, the box stays as it is (`↑` recalls the prompt);
  - with none waiting and nothing answered yet, the prompt goes back into the box, but only when the
    box is empty. It used to be added below a text you were writing.
- The Stop button's hover text says when it will also send queued messages.
- This is in the window only, so it works with the session host that is already running.

## 1.0.87 — 2026-12-23

### Context bar and setting text with automatic compaction off

- With automatic compaction off, the context bar's details said "Claude Code compacts automatically
  when the window fills up." They now say that automatic compaction is off, that `/compact` frees
  space (idle compaction runs it when it is on), and that near the full window Claude Code refuses
  new prompts with "Prompt is too long". The session host now keeps Claude Code's report of whether
  it compacts the chat automatically. Where no report has come yet, the details claim nothing.
- The **Automatic compaction** setting said a full chat stops with "Context limit reached". That is
  the terminal's wording; in ClaudeGUI chats Claude Code answers "Prompt is too long", near the
  model's full window. Measured offline with Claude Code 2.1.354 and automatic compaction off:
  turns at 450k and 700k tokens went through, a prompt at 995k was refused, and `/compact` then
  worked.
- The context bar part shows once the session host has restarted with this version.

## 1.0.86 — 2026-12-23

### Idle compaction keeps running with automatic compaction off

- Claude Code compacts a chat by itself once its context passes a threshold. With the "auto" window
  of Claude Code 2.1.354 that happens at about 370k tokens of a model's 1M. Turning that off
  (**Automatic compaction → Off**, `autoCompactEnabled: false`) also stopped ClaudeGUI's idle
  compaction, because the session host copied Claude Code's own rule that idle compaction needs
  automatic compaction. So idle compaction could not be the only automatic compaction.
- Idle compaction now keeps running when automatic compaction is off, whether through the setting
  or `DISABLE_AUTO_COMPACT`. It schedules Claude Code's own `/compact`, which keeps working in both
  cases. `DISABLE_COMPACT` still stops it, since that also blocks `/compact`. **Idle compaction →
  Off** stops it as before.
- The **Automatic compaction** setting now says what turning it off does: idle compaction keeps
  running, and a chat that reaches its context limit stops with Claude Code's "Context limit
  reached" until `/compact` is run.
- This runs in the session host, so it takes effect once the session host has restarted with this
  version. ClaudeGUI replaces the session host by itself when no chat is running.

## 1.0.85 — 2026-12-22

### Context shown against the model's window after a compaction

- Claude Code 2.1.354 can put a subscription account on a lower "auto" compaction window (it names
  the source "experiment"). Once a conversation passes 200k tokens, Claude Code measures it against
  that window instead of the model's: 400k tokens for every current Claude model, where the model has
  1M. Its context report then gives 400k as the window and its percentage follows. So a chat of
  about 80k tokens right after a compaction read as 20%, about what it read before compacting, and
  the sidebar looked as if it had not updated.
- The sidebar, the chat's context bar and the Tasks panel now show context as a share of the model's
  own window. Claude Code still reports that window at the end of every turn (the result's
  `modelUsage[model].contextWindow`), and the session host now keeps it. Where Claude Code measures
  against the model's window, its own percentage is shown as before; a window Claude Code reports
  as larger (a provider's) is never shrunk.
- The context bar's tooltip and details now say where Claude Code compacts the chat, and name its
  "auto" window when that is lower, with `/autocompact` as the command that changes it.
- The details popover wraps its text instead of running past its right edge.
- The model's window comes from the session host, so this shows once the session host has restarted
  with this version; until then the bar keeps Claude Code's own figure.

## 1.0.84 — 2026-12-22

### Updates no longer stop the chats

- Two in-app updates stopped the session host, and with it every chat's Claude Code. The system log
  shows why. When the old window quits, macOS checks whether ClaudeGUI may leave processes running,
  and it reads the installed app's signature to decide. The update helper was swapping the app
  bundle at that same moment, so the check failed. macOS then ended the session host and the helper
  itself, which left the previous bundle behind.
- The helper now waits 5 seconds after the old window exits before it touches the installed bundle.
  macOS's check comes within a tenth of a second of the exit.
- After an update, the app checks whether the session host that was running before it survived. If
  it did not, the app says so, instead of reporting that the sessions kept running.
- The fix takes effect from the update after this one: installing 1.0.84 still uses the update
  helper of the version being replaced.

## 1.0.83 — 2026-12-22

### Chats whose Claude Code is too old for their model

- A chat keeps the Claude Code it was started with until that process restarts, so after an update
  a running chat can still be on the older version. If such a chat is set to a model that this
  version does not know, Claude Code runs it as an unknown model, with a smaller context window.
  Claude Code 2.1.301 gave Opus 5.6, Sonnet 5.6 and Fable 5.2 a window of 200k tokens, where 2.1.354
  gives them 1M. A chat with that window is compacted at about 167k tokens and shows about 40% used
  right after each compaction. Idle compaction, which starts at 200k tokens, never runs in it.
- Such a chat now pins an amber notice above the conversation. The notice names the model, the
  chat's Claude Code version, its context window and the version ClaudeGUI has now. Its
  **Restart Claude Code** button stops the chat's Claude Code and starts it again on the new
  version, keeping the conversation.
  - The button waits until the chat is idle.
  - If background tasks are running, it first says how many it will end.
  - Nothing restarts unless the button is pressed.
- Whether a model is too new is read from the models the chat's own Claude Code reports, so the
  notice works with a session host that is already running.
- A new test runs the bundled Claude Code and checks that it knows every Claude model in the
  model pickers.

## 1.0.82 — 2026-12-21

### New Claude models

- Bundles Claude Agent SDK 0.3.354 / Claude Code 2.1.354, which knows Opus 5.6, Sonnet 5.6 and
  Fable 5.2. The settings catalogue now covers 189 settings.
- The model pickers add Opus 5.6 and Sonnet 5.6 and keep every earlier choice: Fable 5.2 and 5.1,
  Opus 5.5 and 5, Sonnet 5.5 and 5, Haiku 5.5 and 4.5.
- A chat saved with a specific model keeps it. In Claude Code 2.1.354 the aliases mean the newest
  models (`opus` is Opus 5.6, `sonnet` is Sonnet 5.6, `fable` is Fable 5.2), so a chat that uses an
  alias or the default model from settings.json runs the newer model when its process next starts.

### Automatic model switches shown clearly

- When Claude Code moves a chat to another model by itself, the chat shows a large amber card at
  that point with both models, the reason and how long it lasts. This covers a refused request sent
  again on another model, a model that is overloaded, retired or not allowed (for that turn), and a
  model that needs usage credits. Previously only refusals appeared, as a plain warning line.
- The chat's latest switch is also pinned above the conversation. It stays in view while scrolling,
  across chat switches and restarts, until it is closed or a model is chosen; after a refusal it
  offers to switch back.
- The switch is recorded by the session host. Updating the window keeps the running host and its
  chats; until ClaudeGUI is fully quit and reopened, refusals are pinned from the loaded part of
  the chat and the other two kinds are not yet shown.

## 1.0.81 — 2026-12-18

### Idle compaction on by default

- Idle compaction is now on unless a chat, user, project or local-project setting turns it Off,
  as in Claude Code. Previously ClaudeGUI treated a missing setting as Off, so it depended on the
  saved value being present.
- Chat settings show an unset value as inherited On. With a session host older than 1.0.81, which
  still treats it as Off, the label says so.
- The default is applied by the session host. Updating the window keeps the running host and its
  chats; the new default applies after ClaudeGUI is fully quit and reopened. A saved On or Off is
  unchanged.

## 1.0.80 — 2026-12-14

### Current model lists

- The default Claude model field suggests the same models as the chat and new-session pickers,
  including Fable 5.2, Opus 5.5, Sonnet 5.5 and Haiku 5.5.
- DeepSeek Flash is displayed as DeepSeek V4.1 Flash; its API ID stays `deepseek-flash`.
- Both pickers explain when a GPT model listed by Codex, such as GPT-6.3 Astra, requires a bridge
  update. Other-provider model lists still come from the provider, and saved model choices are unchanged.

## 1.0.79 — 2026-12-07

### Earlier prompts in long chats

- The ↑ button keeps reading older history when a page contains no new messages, then scrolls to
  the previous prompt. If a read fails or cannot advance, another press can retry.
- Chats still open on their latest messages and read older history only when requested. The session
  host and running chats can stay active during the update.

## 1.0.78 — 2026-12-02

### Slash commands in chats that are not running

- A chat whose Claude Code process had not started yet (it starts when a message is sent) had no
  command list, so its "/" menu offered only six built-in commands and none of the skills, custom
  commands or other Claude Code commands. A skill typed after "/" then matched nothing and the menu
  disappeared.
- The window now asks Claude Code for the chat's list in that case: a Claude Code process starts
  in the chat's folder with the chat's settings, reports its commands and is closed again. It is
  given no prompt, so it sends no request and writes no transcript, and it runs no hooks. In a test,
  the list matched exactly the one the chat reported after it started. The list is fetched as soon
  as typing begins, so it is ready when you reach the "/", and is kept for a minute per folder.
- Closing the menu with Escape kept it closed for the next message when its "/" was at the same
  position, and also after switching chats or recalling an earlier prompt. It now opens again.
- This is a window-only change. Applying it does not require replacing the session host or
  restarting running chats.

## 1.0.77 — 2026-11-29

### Current provider model choices

- Both native Claude selectors now include Fable 5.2, Opus 5.5, Sonnet 5.5 and Haiku 5.5.
  The new-session dialog and the chat selector share one list; previously their separate lists
  still offered older Sonnet and Haiku releases.
- Current concrete Claude IDs remain available when an older running CLI reports only its earlier
  catalog. Its aliases, descriptions and previously supported choices are retained.
- GPT, DeepSeek and Kimi choices continue to come from their provider catalogs. GPT models also
  require the local bridge to advertise them; updating the window alone cannot add bridge support.
  Existing chats keep their chosen models and provider defaults.
- This is a window-only change. Applying it does not require replacing the session host or
  restarting running chats.

## 1.0.76 — 2026-11-26

### Scrolling up from the end of a chat

- While an answer was being written, scrolling up from the end of the chat was hard. The chat kept
  following new output as long as it was within 80 pixels of the end, and every update moved it
  back down. A slow swipe upward was undone before it got past those 80 pixels. In a test with
  updates every 50 ms, swipes of 120 to 200 pixels stayed within 28 pixels of the end.
- Scrolling up by any amount now stops the chat from following, and the chat stays where you put it.
  In the same test, every swipe moved the chat its full distance.
- The chat follows again when you scroll back down to the very end or press the latest-message
  button. Before, it took up following within 80 pixels of the end, so scrolling down a little near
  the end made it jump the rest of the way.
- The ↑ ↓ prompt buttons and the latest-message button work as before.
- This is a window-only change. Applying the update does not require replacing the session host
  or restarting running chats.

## 1.0.75 — 2026-11-16

### Consistent model names

- Claude model names keep the full version number. Sonnet 5.5 was displayed as "Sonnet 5" because
  the name lookup matched the shorter version first; Haiku 5.5 fell through to "Claude Haiku-5-5".
  Version numbers are now read directly from the model ID, including dated releases.
- The New session dialog uses the same provider names as the chat selector, with the exact model ID
  beside the name. GPT, DeepSeek and Kimi no longer appear in different styles between those controls.
- Model IDs, selected models and provider routing are unchanged.
- This is a window-only change. Applying the update does not require replacing the session host
  or restarting running chats.

## 1.0.74 — 2026-11-15

### Paths written from a folder above the chat open

- A chat often names files in a neighbouring project by a path that starts above its own folder. A
  chat in `申请/项目甲` writes `项目乙/提交文件/简历.pdf` or `申请/项目乙/提交文件/简历.pdf`. ClaudeGUI
  joined such a path only to the chat's own folder, so a click reported "Not found" with the chat's
  folder in front of it, for example `…/申请/项目甲/申请/项目乙/…`.
- When a relative path does not exist in the chat's folder, the folders above it are now tried, nearest
  first, up to the home folder. A path that exists in the chat's folder is still opened first. A path
  found nowhere is still reported as written.
- A folder written with its closing slash, such as `申请/项目乙/提交文件/`, is now clickable too.
- A click on a folder outside the chat's folder opens it in Finder. Before, nothing happened, because
  the file panel shows only the chat's own folder.
- This is a window-only change. Applying the update does not require replacing the session host
  or restarting running chats.

## 1.0.73 — 2026-11-09

### Provider launchers that go direct stay direct

- A provider launcher can send every host direct (`NO_PROXY=*`, as the default DeepSeek and Kimi
  launchers do). Such a chat now keeps the launcher's own proxy variables. Before this, the proxy
  lines in Settings → Claude → Environment → "Extra environment variables" replaced them, so these
  chats reached their provider through that proxy. Restarting the chat did not change that.
- Launchers that use a proxy (the GPT bridge) and plain Claude chats still take the extra variables,
  as before.
- This is a session host change. It applies once the app has been quit fully and opened again, and
  each chat on such a provider uses it from its next start.

## 1.0.72 — 2026-11-09

### Start the pinned chats

- The button at the right of the statistics bar now starts the pinned chats that are not running,
  one after the other, and reads "Start pinned" with their number. It shows only while a pinned chat
  is not running. Chats that are not pinned are left as they are.
- The sidebar's view options have the same action as "Start pinned processes", above "Start all
  processes". Starting every chat stays there and in the Session menu.
- This is a window-only change. Applying the update does not require replacing the session host
  or restarting running chats.

## 1.0.71 — 2026-11-08

### Chats open on their last reply after repeated compactions

- A chat compacted more than once by the same Claude Code process could open without its last
  reply: just before the compaction it showed messages from days earlier, and the newest part of the
  conversation only came back after scrolling far up. When Claude Code compacts a chat again, it can
  write the chat's earlier parts into the transcript once more, just before the new compaction, and
  ClaudeGUI read those copies as the latest messages. Idle compaction made such compactions frequent.
- The copies are now recognised by the compaction itself, which names the message it follows, and
  left out wherever a chat's history is read: opening a chat, scrolling up, message times and recaps,
  letting go of older messages, and finding text in a chat, where each match is now listed once.
- Transcripts are not changed, and no message was lost.
- Opening and scrolling are read by the session host. Updating only the window keeps the existing
  host, which still shows the copies. Finish ongoing work before fully quitting and reopening to
  load it.

## 1.0.70 — 2026-11-03

### Idle compaction while background tasks run

- A chat whose background command, monitor or subagent is still running is now idle-compacted
  like any other idle chat. Claude Code's own idle compaction waits only for a turn in progress;
  ClaudeGUI also waited for every background task, so a chat waiting on a long job was never
  compacted. The task keeps running and reports to the compacted conversation when it finishes.
- If Claude answers such a task in the same turn as the automatic compaction, that answer appears
  in the sidebar and marks the chat unread, as any answer does.
- The change is in the session host. Updating only the window keeps the existing host, which still
  waits for background tasks. Finish ongoing work before fully quitting and reopening to load it.

## 1.0.69 — 2026-11-01

### Links to files with Chinese, Japanese or Korean names

- A Markdown link in a reply that names such a file, as in `[大纲](中文目录/测试文件.md)`, now
  opens it. The Markdown renderer percent-encodes link addresses, so the app looked for a file
  named `%E4%B8%AD…` and reported it as not found. Names with spaces in a link were affected the
  same way. Paths written as plain text and pictures were not affected.
- This is a window-only change. Applying the update does not require replacing the session host
  or restarting running chats.

## 1.0.68 — 2026-10-25

### Idle compaction for fast GPT chats

- A GPT or other-provider chat running its model's fast variant is now idle-compacted like any
  other chat of that provider, at fast speed. The compaction request uses that plan's fast-mode
  usage; the chat's model is not switched for it. Chat settings says so while the timer runs.
- Claude fast mode still prevents idle compaction, because it draws paid usage credits.
- The change is in the session host. Updating only the window keeps the existing host, which still
  skips fast chats. Finish ongoing work before fully quitting and reopening to load it.

## 1.0.67 — 2026-10-20

### Idle compaction for other providers

- With Idle compaction enabled, GPT and other providers now use a 54-minute timer from the
  latest finished turn or interaction in the chat, without requiring a Claude one-hour cache
  report. The timer can run when overdue, including after sleep; compaction may use uncached
  model tokens. Claude chats retain the existing cache-preserving schedule.
- Both schedules use Claude Code's native `/compact`, the same minimum-context-token setting
  (200,000 by default), and the existing busy, queue, permission, background-task, request-setting,
  usage-limit and fast-mode safeguards. Stopped chats are never started. A new model response is
  required after starting a process or changing request settings; compaction does not rearm itself.
- Completion messages no longer claim cache preservation for other providers. The settings dialog
  identifies session host 1.0.67 as required for their timer; updating only the window preserves
  the old host and its chats. Finish ongoing work before fully quitting and reopening to activate
  the new host.

## 1.0.66 — 2026-10-19

### Mouse pointer visibility

- The macOS window disables Electron's native cursor auto-hiding while typing, avoiding that
  pointer-hiding path rather than drawing a replacement pointer or overriding cursor shapes.
  Text, button and resize cursors retain their normal behavior.
- This is a window-only change. Applying the update does not require replacing the session host
  or restarting running chats.

## 1.0.65 — 2026-10-17

### Idle compaction

- Chat settings and `/config idle` now expose Idle compaction and its minimum-context-token
  setting, with independent chat, user, project and local-project scopes. It is off in ClaudeGUI
  until explicitly enabled in one of those scopes.
- ClaudeGUI schedules Claude Code's own `/compact` command at about 54 minutes, before a warm
  one-hour prompt cache expires, with a default 200,000-token minimum. The app supplies the idle
  scheduling that ordinary SDK sessions lack; it does not claim to activate the terminal-only
  timer or replace Claude Code's summarization implementation.
- Eligibility is shown in the dialog. Busy chats, queued prompts, permissions, background tasks,
  recent human activity, request-setting changes, usage warnings/limits and fast mode prevent an
  automatic request. Five-minute/expired caches and missed wakeups are skipped. Compaction uses
  model tokens; saving settings does not itself send a prompt or start a stopped process.
- Automatic compaction does not mark a chat read, raise an answer notification, replace its recap,
  or move it in recent-chat order. Incoming prompts and settings edits invalidate an in-flight
  eligibility check; a failed compaction is not retried on the same cache window.
- Bundles Claude Agent SDK 0.3.301 / Claude Code 2.1.301 and regenerates the complete 174-setting
  catalogue. The new idle setting requires session host 1.0.65 or later; older hosts stay running
  and the dialog explains when a full quit/reopen is needed after ongoing work finishes.

## 1.0.64 — 2026-10-15

### Full chat configuration

- A visible Chat settings button and `/config` open the same searchable configuration dialog.
  `/config` is handled locally, even during a running turn; it is never sent as a model prompt.
- Controls cover every setting declared by the bundled Claude Code SDK, with descriptions,
  categories, nested fields, and a complete JSON editor for complex values. App settings remain
  available from the same dialog. Terminal-only settings are identified rather than presented as
  changes to ClaudeGUI's appearance.
- Choose this chat, user, project, or local-project scope. Chat overrides are saved separately
  from shared settings; Reset removes a saved override, with a warning when a startup value must wait
  for the chat's next process start to fully inherit. Shared changes require
  confirmation, preserve unchanged secret values, and refuse to overwrite files changed elsewhere.
- Automatic compaction, its context limit, and background summary preparation can be configured
  independently for each chat. Native settings changes wait for a running turn when necessary;
  saving never restarts a process or stops background work. Startup-only changes are labelled.
- Chat-only overrides need a session host from this version. An older host remains running and the
  dialog explains the limitation; finish ongoing work before fully quitting and reopening the app.

## 1.0.63 — 2026-10-13

### Dismiss the signed-out notice

- The Claude Code signed-out notice now has the same close button as the other login notices.
  Dismissing it hides it for the current window, including when switching chats or checking login
  status again. A later signed-out episode can show a new notice.
- Dismissing the notice does not change authentication or stop any chats.

## 1.0.62 — 2026-10-12

### A fast mode switch

- A "fast" chip next to model, permissions and effort turns fast mode on or off for the chat with
  one click; it is amber while on. Fast mode runs the same model with faster output and costs more.
  Every new chat starts with it off.
- On a Claude model it is Claude Code's own fast mode (its /fast), which Claude Code offers for Opus
  4.8 and the Opus 5 models. On a Claude subscription it is paid from usage credits rather than the
  plan's included usage. When Claude Code does not use it (for example because usage credits are not
  turned on), the chip gets a dashed border and its tooltip says why.
- GPT models use the same switch instead of separate "(fast)" models: the model list shows each GPT
  model once, and with the switch on the bridge's fast version of it runs in its place. A chat that
  was on a "(fast)" model becomes that model with the switch on.
- On a model without fast mode (Sonnet, Haiku, DeepSeek, Kimi...) the chip is dimmed and the chat
  runs at standard speed; the switch is kept and applies again on a model that has fast mode.
- Needs the session host of this version: quit ClaudeGUI (⌘Q) and open it again.

## 1.0.61 — 2026-10-06

### The prompt buttons, made easy to use

- After the first press of ↑, the "latest" button appeared beside ↑ and ↓ and pushed them aside, so
  the next press at the same spot jumped to the end of the chat. The three buttons now sit in one
  column (↑, ↓, latest) and never move: each is always there and is only greyed out when it has
  nowhere to go.
- The chat no longer jumps to the prompt: it scrolls there in one smooth movement that starts fast
  and slows into place, however long the answer in between (at most about 0.6 s). "latest" scrolls
  to the end the same way.
- Quick presses add up: three presses go three prompts on, in one movement. A turn of the scroll
  wheel or a swipe stops a movement where it is.
- Pressing the buttons leaves the keyboard in the input box.

### Rewinding to the first prompt after a compaction

- A rewind to the first prompt after a /compact (or an automatic compaction) could fail with "No
  message found with message.uuid", and Claude kept remembering the removed messages. When Claude Code
  had to be restarted for the rewind, the app restarted it at an answer from before the compaction,
  which Claude Code no longer has once a chat is compacted. The point is now taken from the
  conversation Claude Code resumes the chat with, by the rule Claude Code's own rewind uses.

## 1.0.60 — 2026-10-06

### Going from one of your prompts to the next

- Two buttons in the chat's bottom-right corner, ↑ and ↓, next to "latest": each press puts your
  previous or next prompt at the top of the chat and outlines it for a moment. Going further back
  than the part of the chat on screen reads the earlier messages in, as scrolling to the top does,
  so a whole chat can be walked prompt by prompt. A button is greyed out when there is no prompt
  further that way.

### Scrolling up no longer jumps

- Scrolling close to the top of a chat (but not right to it) read the earlier messages in and then
  threw the chat forward by their height, because the window kept the view in place and the app
  moved it once more. The app now moves it only by what is left to make up.
- The "latest" button was placed inside the scrolling list, so in a chat longer than the window it
  scrolled away with the messages. It now stays in the corner, next to the new buttons.

## 1.0.59 — 2026-10-06

### Rewinding no longer stops background tasks

- A rewind used to restart Claude Code at the chosen prompt, and the restart ended every background
  task of the chat: shell commands, monitors, subagents. A running Claude Code is now taken back in
  place, with the same request Claude Code's own rewind uses, so its background tasks keep running.
  The conversation is cut the same way, and a chat resumed later sees the rewound conversation.
- Prompts still waiting in the queue are taken back before the rewind, as the restart dropped them.
- A rewind still restarts Claude Code when it is not running, when the prompt is older than the
  last compaction, or when Claude Code declines to rewind in place. The rewind window says whether
  Claude Code is taken back in place, and how many background tasks a restart for an older prompt
  would end; the message after a rewind says whether Claude Code was restarted.

### Approval requests are logged

- Each approval request is written to the session host's log with the tool, the chat's permission
  mode and the reason Claude Code gives. In bypass mode Claude Code still asks for a few things
  (rules that say "ask", tools that always ask, some safety checks); the log line tells which one it
  was.

## 1.0.58 — 2026-10-06

### The repository's history starts here

- Earlier versions are no longer published; this version is the repository's first commit. Version
  numbers go on from the earlier ones, so an installed copy finds this update as usual.
- The app works as 1.0.57 did, apart from its bundle id, now `io.github.sylyoung.claudegui`. macOS
  takes the updated app for a new one, so it may ask once more for permissions granted before
  (notifications, and any folder, accessibility or screen access).
- Code comments and the README no longer refer to one particular proxy setup.
