---
title: kumie — Git Worktree Orchestrator for Humans and AI Agents
description: A CLI and VS Code extension that builds lightweight Git worktrees with bare repositories, partial clones and sparse checkout, and interlocks parallel work by humans and multiple AI agents through a CLI and a dashboard.
tags: ["kumie", "Git", "Worktree", "AI agents", "sparse checkout"]
---

# kumie

- **Version**: `0.2.0` (early development)
- **Language**: [日本語](README.md) | English

> Structural branches that interlock parallel collaboration.
> Git worktree orchestrator that interlocks parallel work by humans and AI agents.

kumie (named from the Japanese *kumie* / 組み枝, meaning interlocking branches) combines a single bare repository (`--bare`) as a core trunk with multiple worktrees (branches) and sparse checkout of only the directories you need, in a CLI and a dashboard. See which worktree, which agent and which task at a glance in a clear, interlocking structure.

<p align="center">
  <img src="doc/images/readme/dashboard.png" alt="kumie dashboard (remote and local workspace cards joined by tree branches, and two whiteboards linked by lines of light)" width="90%">
</p>

## Features

| Problem                     | How kumie helps                                                               |
| :-------------------------- | :---------------------------------------------------------------------------- |
| Repository size and traffic | `kumie clone` sets up a bare, partial clone (`--filter=blob:none`) in one step |
| Agent token usage           | Sparse checkout per worktree, with file counts and estimated tokens shown before you apply |
| Reconfiguring sparse checkout | Toggle folders in a tree and apply. Uncommitted changes that would fall outside are detected, with a stash option |
| Visibility of parallel work | Assignee, task, status and note per worktree; agents report their own status from the CLI. Who is using which branch is recorded on the remote whiteboard and shared across PCs |
| Branch and workspace switching | Local and remote branches without a worktree, with ahead/behind counts; create a worktree directly by selecting a branch card, fast-forward pull and delete. Open a worktree by double-clicking its card (Shift+double-click for a new window) or from the details drawer in VS Code, Antigravity or the Claude desktop app |
| Asynchronous communication  | A local whiteboard (`.shared-board/`, not tracked by Git), a remote whiteboard on an orphan branch of origin that you can share with other PCs, an orphan-branch viewer, and a list of remote branches without a worktree |

**CLI first**: AI agents cannot click a GUI, so everything is available from the `kumie` CLI (with `--json`), and the UI is built on top of it.

## Requirements

- Windows 10 or 11 (x64)
- Git 2.38 or later
- VS Code 1.95 or later (or a compatible editor such as Antigravity)
- Node.js 22.18 or later, only if you use the CLI outside VS Code

## Install

