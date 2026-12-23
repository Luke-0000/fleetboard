const SHORTCUTS: [string, string][] = [
  ['Hold Space', 'Push to talk (or Alt+Space, see Voice)'],
  ['@name', 'Direct a command at a console in the command bar'],
  ['1 – 9 (empty bar)', 'Answer the Inbox card in front'],
  ['Tab / Shift+Tab', 'Next / previous Inbox item (in the command bar)'],
  ['Ctrl+I', 'Show all Inbox items'],
  ['Ctrl + Shift + K', 'Go to any console, workspace, panel, file or session'],
  ['?', 'What you know from Claude Code, and these shortcuts'],
  ['Shift+Tab (in the bar)', 'Switch the bar between Claude and Team, when the Inbox is empty'],
  ['Ctrl + C  /  Ctrl + Shift + C', 'Copy, with text selected in a console (Ctrl + C on Windows; with nothing selected it interrupts)'],
  ['V', 'Select tool'],
  ['P', 'Pen'],
  ['R', 'Shapes'],
  ['T', 'Text'],
  ['E', 'Eraser'],
  ['Delete', 'Remove the selection (asks before closing live consoles)'],
  ['Esc', 'Close panel · leave focus · clear selection (inside a terminal, Esc goes to the CLI)'],
  ['Ctrl + A', 'Select everything on the board'],
  ['Ctrl + =  /  Ctrl + −', 'Zoom in / out'],
  ['Scroll', 'Zoom at the cursor (CAD navigation)'],
  ['Middle-drag', 'Pan, from anywhere on the board'],
  ['Double-middle-click  /  Home  /  Z E', 'Zoom extents: fit everything'],
  ['Z P', 'Zoom previous'],
  ['Z W', 'Zoom window: drag the area to zoom into'],
  ['Z O', 'Zoom to the selection'],
  ['Click a tile  /  F  /  Ctrl + Shift + F', 'Focus: dive into it full screen'],
  ['Ctrl + Shift + ←  /  →', 'Focus the previous / next console'],
  ['Ctrl + Shift + F  /  Esc  /  Ctrl + scroll out', 'Leave focus, back to your view'],
  ['Drag left → right', 'Window select: fully enclosed items'],
  ['Drag right → left', 'Crossing select: anything touched'],
  ['Shift + scroll  /  Alt + scroll', 'Pan sideways / up and down'],
  ['Ctrl + 0', 'Fit everything'],
  ['Ctrl + 1', 'Zoom to 100% around the center'],
  ['Ctrl + scroll', 'Zoom, even over a console']
]

export const ShortcutRows = () =>
  SHORTCUTS.map(([k, v]) => (
    <div key={k} className="settings-row" style={{ padding: '8px 14px' }}>
      <span className="grow muted">{v}</span>
      <span className="row" style={{ gap: 4 }}>
        {k.split('  /  ').map((part, i) => (
          <span key={i} className="kbd">
            {part}
          </span>
        ))}
      </span>
    </div>
  ))
