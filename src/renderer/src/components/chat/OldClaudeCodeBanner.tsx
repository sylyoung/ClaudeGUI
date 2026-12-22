import { AlertTriangle, RotateCw, X } from 'lucide-react'
import { useState } from 'react'
import type { SessionLiveState } from '@shared/types'
import { ModelIcon } from '@/components/common/ModelIcon'
import { compareVersions } from '@/lib/claudeCodeModels'
import { formatTokens, modelLabel } from '@/lib/format'
import { taskCounts } from '@/lib/tasks'

/**
 * Pinned above a chat whose running Claude Code is too old for the model the chat is set to. This
 * happens when a newer model is picked in a chat whose Claude Code was started before ClaudeGUI
 * brought a newer Claude Code. That Claude Code runs the model as one it does not know, with a
 * smaller context window. Restarting the chat's Claude Code moves the chat to the version ClaudeGUI
 * has now. Nothing restarts unless the user presses the button.
 */
export function OldClaudeCodeBanner({ live, model, appClaudeVersion, restarting, onRestart, onClose }: { live: SessionLiveState; model: string; appClaudeVersion?: string; restarting: boolean; onRestart: () => void; onClose: () => void }) {
  const [confirming, setConfirming] = useState(false)
  const name = modelLabel(model)
  const running = live.claudeVersion
  const helps = Boolean(appClaudeVersion && (!running || compareVersions(appClaudeVersion, running) > 0))
  const busy = live.status === 'running' || live.status === 'requires_action' || live.status === 'starting'
  const counts = taskCounts(live)
  const tasks = counts.background + counts.subagents
  const window = live.contextUsage?.maxTokens
  const why = [
    `This chat runs Claude Code ${running || 'of an older version'}, which does not know ${name} and runs it as an unknown model${window ? `: this chat's context window is ${formatTokens(window)} tokens, and Claude Code compacts the chat whenever that fills up` : ''}.`,
    helps
      ? `ClaudeGUI now has Claude Code ${appClaudeVersion}. Restarting this chat's Claude Code moves the chat to it and keeps the conversation. You can also pick an older model in the model menu.`
      : `ClaudeGUI's own Claude Code${appClaudeVersion ? ` (${appClaudeVersion})` : ''} is not newer. Pick another model in the model menu.`
  ].join(' ')
  const press = () => (tasks && !confirming ? setConfirming(true) : onRestart())
  return (
    <div className="old-claude-code-banner" role="status">
      <AlertTriangle size={18} className="msb-mark" />
      <div className="msb-body">
        <div className="msb-head">
          <span>This chat's Claude Code is too old for</span>
          <span className="msb-models">
            <ModelIcon model={model} size={13} /> <b>{name}</b>
          </span>
          <span className="msb-actions">
            {helps && (
              <button
                className="btn sm primary"
                disabled={busy || restarting}
                data-tip={busy ? 'Available once this chat is idle, so the restart does not cut off its current turn.' : `Stop this chat's Claude Code and start it again on Claude Code ${appClaudeVersion}. The conversation is kept.`}
                onClick={press}
              >
                <RotateCw size={12} className={restarting ? 'spin' : undefined} /> {restarting ? 'Restarting…' : 'Restart Claude Code'}
              </button>
            )}
            <button className="btn ghost icon" aria-label="Close the old Claude Code notice" data-tip="Hide this notice until this chat's Claude Code restarts or its model changes. The chat keeps the smaller context window until then." onClick={onClose}>
              <X size={15} />
            </button>
          </span>
        </div>
        <div className="msb-why">{why}</div>
        {confirming && helps && !restarting && (
          <div className="old-claude-code-confirm">
            <span>
              Restarting ends the {tasks} background task{tasks === 1 ? '' : 's'} running in this chat (shells, monitors and subagents).
            </span>
            <button className="btn sm primary" disabled={busy} onClick={onRestart}>
              Restart anyway
            </button>
            <button className="btn sm" onClick={() => setConfirming(false)}>
              Cancel
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
