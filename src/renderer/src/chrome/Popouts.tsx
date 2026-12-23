import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useShallow } from 'zustand/react/shallow'
import type { BoardNode, ConsoleData } from '@shared/types'
import { useApp } from '../state/store'
import { ConsoleHeader, ConsoleTerminal } from '../nodes/ConsoleNode'
import { dropFiles } from '../engine/consoles'
import { popIn, usePopouts, windows, type Popout } from '../engine/popouts'

// A console, or every console of a workspace, in a window of its own: for a second monitor. The
// window is this page's (window.open), drawn into with a portal, so it is the same app and the same
// state, not a second copy of the board; it has no preload and may call nothing itself (main/ipc.ts).

/** Page and font styles, and the theme, as this page has them, kept in step while the window is open. */
async function dress(w: Window): Promise<() => void> {
  const from = document.documentElement
  const to = w.document.documentElement
  const copy = () => {
    for (const a of from.attributes) to.setAttribute(a.name, a.value)
  }
  copy()
  const watch = new MutationObserver(copy)
  watch.observe(from, { attributes: true })
  const loads: Promise<unknown>[] = []
  for (const el of document.head.querySelectorAll('style, link[rel="stylesheet"]')) {
    const c = w.document.importNode(el, true)
    if (el instanceof HTMLLinkElement) {
      ;(c as HTMLLinkElement).href = el.href
      loads.push(new Promise((r) => ((c as HTMLLinkElement).onload = (c as HTMLLinkElement).onerror = r)))
    }
    w.document.head.append(c)
  }
  // a terminal measures its letters once, as it opens: the font has to be there by then
  await Promise.all(loads)
  await w.document.fonts.load("12px 'JetBrains Mono Variable'").catch(() => {})
  return () => watch.disconnect()
}

function PopoutWindow({ p }: { p: Popout }) {
  const [body, setBody] = useState<HTMLElement | null>(null)
  useEffect(() => {
    const w = window.open('about:blank', `fb-popout-${p.key}`, 'width=900,height=640')
    if (!w) {
      useApp.getState().toast('The window could not be opened.', 'warn')
      return popIn(p.key)
    }
    let undress = () => {}
    let gone = false
    windows.set(p.key, w)
    w.addEventListener('pagehide', () => popIn(p.key))
    void dress(w).then((off) => (gone ? off() : ((undress = off), setBody(w.document.body))))
    return () => {
      gone = true
      undress()
      windows.delete(p.key)
      w.close()
    }
  }, [p.key])
  return body && createPortal(<Consoles p={p} doc={body.ownerDocument} />, body)
}

function Consoles({ p, doc }: { p: Popout; doc: Document }) {
  // the consoles themselves, not the workspace: that is a new object on every camera frame
  const nodes = useApp(
    useShallow((s) => (s.project?.workspaces ?? []).flatMap((w) => w.nodes.filter((n) => n.type === 'console' && (p.kind === 'console' ? n.id === p.key : w.id === p.key))) as BoardNode<ConsoleData>[])
  )
  const alone = usePopouts((s) => s.open)
  const name = useApp((s) => (p.kind === 'console' ? nodes[0]?.data.name : s.project?.workspaces.find((w) => w.id === p.key)?.name))
  // one opened on its own is in that window, not in this one too
  const shown = p.kind === 'console' ? nodes : nodes.filter((n) => !alone.some((o) => o.key === n.id))
  useEffect(() => {
    // the console, workspace or project it showed was closed
    if (name === undefined) popIn(p.key)
    else doc.title = `${name} · Fleetboard`
  }, [name, p.key, doc])
  return (
    <div className="popout" style={{ gridTemplateColumns: `repeat(${Math.ceil(Math.sqrt(shown.length)) || 1}, minmax(0, 1fr))` }}>
      {shown.map((n) => (
        <section key={n.id} className="popout-tile" aria-label={n.data.name} onDragOver={(e) => e.preventDefault()} onDrop={(e) => (e.preventDefault(), dropFiles(n.id, [...e.dataTransfer.files]))}>
          <div className="popout-head">
            <ConsoleHeader node={n} />
          </div>
          <div className="popout-body">
            <ConsoleTerminal node={n} />
          </div>
        </section>
      ))}
      {!shown.length && <div className="empty">No consoles in this workspace.</div>}
    </div>
  )
}

export function Popouts() {
  const open = usePopouts((s) => s.open)
  return open.map((p) => <PopoutWindow key={p.key} p={p} />)
}
