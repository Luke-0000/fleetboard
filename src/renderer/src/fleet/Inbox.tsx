import { useEffect, useState } from 'react'
import { Modal } from '../ui/Modal'
import { invoke, errorText } from '../lib/api'
import { useApp } from '../state/store'
import { useFleet } from '../engine/fleet'
import { DiffLines, ReviewBar } from '../workbench/DiffView'
import { AsciiReveal, AsciiSkeleton } from 'ascii-reveal'

// The Inbox itself lives on the command bar now (InboxTray.tsx, inboxModel.ts).

/** Diff of the team's branch, for the Ready card. */
export function FleetDiffPanel({ projectId }: { projectId?: string }) {
  const currentId = useApp((s) => s.project?.id)
  const id = projectId ?? currentId
  const [diff, setDiff] = useState<string | null>(null)
  const now = useFleet((s) => (s.state?.ready && s.state.projectId === id ? s.state.members[s.state.ready.leadId] : undefined))
  // whose work the diff is: a team that comes after it does not get the comments
  const [first] = useState(now)
  const lead = first ?? now
  const review = `team:${lead?.id ?? id}`
  useEffect(() => {
    if (!id) { setDiff('Open a board to review team changes.'); return }
    let active = true
    setDiff(null)
    invoke<string>('fleet:diff', id).then((text) => { if (active) setDiff(text) }, (e) => { if (active) setDiff(errorText(e)) })
    return () => { active = false }
  }, [id])
  return (
    <Modal title="Team changes" sub="Everything the team will merge into your branch. Comment on a line to send it back to the Lead." width="min(1100px, 94vw)" height="84vh" bare>
      {diff === null ? (
        <AsciiReveal as="pre" className="fleet-diff scrollable" preset="terminal" loading>
          <AsciiSkeleton variant="terminal" lines={14} animate={false} />
        </AsciiReveal>
      ) : (
        <div className="diff-full">
          <div className="scrollable">
            <DiffLines text={diff} review={review} />
          </div>
          <ReviewBar review={review} to={lead && { id: lead.id, name: lead.name, send: (text) => invoke<boolean>('fleet:userMessage', lead.id, text) }} />
        </div>
      )}
    </Modal>
  )
}
