import { useMemo, useState } from 'react'
import { create } from 'zustand'
import { X } from 'lucide-react'
import { plural } from '../orchestration/fleet'
import { consoleNodes, sendToConsole } from '../engine/consoles'
import { allConsoles, useApp } from '../state/store'
import { diffLines, reviewMessage, sameSpot, type Comment } from './review'
import { sameFolder } from './paths'

// A diff whose lines take comments, and the bar that sends them to an agent: shared by Source
// control, a team's Ready diff and finishing a worktree.

const NONE: Comment[] = []
/** comments not sent yet, by what is being reviewed (a folder, a team): they outlive the view being closed, not the app */
const useReview = create<{ of: Record<string, Comment[]> }>(() => ({ of: {} }))
const setComments = (review: string, list: Comment[]) => useReview.setState((s) => ({ of: { ...s.of, [review]: list } }))

/** `file` for a diff of one file without its header; `commit` when it shows one commit. */
export function DiffLines({ text, review, file, commit, max = 12_000 }: { text: string; review: string; file?: string; commit?: string; max?: number }) {
  const lines = useMemo(() => diffLines(text, file), [text, file])
  const [draft, setDraft] = useState<number | null>(null)
  const comments = useReview((s) => s.of[review]) ?? NONE
  const add = (i: number, words: string) => {
    const l = lines[i]
    setDraft(null)
    if (l?.path && l.line && words.trim()) setComments(review, [...comments, { path: l.path, line: l.line, removed: l.cls === 'del', code: l.text.slice(1), text: words.trim(), commit }])
  }
  return (
    <pre className="gdiff-pre">
      {lines.slice(0, max).map((l, i) => (
        <div key={i}>
          <div className={`gdl ${l.cls} ${l.text.startsWith('diff ') && l.cls === 'meta' ? 'file' : ''}`}>
            {l.path && l.line && (
              <button className="gdl-add" title={`Comment on line ${l.line}`} aria-label={`Comment on ${l.path} line ${l.line}`} onClick={() => setDraft(i)}>
                +
              </button>
            )}
            {l.text || ' '}
          </div>
          {draft === i && (
            <textarea
              className="input gdl-draft"
              autoFocus
              rows={2}
              aria-label={`Comment on line ${l.line}`}
              placeholder="Comment for the agent. Enter adds it, Esc cancels."
              onKeyDown={(e) => {
                e.stopPropagation()
                if (e.key === 'Escape') setDraft(null)
                else if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  add(i, e.currentTarget.value)
                }
              }}
            />
          )}
          {comments.map((c, n) => sameSpot(c, l, commit) && (
            <div key={n} className="gdl-note">
              <span className="grow">{c.text}</span>
              <button className="icon-btn sm" title="Remove this comment" onClick={() => setComments(review, comments.filter((x) => x !== c))}>
                <X size={11} />
              </button>
            </div>
          ))}
        </div>
      ))}
      {lines.length > max && <div className="gdl meta">{lines.length - max} more lines are not shown.</div>}
    </pre>
  )
}

/** Sends the comments to a console: the one working in this folder first, or only to `to` (a team's Lead). */
export function ReviewBar({ review, cwd, to }: { review: string; cwd?: string; to?: { id: string; name: string; send: (text: string) => Promise<boolean> } }) {
  const comments = useReview((s) => s.of[review]) ?? NONE
  const live = useApp((s) => s.live)
  const [picked, setPicked] = useState('')
  if (!comments.length) return null
  const here = (id: string) => !!cwd && sameFolder(String(allConsoles().find((c) => c.id === id)?.data.cwd), cwd)
  const agents = to ? (live[to.id] ? [{ id: to.id, name: to.name }] : []) : consoleNodes().filter((c) => live[c.id] && c.data.agentId !== 'shell' && !c.data.command).map((c) => ({ id: c.id, name: c.data.name }))
  const sorted = agents.sort((a, b) => Number(here(b.id)) - Number(here(a.id)))
  const target = sorted.find((c) => c.id === picked) ?? sorted[0]
  return (
    <div className="row gv-review">
      <span className="small">{plural(comments.length, 'comment')} for</span>
      <select className="select grow" aria-label="Agent to send comments to" value={target?.id ?? ''} disabled={!target} onChange={(e) => setPicked(e.target.value)}>
        {!target && <option value="">{to ? `${to.name} is not running` : 'no agent running'}</option>}
        {sorted.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
            {to || here(c.id) ? '' : ' (another folder)'}
          </option>
        ))}
      </select>
      <button
        className="btn sm primary"
        disabled={!target}
        onClick={async () => {
          if (!target) return
          const text = reviewMessage(comments)
          if (!to) sendToConsole(target.id, text)
          else if (!(await to.send(text).catch(() => false))) return useApp.getState().toast(`${target.name} could not be reached. Your comments are still here.`, 'warn')
          setComments(review, [])
          useApp.getState().toast(`Sent ${plural(comments.length, 'comment')} to ${target.name}`, 'ok')
        }}
      >
        Send
      </button>
      {/* one whose line is no longer in the diff is not drawn, so it can only go from here */}
      <button className="icon-btn sm" title="Discard these comments" onClick={() => setComments(review, [])}>
        <X size={12} />
      </button>
    </div>
  )
}
