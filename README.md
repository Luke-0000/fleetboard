# Fleetboard

A visual board of real terminals for your AI coding agents. Put Claude Code, Codex, Gemini and 32 other agent CLIs on one board, then pan, zoom, group, loop and talk to them. Everything runs on your machine with the subscriptions you already have.

A personal project, for Linux and Windows. See [the hardening guide](docs/HARDENING.md) for observed verification, integration support tiers, recovery, accessibility and performance checks. See [docs/RESEARCH.md](docs/RESEARCH.md) for the feature spec — what each feature does and looks like — and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how the code is organized.

## Run it

```bash
npm install        # builds node-pty for Electron (Windows uses node-pty's prebuilt binary)
```

```bash
npm run dev        # hot-reloading dev app
```

```bash
bin/fleetboard     # build once, then launch
```

```bash
scripts/install-desktop.sh   # add it to your app launcher
```

```bash
npm test           # unit tests, including replays of real recorded CLI sessions
npm run lint       # oxlint, errors only
npm run test:e2e   # the built app driven end to end under Xvfb, with a scripted claude
#   FB_E2E_JOBS=3     several files at a time (what CI does; races show up under load)
#   FB_E2E_HEADLESS=1 no Xvfb needed
#   FB_E2E_KEEP=1     keep every test's temp sandbox (a failed test's is always kept, and named in its output)
#   npm run test:e2e:one -- test/e2e/<file>.test.ts
FB_E2E_HEADLESS=1 npm run bench # opt-in 20/50-terminal responsiveness benchmark
npm run test:linux # on Windows: the Linux unit + e2e suites in a container (needs Docker)
#   npm run test:linux -- unit    the quick half
#   29 of the 32 e2e files and 8 unit files never run on Windows; this is that ground, before CI sees it
# by hand, with the real CLIs (see docs/ARCHITECTURE.md, Testing):
#   FLEETBOARD_REAL_CLAUDE_CONFIG=~/.claude   test/e2e/real/{team,console,sessions,handoff}.test.ts
#   FLEETBOARD_REAL_CODEX=$(which codex)      test/e2e/real/codex-*.test.ts   (local mock model, no account)
#   FLEETBOARD_REAL_GEMINI=$(which gemini)    test/e2e/real/{gemini-sessions,gemini-team}.test.ts
```

## Windows

Grab **Fleetboard-Setup-<version>.exe** from the [Releases](https://github.com/Steezy-code/fleetboard/releases) page and run it. It installs for your user only, with Start-menu and desktop shortcuts. The installer isn't code-signed, so SmartScreen may warn: **More info → Run anyway**. Each release carries `SHA256SUMS.txt`; `Get-FileHash Fleetboard-Setup-<version>.exe` should print the same hash.

Then install your agent CLIs in Windows as usual (Claude Code, Codex, Gemini…) and sign in to each once in a terminal. Fleetboard finds them on your PATH, including ones npm installed as `.cmd` wrappers. Git for Windows and the GitHub CLI (`gh`) are needed for teams, the git card and the CI watcher.

What's different on Windows:
- Shell consoles are PowerShell (PowerShell 7 when installed, else Windows PowerShell).
- **Pause** freezes the console's whole process tree through Windows' own suspend, since there is no `SIGSTOP` there. It takes about a second to take effect, and it is a real freeze: a paused agent is not quietly still working. Closing a console ends everything it started, paused or not.
- The window uses the system's own minimize / maximize / close buttons, with Snap Layouts.
- Claude Code's status hooks run through a small script (with Node when it's installed, else PowerShell).
- Teams link dependencies into their worktrees with junctions, which need no admin rights.

