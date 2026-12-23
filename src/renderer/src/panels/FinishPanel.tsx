import { useCallback, useEffect, useState } from 'react'
import { GitMerge, GitPullRequest } from 'lucide-react'
import type { SoloPreview } from '@shared/types'
import { LINKED_DIRS } from '@shared/fleet'
import { errorText, invoke, request } from '../lib/api'
import { allConsoles, useApp } from '../state/store'
import { killConsoles } from '../engine/consoles'
import { plural } from '../orchestration/fleet'
import { DiffLines, ReviewBar } from '../workbench/DiffView'
import { git, refreshGit, useGitStatus } from '../workbench/gitStore'
import { sameFolder } from '../workbench/paths'
import { Modal, Switch } from '../ui/Modal'

/** Finish a console's own worktree: look at what it did, then merge it into your branch or open a pull request. */
export default function FinishPanel({ id }: { id?: string }) {
  const project = useApp((s) => s.project)
  const working = useApp((s) => !!id && s.statuses[id] === 'working')
  const node = allConsoles().find((c) => c.id === id)
  const cwd = node?.data.soloBranch ? node.data.cwd : ''
  const status = useGitStatus(cwd)
  // the link to the project's own node_modules is not work
  const files = (status.status?.files ?? []).filter((f) => !(LINKED_DIRS as readonly string[]).includes(f.path.replace(/\/$/, '')))
  const [seen, setSeen] = useState<SoloPreview | null>(null)
  const [error, setError] = useState('')
  const [title, setTitle] = useState('')
  const [tidy, setTidy] = useState(true)
  const [busy, setBusy] = useState(false)
  const at = project && cwd ? ([project.path, project.id, cwd] as const) : null

  const look = useCallback(async () => (at ? request('solo:preview', ...at) : null), [project?.path, project?.id, cwd]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let alive = true
    look().then((p) => alive && setSeen(p), (e) => alive && setError(errorText(e)))
    return () => {
      alive = false
    }
  }, [look, status.version])

  if (!at || !node) return <Modal title="Finish worktree"><div className="empty">Open this from a console that has its own worktree.</div></Modal>

  const name = node.data.name
  const subject = title.trim() || seen?.commits.at(-1) || `Work from ${name}`

  /** Commit what is listed, then hand on exactly the commit on screen plus that one. */
  const settle = async (): Promise<SoloPreview> => {
    if (!seen) throw new Error('Still reading the branch.')
    if (!files.length) return seen
    const c = await git('commit', cwd, subject, files.map((f) => ({ path: f.path, from: f.from })))
    void refreshGit(cwd)
    if (!c.ok) throw new Error(c.error)
    const now = await look()
    if (!now) throw new Error('The project was closed.')
    setSeen(now)
    if (now.into !== seen.into) throw new Error(`Your files were committed, but your checkout is now on ${now.into || 'no branch'}, not ${seen.into}. Look again, then retry.`)
    if (now.commits.length !== seen.commits.length + 1) throw new Error(`Your files were committed, but ${name} committed something else meanwhile. Look at the changes again, then retry.`)
    return now
  }

  const finish = async (how: 'merge' | 'pr') => {
    if (busy) return
    const app = useApp.getState()
    setBusy(true)
    setError('')
    try {
      const p = await settle()
      if (how === 'pr') {
        const { url } = await request('solo:pr', ...at, p.head, p.into, subject, p.commits.map((c) => `- ${c}`).join('\n'))
        app.toast('The branch is pushed and has its pull request. The worktree stays, for review changes.', 'ok', { label: 'Open', run: () => void invoke('shell:openExternal', url) })
        return app.closePanel()
      }
      const { into } = await request('solo:merge', ...at, p.head, p.into)
      void refreshGit(at[0])
      app.closePanel()
      // merged: from here on nothing may read as "not merged"
      const shared = allConsoles().some((c) => c.id !== node.id && sameFolder(c.data.cwd, cwd))
      let left = ''
      if (tidy && shared) left = ' Another console uses the worktree, so it stays.'
      else if (tidy) {
        await killConsoles([node.id], { confirm: false })
        const gone = await request('solo:remove', ...at).catch(() => false)
        if (!gone) left = ' The worktree has something else in it, so it stays.'
      }
      app.toast(`Merged ${p.branch} into ${into}.${left}`, 'ok')
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  const nothing = !!seen && !!status.status && !seen.commits.length && !files.length
  // not before the status is in: until then uncommitted files are not known, and would be left behind
  const blocked = busy || !seen || !status.status || nothing || !seen.into
  return (
    <Modal
      title={`Finish ${name}’s worktree`}
      sub={seen ? `${seen.branch} into ${seen.into || 'no branch: your checkout has a detached HEAD'}` : 'Reading the branch…'}
      icon={<GitMerge size={17} />}
      width="min(1000px, 94vw)"
      height="84vh"
      bodyStyle={{ flex: 1 }}
      footer={
        <>
          <label className="row small" style={{ gap: 8 }}>
            <Switch title="After merging, close the console and delete the worktree" on={tidy} onChange={setTidy} /> After merging, close the console and delete the worktree
          </label>
          <span className="spacer" />
          <button className="btn" disabled={blocked} onClick={() => finish('pr')}>
            <GitPullRequest size={13} /> {files.length ? 'Commit and open draft PR' : 'Open draft PR'}
          </button>
          <button className="btn primary" disabled={blocked} onClick={() => finish('merge')}>
            <GitMerge size={13} /> {files.length ? 'Commit and merge' : 'Merge'}
          </button>
        </>
      }
    >
      {error && <div className="hint-box" role="alert">{error}</div>}
      {working && <div className="hint-box">{name} is still working. Only what is shown here is taken.</div>}
      {nothing && <div className="empty">Nothing to finish: no commits and no changes of its own yet.</div>}
      {!nothing && seen && (
        <div className="settings-row">
          <div className="grow">
            <div>{files.length ? 'Commit message' : 'Pull request title'}</div>
            <div className="muted small">
              {plural(seen.commits.length, 'commit')}
              {files.length > 0 && `, and ${plural(files.length, 'file')} to commit first: ${files.slice(0, 6).map((f) => f.path).join(', ')}${files.length > 6 ? ` and ${files.length - 6} more` : ''}`}
            </div>
          </div>
          {files.length > 0 && (
            <button className="btn sm" onClick={() => (useApp.getState().closePanel(), useApp.getState().openDrawer('git', { path: cwd }))}>
              Look at them
            </button>
          )}
          <input className="input" style={{ width: 340 }} aria-label={files.length ? 'Commit message' : 'Pull request title'} placeholder={subject} value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
      )}
      <ReviewBar review={`solo:${cwd}`} cwd={cwd} />
      {seen?.diff && <DiffLines text={seen.diff} review={`solo:${cwd}`} />}
    </Modal>
  )
}
