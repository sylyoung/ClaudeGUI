import { ArrowLeftRight, X } from 'lucide-react'
import type { SessionRecord } from '@shared/types'
import { ModelIcon } from '@/components/common/ModelIcon'
import { formatDateTime, modelLabel, timeAgo } from '@/lib/format'
import { canSwitchBack, switchLasts, switchReason, type PinnedModelSwitch } from '@/lib/modelSwitch'

/**
 * Pinned above the conversation when Claude Code has moved the chat to another model by itself, so
 * the switch stays in sight however far the chat scrolls on. It stays until the user closes it or
 * picks a model.
 */
export function ModelSwitchBanner({ pin, record, onSwitchBack, onClose }: { pin: PinnedModelSwitch; record: SessionRecord; onSwitchBack: (model: string) => void; onClose: () => void }) {
  const s = pin.view
  const back = canSwitchBack(s, record) ? record.model || s.from : undefined
  return (
    <div className="model-switch-banner" role="status" data-model-switch={pin.id}>
      <ArrowLeftRight size={18} className="msb-mark" />
      <div className="msb-body">
        <div className="msb-head">
          <span>Model switched automatically</span>
          {s && (
            <span className="msb-models">
              <ModelIcon model={s.from} size={13} /> {modelLabel(s.from)} <span className="msb-arrow">→</span> <ModelIcon model={s.to} size={13} /> <b>{modelLabel(s.to)}</b>
            </span>
          )}
          <span className="msb-time" data-tip={formatDateTime(pin.at)}>{formatDateTime(pin.at)} ({timeAgo(pin.at)})</span>
          <span className="msb-actions">
            {back && s && (
              <button className="btn sm primary" data-tip={`Run this chat's next turns on ${modelLabel(s.from)} again. Claude Code may switch again if ${modelLabel(s.from)} refuses once more.`} onClick={() => onSwitchBack(back)}>
                Switch back to {modelLabel(s.from)}
              </button>
            )}
            <button className="btn ghost icon" aria-label="Close the model switch notice" data-tip="Close this notice. The chat stays on the model it is running on now; the switch is still written in the chat where it happened." onClick={onClose}>
              <X size={15} />
            </button>
          </span>
        </div>
        <div className="msb-why">{s ? `${switchReason(s)}. ${switchLasts(s)}` : pin.text}</div>
        {s?.text && (
          <details className="msb-notice">
            <summary>Claude Code's notice</summary>
            <div>{s.text}</div>
          </details>
        )}
      </div>
    </div>
  )
}