Settings shows which build you are running, and tells you when a newer release is out (one `gh api` call listing the app's releases, once a launch); a chip appears in the top bar and opens the release page. Nothing downloads or installs itself.

Releases are built on Windows by CI: push a tag like `v0.2.0` (or `v0.2.0-win.1` for a pre-release) and `.github/workflows/release.yml` builds the installer and attaches it to a GitHub Release. `npm run dist:win` builds one on a Windows machine.

The Windows jobs in both workflows run on GitHub's **hosted** Windows runners, which a public repository gets for free. They must not move to a self-hosted runner while the repository is public: a fork's pull request runs the workflow from the fork's branch, so a job asking for `[self-hosted, …]` would run someone else's code on that machine. (If one is ever used again, `C:\Program Files\Git\bin` has to come before `C:\Windows\System32` on its PATH, or every `shell: bash` step finds the WSL shim and dies with `execvpe(/bin/bash) failed`.)

The installer is built with Electron's fuses set (`electron-builder.yml`): it cannot be run as a plain Node interpreter, takes no `NODE_OPTIONS` or `--inspect`, and loads only its own integrity-checked app archive.

## What's on the board

| Area | What you get |
|---|---|
| **Board** | Infinite canvas with pan/zoom, workspaces as tabs, each console a real PTY (Ctrl‑C, vim, htop all work). Kanban, calendar, sticky notes, checklists, text, ink and shapes, images you can mark up, live web tiles with device presets and an inspector, and a git card with commit & push. New tiles land as near the middle of your view (or the tile they belong to) as they fit without covering anything; a group folds to its header while its consoles keep running; **Tidy** packs the board into rows, keeping teams and groups together (with Undo); **Clear finished** removes consoles whose programs have ended. |
| **Voice** | Hold <kbd>Space</kbd> (or <kbd>Alt</kbd>+<kbd>Space</kbd> anywhere) to speak. Whisper runs on-device. A fast local parser handles common commands; anything else goes to a planner that runs through your own `claude -p`. Replies are spoken with Kokoro on-device. Destructive steps wait for "confirm". Dictation to `@name` only types: you press Enter. |
| **Orchestration** | Status per console (working / ready / needs you) read from what each terminal actually shows, plus Claude Code's hooks; a question on screen becomes an Inbox card with its real options, and nothing the board types ever answers one for you. Mission map, orchestrator with @mentions, teams with roles, a composer for up to 12 consoles, handoffs that summarize one session and brief the next agent, and loops that run on a schedule, on idle or on output, then retire once their goal is met. |
| **Studios** | Documents (streamed from your repo, exported as a paginated PDF), Diagrams (hand-drawn figures added to the board, exported as PNG or `.excalidraw`), a Code studio, and an Obsidian-style Markdown vault with a link graph. |
| **Continuity** | Boards save on every change. Reopening relaunches every console in place and offers to resume through each CLI's own resume. You also get token analytics from local session logs, account profiles (`CLAUDE_CONFIG_DIR` / `CODEX_HOME`), project and global memory, a Skills manager and settings. |

## Where things live

- App state: `~/.fleetboard/` (versioned JSON, with rolling snapshots in `history/`)
- Account profiles: `~/.fleetboard/profiles/<id>/`
- Nothing is uploaded. The only network traffic comes from the agent CLIs you run, one-time model downloads from Hugging Face (speech and voice), and whatever you open in a web tile.

## Coming from Claude Code

Open the folder you would run `claude` in, type what you want in the bar and press Enter: a console starts on it, and what you type next goes to that same conversation. Each console is the real Claude Code, with your own settings, `CLAUDE.md`, skills, hooks and MCP servers.

- **The bar** shows who it talks to: the selected console, or *New Claude Code* when none is. Click the tag (or <kbd>Shift</kbd>+<kbd>Tab</kbd>) to switch it to **Team**. Speech always goes to Oracle.
- **Model and effort** are next to it: for the selected console, which picks the same conversation up again with them once it is idle, or for the next one you start. *Opus*, *Sonnet* and the rest are the newest your Claude Code knows, so an older one gives an older model: `claude update`.
- **Slash commands** work in the bar. `/new`, `/resume`, `/diff`, `/usage`, `/memory`, `/skills`, `/login`, `/config` and `/help` open what the board has for it; any other, such as `/model` or `/compact`, goes to the selected console.
- **An empty board** offers a new conversation, the last one you had in that folder, or any other.
- **Terminals** copy and paste as usual: <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>C</kbd> / <kbd>V</kbd>, and on Windows <kbd>Ctrl</kbd>+<kbd>C</kbd> with text selected and <kbd>Ctrl</kbd>+<kbd>V</kbd>. A picture pasted into Claude Code is attached, and a file dropped on a console types its path.
- **`?`** on the board, or in the empty bar, shows where everything you know is.

## Teams: give it a goal, not a task list

Switch the bar to **Team** (or say it) and type what you want, for example *"add a Split PDF command with tests"*. An empty board offers up to three goals read from the repo itself (the next unchecked item in PLAN.md, a TODO left in the code, a missing README or tests); a click puts one in the bar, for one Claude or a team, and Enter is still yours. Anything that isn't a board command goes to a **Lead**, created automatically:

1. The Lead reads the repo and puts a **plan** on the board.
2. It starts **workers**, one per task, each in its own git worktree with files only it owns, and briefs them.
3. Workers report back; their work is committed automatically and the Lead merges it.
4. A read-only **reviewer** checks the combined result and runs the checks; findings go back to the owner.
5. A **Ready** card appears in the Inbox on the command bar: **Merge** brings the branch into your checkout and dismisses the team.

Everything that needs you lands in the **Inbox**, docked on top of the command bar: every agent's permission prompt (with what it was just doing, the command, and a plain note like "Runs your tests"), the Lead's questions (each option with its trade-off, and the one the Lead would pick), the Ready card (what changed, files with lines added and removed, what the Lead verified), and notices like red CI or review comments. The front item shows in full; **Show all** (Ctrl+I) lists the rest.

When a worker asks to run a command, **Allow for the team** says yes once for the whole team: the same command asked by any of its members is answered for you until the team is merged or discarded. It matches the exact command only (never a prefix), and never applies to commands that delete, overwrite, run as root or reach the network. The team's rules show on its next approval card, each with an × to take it back. Every answer a rule gives is in the Night log.

Come back after ten minutes or more away (the window lost focus, or nobody touched the computer) and the Inbox opens on **While you were away**: finished work, the Lead's questions, workers' reports, prompts answered for you (by a team rule or from your phone), spend limits hit, loops that ran and consoles that crashed. **Night log** has the rest.

From the bar: **1**–**9** pick a button, **Enter** on an empty bar runs the highlighted one, **Tab** / **Shift+Tab** step through the items. When a question or a Ready card is in front, a tag shows who you're talking to and what you type goes to that agent; with a permission prompt in front, typing still goes to Oracle, so a stray sentence never approves anything. Saying "allow", "deny", "merge" or "option two" answers the front item by voice. Keys wait a moment after a new card appears, so a keystroke meant for something else can't answer it. In focus mode the tray floats in the corner.

Your own uncommitted work is never touched: the team works from your last commit in separate worktrees. (That needs a git repository with a commit; in a folder without one, Fleetboard asks before the team works in your files directly.)

Under the hood each team console is connected to a local MCP server (`fleet_plan`, `fleet_update_task`, `fleet_spawn_worker`, `fleet_spawn_reviewer`, `fleet_send`, `fleet_wait`, `fleet_merge`, `fleet_dismiss`, `fleet_status`, `fleet_ask_user`, `fleet_finish`, `fleet_report`), so it works with Claude Code, Codex and any CLI that speaks MCP.

## Working with single agents

- **Sessions** (in the chip row): every Claude Code, Codex and Gemini CLI conversation on this computer, whether the desktop app, a terminal, an editor or this board started it. Search what was said, then **Resume** it on the board or **Fork** it: a copy that leaves the original as it is. Fork a conversation that is still open in another app, since the two would not see each other's turns. A running console has a Fork button too. Gemini CLI has no fork, and resumes a conversation only in the folder it was had in.
- **New console** sets Claude Code's model, effort and permissions (Ask, Accept edits, Plan, Auto, Skip all prompts) for that console.
- **Own worktree** gives a console a copy of your last commit on its own `solo/…` branch, under `~/.fleetboard/worktrees/`. Closing the console keeps it. When the project is next opened, a worktree no console uses is removed only if it holds nothing: no edits, no new or ignored files (dependency folders aside), no unmerged commits.
- **Finish** (the merge button on such a console) shows what the branch did, commits what is not committed yet, then merges it into the branch you are on or opens a draft pull request. After a merge it closes the console and removes the worktree, unless you switch that off.
- **Review its changes** on a console opens Source control on its folder. Click **+** beside a line of a diff to comment, then send all the comments to an agent as one message. The same works on a commit, and on a team's changes, where they go to the Lead.
- **Token limit** pauses a console once it has used that many tokens (cache reads included); Resume gives it as many again. It is read from the CLI's log every 20 seconds, so one long reply can run past it.
- **In its own window**: a console, or all the consoles of a workspace, for a second monitor. **Bring back** (or closing the window) puts it back on the board.
- **Settings → Planning and teams** sets a model and effort per team role, for members that run Claude Code.
- <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>K</kbd> goes to any console, workspace, panel, file or conversation by name.
- Each Claude Code console shows how many tokens its last reply had in context. It is a count, not a percentage: the log does not say how big the window is.

## The Inbox on your phone

Agents wait while you're away from the desk. **Settings → Phone Inbox** serves the Inbox to your phone: approvals with the same buttons as on the board, the Lead's questions, the Ready card (Merge asks first), and a read-only view of each console. Scan the QR code to open it.

- **Off until you turn it on.** While it is on, the top bar shows a **Phone** badge.
- **Tailscale** (recommended): listens on this computer's Tailscale address only; the connection is encrypted and works from anywhere on your tailnet. **Wi-Fi**: your local network address, plain HTTP (anyone who can see that network's traffic could copy the link). **This PC**: 127.0.0.1, to try it. It follows the address: when Tailscale connects after the app started, or Wi-Fi hands out a new one, it moves there (the QR code in Settings updates).
- The link carries a long secret in its `#fragment` (never sent in URLs, logs or referrers). **New link** revokes the old one at once. Answers are checked against the live screen first, so a stale phone never types into a console whose question was already answered.