Download and install from the [latest GitHub Release](https://github.com/prankster-freedom/kumie/releases/latest) in PowerShell:

**VS Code extension** (dashboard and `kumie` in the integrated terminal):

```powershell
$asset = (Invoke-RestMethod "https://api.github.com/repos/prankster-freedom/kumie/releases/latest").assets | Where-Object { $_.name -like "kumie-*.vsix" } | Select-Object -First 1
Invoke-WebRequest $asset.browser_download_url -OutFile $asset.name
code --install-extension .\$($asset.name)
```

With the extension installed, `kumie` works in the VS Code integrated terminal (it runs on the runtime bundled with VS Code, so Node.js is not needed).

**CLI only** (for terminals outside VS Code):

```powershell
$asset = (Invoke-RestMethod "https://api.github.com/repos/prankster-freedom/kumie/releases/latest").assets | Where-Object { $_.name -like "kumie-cli-*.zip" } | Select-Object -First 1
Invoke-WebRequest $asset.browser_download_url -OutFile $asset.name
Expand-Archive .\$($asset.name) -DestinationPath "$env:LOCALAPPDATA\Programs\Kumie" -Force
[Environment]::SetEnvironmentVariable('Path', [Environment]::GetEnvironmentVariable('Path', 'User') + ";$env:LOCALAPPDATA\Programs\Kumie\bin", 'User')
```

Open a new terminal. `kumie --version` shows `<version> (build id: <number>)` when the installation is complete.

## Quick start

```powershell
kumie clone https://github.com/<owner>/<repo>.git my-project
```

```powershell
cd my-project; kumie add wt-web --sparse apps/web,packages/types --assignee claude-code --task "#12"
```

```powershell
kumie ui
```

`kumie ui` opens the dashboard in VS Code (same as "Kumie: ダッシュボードを開く" in the Command Palette). It does not listen on the network.

Each worktree gets a `.kumie-context.md` (assignment, visible scope, whiteboard locations and commands). Tell your agent: "Read `.kumie-context.md` before you start and follow it." Inside a worktree, agents can run `kumie status set review --note "..."`, `kumie context`, `kumie local-board append <file> --text "..."` (this PC only) and `kumie remote-board append <file> --text "..."` (commits to the orphan branch `remote-board` and pushes it to origin, never force-pushing) without naming the worktree. `kumie board list|show` reads both whiteboards; to write, pick `local-board` or `remote-board`. If a worktree has no assignee (none given and none guessed from the branch name), `append` also needs `--author <name>`. When an unassigned worktree's assignee can be guessed from its location (where Antigravity creates worktrees) or its branch name, its card shows the suggestion with a button to assign it (`suggestedAssignee` in `--json` output).

`kumie remote` lists `origin` branches that no local worktree has checked out and that were updated within the last 90 days. Branches with a known prefix (`claude/*`, `copilot/*`, etc.) also show a guessed assignee.

Run `kumie --help` for all commands. See the Japanese [README](README.md) for the full command table and [doc/](doc/) for specifications (in Japanese).

## Release notes

The latest two versions are listed here. See [release-notes.en.md](release-notes.en.md) for all versions.

### 0.2.0 (2026-12-08)

- feat: Added opening a worktree in the current editor window on double-click, or in a new window on Shift+double-click
- feat: Added selecting a branch card in Remote Environments to open New Worktree directly for that branch
- feat: Added the default branch (such as `main`) to Remote Environments so its status and worktree creation are visible
- feat: New Worktree now displays local branches immediately and suggests the selected base branch name as a candidate from the start
- feat: Added an option in the Add Repository dialog to open New Worktree right after adding or cloning a repository
- feat: Added a Log button in the dashboard header to inspect operation and IPC logs, along with timeouts for Git commands
- feat: Unified the CLI repository setup command into `kumie clone` (with `--existing` for existing bare repositories)
- fix: Refined the whiteboard flow animation so it runs only when files exist on a board and renders cleanly along the line

### 0.1.0 (2026-12-06)

- feat: Released the early development version of kumie, a Git worktree orchestrator for humans and AI agents. It is distributed as a VS Code extension (`kumie-0.1.0.vsix`) and a CLI for use outside VS Code (`kumie-cli-0.1.0.zip`)
- feat: Added lightweight worktrees using bare repositories, partial clones and sparse checkout, with the visible folders changeable later
- feat: Added a dashboard that shows remote and local work environments as cards joined by wooden branches; open a card to see its details (sparse checkout, assignee, open in external tools, remove)
- feat: Added recording of the assignee (Claude Code, Antigravity, GitHub Copilot, a human, and more) and status per worktree, and suggestions of a likely assignee for unassigned worktrees based on the branch name
- feat: Added a local whiteboard shared on this PC and a remote whiteboard shared with other PCs through an orphan branch on origin, for handoff notes between humans and agents
- feat: Added sharing of branch usage records with other PCs, and pulling or deleting branches without a worktree from the dashboard
- feat: Added opening a worktree in VS Code, Antigravity or Claude
- feat: New Worktree now picks the base branch automatically and completes the branch and worktree names with Tab
- feat: Added the version and build number to `kumie --version` and the dashboard

## License

[MIT License](LICENSE)

## Security

See [SECURITY.md](SECURITY.md) for how to report a vulnerability.
