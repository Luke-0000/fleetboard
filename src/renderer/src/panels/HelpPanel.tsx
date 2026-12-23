import { CircleHelp } from 'lucide-react'
import { isTypingTarget } from '../lib/typing'
import { useApp } from '../state/store'
import { Modal } from '../ui/Modal'
import { ShortcutRows } from './shortcuts'

const FROM_CLAUDE: [string, string][] = [
  ['claude', 'Type what you want in the bar and press Enter, or press New console. Each console is the real Claude Code, with your own settings, CLAUDE.md, skills, hooks and MCP servers.'],
  ['claude --resume', 'Sessions, or /resume in the bar: every conversation on this computer, whichever app it was in.'],
  ['The next message', 'Click a console and type in it. Or select it, and the bar writes to it. Select nothing and the bar starts a new one.'],
  ['/model, /compact, /clear…', 'In the console as always, or in the bar while a console is selected.'],
  ['Shift+Tab, Esc, Ctrl+C', 'The same, once you have clicked into a console.'],
  ['Permission prompts', 'Answer in the console, or on the card that comes up over the bar.'],
  ['A second terminal', 'Another console. Give it its own worktree when both will edit; Finish merges it back.'],
  ['Subagents', 'Switch the bar to Team: a Lead plans the work and hands it to consoles you can watch.']
]

/** `?`, as in Claude Code: on the board, and in the bar while it is empty. */
export function wireHelp() {
  window.addEventListener('keydown', (e) => {
    if (e.key !== '?' || e.ctrlKey || e.altKey || e.metaKey) return
    const app = useApp.getState()
    const bar = e.target instanceof HTMLInputElement && e.target.matches('.command-bar .command-input') && !e.target.value
    if (!app.project || app.panel || app.confirms.length || (isTypingTarget(e.target) && !bar)) return
    e.preventDefault()
    app.openPanel('help')
  })
}

export default function HelpPanel() {
  return (
    <Modal title="Coming from Claude Code" sub="What you know, and where it is here." icon={<CircleHelp size={17} />} width={720} height="80vh">
      {FROM_CLAUDE.map(([what, here]) => (
        <div key={what} className="settings-row" style={{ alignItems: 'baseline' }}>
          <b style={{ flex: '0 0 190px' }}>{what}</b>
          <span className="muted">{here}</span>
        </div>
      ))}
      <div className="label" style={{ margin: '20px 0 6px' }}>Keys and board controls</div>
      <ShortcutRows />
    </Modal>
  )
}