## Oracle and playbooks

**Oracle** (the sparkles toggle in the command bar, on by default) reads the whole board: every console's recent output, the team's plan, kanban cards, checklists, notes, git state. Ask it anything ("what is everyone doing?", "who needs me?") or say what you want done, and it answers or offers 1–3 one-click routes: a playbook with its inputs filled in, a goal for the Lead, a message to the agent already working on it, board actions, or a panel. Enter on an empty bar takes the first route. Instant board commands (zoom, pause, spawn…) and `@name` messages still go straight through. Typed text reaches Oracle when the bar is on **Team**.

**Playbooks** (Presets → Playbooks) are work you do regularly, as one-click cards. Each starts its own Lead with a proven brief:

| | Playbook | What it does |
|---|---|---|
| Daily | Ship a feature → PR | Plan, build in parallel, review, then *Open draft PR* from the Ready card |
| | Hotfix | Reproduce, pin with a failing test, minimal fix, review |
| | Next PLAN.md item | Proposes the next unchecked item for your OK, builds it, ticks it off |
| | Morning sweep | Read-only health check across all your repos (built in, no agents) |
| Upkeep | Get to green | Run every check, split failures by area, fix until all pass |
| | Test coverage sweep | Rank untested logic by risk, a test writer per module |
| | Docs drift check | Fix docs that no longer match the code (docs only) |
| | Database safety pass | Review migrations/RLS and run DB checks; fixes only with your yes |
| Occasional | PR review round | A reviewer per open PR; verdicts in your Inbox, nothing posted |
| | Dependency refresh | Patch/minor updates verified by your checks; majors listed |
| | UI polish pass | Live preview tile + a team refining what you point at |

