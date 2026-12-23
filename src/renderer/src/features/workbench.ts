// Workbench feature entry: git on the board, Code studio, Markdown vault, file and document nodes.
// The components are registered through nodes/registry.tsx and panels/registry.tsx; this module only
// brings in the shared styles.
import '../styles/workbench.css'
import { registerEngine } from '../engine/engines'
import { sweepSoloWorktrees } from '../engine/consoles'
import '../engine/limits'
import { wireSwitcher } from '../panels/SwitcherPanel'
import { wireHelp } from '../panels/HelpPanel'

registerEngine(sweepSoloWorktrees)
registerEngine(wireSwitcher)
registerEngine(wireHelp)