The **Morning sweep** (also on the home screen) checks every repo under `~/code`, `~/Github`, … without changing anything: uncommitted work and how old it is, open PRs and their review state, CI on the default branch, stale branches, upstream drift, the next PLAN.md item. *Brief me* turns it into a short morning brief.

### Brainstorm

Type or say **"brainstorm …"** (or click **Brainstorm** above the bar) and a panel of three agents thinks about it in parallel: a **pragmatist** (best value for the effort, shippable this week), a **wild card** (the bold 10x version) and a **critic** (what's weak or missing today, turned into fixes). Each reads your project, read-only, from its own angle. When you have several CLIs installed the seats go to different ones (Claude Code, Codex, Gemini…), so you get different models' takes; if one can't run (not signed in, folder not trusted), the planner's CLI takes its seat and the card says why. Oracle then merges duplicates and ranks the ideas.

It all lands on the board as one **Brainstorm** card: the panel's live progress, then the ideas best first, each with effort, impact and which panelists had it. Every idea has **Give to team** (a Lead starts on it), **Add to PLAN.md** (under an Ideas heading) and **Go deeper** (a new brainstorm on just that idea, next to this one). **Run again** asks a fresh panel. Oracle also offers a brainstorm on its own for open questions like "what could this become?".

## CI and review watcher

With the GitHub CLI signed in (`gh auth login`), the badge next to the branch name shows the open repo's GitHub Actions: **CI passing**, **running** or **failing**, plus how many open PRs are red. It checks every minute (every 20s while something is running) and tells you when a run turns red or goes green again, with a desktop notification when Fleetboard isn't in front.

Click the badge for the CI drawer: the latest run of each workflow on your branch and every open PR's checks. On anything red, **Failed log** shows where it failed, and **Fix it** starts a *CI fixer* console with that log, told to fix the cause (never by weakening a test), run the checks locally and push. A PR on another branch gets its own git worktree, so your checkout isn't touched. Switch on **Fix failures automatically** to have that happen on its own whenever a run turns red.

Review comments are watched too (every two minutes): PR comments, review summaries and inline comments on unresolved threads. When new ones land on a PR an agent made (a team's branch, or one Fleetboard already sent an agent to), they go straight to that agent: its Lead or console if it's still running, otherwise a new *PR #N fixer* console in that branch. The agent is told to address each point, push, and reply on the PR starting with 🤖, so its replies are never sent back to it. Only comments from someone with write access to the repo (GitHub's owner, member or collaborator) are sent on by themselves, plus your own: a routed comment becomes instructions for an agent working in your checkout, and on a public repo anyone can leave one. Everything else — and every comment on a PR no agent of yours made — only notifies you; the drawer has **Send to …** and **Mark handled** for those. A console started with auto-approval is never fed comments automatically, and a *PR #N fixer* console never auto-approves. A CI failure on a PR with an agent on it goes to that agent as well. Bots' plain comments (deploy previews, coverage), bare approvals and resolved threads are left out.

Oracle sees all of this. Ask "what needs me?" or "what should I work on?" and it weighs open questions, red CI, unsent review comments and PRs waiting on you (plus the last morning sweep of your other repos), then offers one-click **Fix CI** / **Send the comments** options.

## Themes

Settings › **Appearance** has six themes: **Ember** (the original warm dark), **Midnight** (cool blue-gray), **Synthwave** (violet, hot pink, neon cyan), **Forest** (pine green, amber), **Graphite** (neutral grays, acid lime) and **Paper** (light). Terminals switch palettes with the theme. Pick any **accent color** to use on top of any theme; text on it turns dark or light to stay readable.

## Navigation (AutoCAD-style by default)

| Input | Action |
|---|---|
| Scroll wheel | Zoom in/out at the cursor (consoles and lists still scroll; hold <kbd>Ctrl</kbd> to zoom over them) |
| Middle-drag | Pan, from anywhere on the board |
| Double-middle-click, <kbd>Home</kbd>, <kbd>Z</kbd> <kbd>E</kbd> | Zoom extents: fit everything |
| <kbd>Z</kbd> <kbd>P</kbd> | Zoom previous |
| <kbd>Z</kbd> <kbd>W</kbd> | Zoom window: drag the area to zoom into |
| <kbd>Z</kbd> <kbd>O</kbd> | Zoom to the selection |
| Left-drag, left → right | Window select: only fully enclosed items (blue) |
| Left-drag, right → left | Crossing select: anything touched (green, dashed) |
| <kbd>Shift</kbd>+drag | Add to the selection |
| <kbd>Shift</kbd>+scroll / <kbd>Alt</kbd>+scroll | Pan sideways / up and down |
| Minimap (bottom right) | Click or drag to move the view |

### Focus mode

Click anywhere on a tile (or press <kbd>F</kbd> / <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>F</kbd>) and the camera glides into it: it fills the board at true 100% scale, so terminals gain columns and web tiles get a real viewport, while the rest of the board dims. Hop between consoles with <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>←</kbd>/<kbd>→</kbd>. **Back to board**, <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>F</kbd>, <kbd>Esc</kbd> (outside a terminal), a click on the dimmed board or <kbd>Ctrl</kbd>+scroll out glides back to exactly the zoom and position you had. The first click on a zoomed-out tile only zooms (it never ticks, types or follows a link); drag a tile's body or header to move it, <kbd>Shift</kbd>+click to select without zooming, and at 90% zoom or closer clicks go straight to the content.

Prefer trackpad-style (scroll pans, drag pans)? Switch it in **Settings → Navigation**.

## Keyboard

| Keys | Action |
|---|---|
| Hold <kbd>Space</kbd> | Push to talk (when no terminal or input has focus) |
| <kbd>Alt</kbd>+<kbd>Space</kbd> | Push to talk from anywhere |
| <kbd>Ctrl</kbd>+<kbd>=</kbd>/<kbd>-</kbd>, <kbd>Ctrl</kbd>+<kbd>0</kbd>, <kbd>Ctrl</kbd>+<kbd>1</kbd> | Zoom in/out, fit, 100% |
| <kbd>V</kbd> <kbd>P</kbd> <kbd>R</kbd> <kbd>T</kbd> <kbd>E</kbd> | Select, pen, shapes, text, eraser |
| <kbd>Delete</kbd> | Remove selection (live consoles ask first) |
| Double-click a node header | Focus / back to board |

Middle-click paste is disabled on the board (middle button pans); paste into a console with <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd>.

## Freebuff and Antigravity

Install each official CLI, run it once to sign in, then restart Fleetboard so it picks up the updated PATH. In Settings → Planning and teams, choose a **Team lead agent**. New teams and playbooks use that agent; workers and reviewers inherit it unless the lead explicitly selects another supported CLI. Both Freebuff and Antigravity reach Fleetboard's role-scoped MCP tools through per-console profiles, including when a reviewer shares the lead's worktree. Normal CLI trust and permission prompts remain interactive.

Antigravity can also be selected as the **Planner agent**, covering Oracle, voice plans, studios, handoffs, loop judges and brainstorms. Its background runs use the official stream-json protocol and a temporary profile that denies file writes, commands, browser actions and MCP calls. The selected provider's normal sign-in and quota still apply.

Freebuff's current official CLI has no headless/print mode. It can plan as a team lead and run as a worker or reviewer, but cannot serve the separate background planner. Fleetboard does not reuse its OAuth token as a paid SDK key; Freebuff is not offered in the background-planner selector.

Team restarts for these two CLIs start fresh and resend the role, goal/task and current team state. Exact conversation recovery, provider-specific prompt detection and usage accounting are not yet validated. Their per-console homes isolate MCP identities; unrelated shell credentials and home configuration are not copied into them. Automated tests cover both adapters with scripted CLIs. Authenticated smoke checks cover Antigravity read-only background planning, Freebuff team-lead planning, and an Antigravity lead/reviewer with a Freebuff worker through Ready, checkout merge and passing task tests.

Live CLI integration notes: Freebuff exposes MCP functions as `fleet__fleet_report` (and similarly for its other fleet tools); Fleetboard uses those exact names in generated role instructions. Its limited-access service may permit only one active session across CLI and Desktop, which prevents an all-Freebuff lead/worker team. Use another lead with a single Freebuff worker on such a connection; Fleetboard does not automatically take over another session. Antigravity delivery waits for its real composer after onboarding/trust, and Freebuff readiness follows its empty task box rather than its continually refreshing session timer.

Freebuff receives long briefs as bounded paste events and terminal input-focus reports, so background delivery works while Fleetboard is minimized. Antigravity profiles copy the native "cache/onboarding.json" record from the user’s completed CLI setup; a background planner cannot reset the normal CLI’s record or force later team consoles through setup again. Fleetboard never manufactures terms acceptance or a data-sharing choice.
