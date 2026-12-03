---
title: Soratree — Git Worktree Orchestrator for Humans and AI Agents
description: A standalone app that builds lightweight Git worktrees with bare repositories, partial clones and sparse checkout, and shows humans and multiple AI agents working in parallel through a CLI and a three-pane UI.
tags: ["Soratree", "Git", "Worktree", "AI agents", "sparse checkout"]
---

# Soratree

- **Version**: `0.1.0` (early development)
- **Language**: [日本語](README.md) | English

> Lightweight Git worktrees for humans and AI agents.
> Clear skies for multi-agent Git workflows.

Soratree combines a hollow, lightweight structure (`--bare`) with sparse checkout of only the directories you need, in a CLI and a three-pane UI. See which worktree, which agent and which task at a glance.

<p align="center">
  <img src="doc/images/readme/dashboard.png" alt="Soratree dashboard (worktree cards, remote work, inspector)" width="90%">
</p>

## Features

| Problem                     | How Soratree helps                                                               |
| :-------------------------- | :------------------------------------------------------------------------------- |
| Repository size and traffic | `soratree init` sets up a bare, partial clone (`--filter=blob:none`) in one step |
| Agent token usage           | Sparse checkout per worktree, with file counts and estimated tokens shown before you apply |
| Reconfiguring sparse checkout | Toggle folders in a tree and apply. Uncommitted changes that would fall outside are detected, with a stash option |
| Visibility of parallel work | Assignee, task, status and note per worktree; agents report their own status from the CLI |
| Asynchronous communication  | A local shared board (`.shared-board/`, not tracked by Git), an orphan-branch viewer, and remote work inferred from branch names |

**CLI first**: AI agents cannot click a GUI, so everything is available from the `soratree` CLI (with `--json`), and the UI is built on top of it.

## Requirements

- Git 2.38 or later
- Node.js 22 or later
- Windows, macOS or Linux (no symbolic links or junctions are created on Windows)

## Install

Download `soratree-<version>.tgz` from the [latest GitHub Release](https://github.com/prankster-freedom/soratree/releases/latest) and install it with npm.

PowerShell (Windows):

```powershell
npm install -g .\soratree-<version>.tgz
```

macOS and Linux:

```bash
npm install -g ./soratree-<version>.tgz
```

`soratree --version` shows `<version> (build id: <number>)` when the installation is complete.

> [!NOTE]
> npm 12 and later refuse installs from Git or URLs by default (`EALLOWGIT`, `EALLOWREMOTE`), such as `npm install -g github:prankster-freedom/soratree`. Install from the downloaded file instead.

## Quick start

```bash
soratree init https://github.com/<owner>/<repo>.git my-project
```

```bash
cd my-project && soratree add wt-web --sparse apps/web,packages/types --assignee claude-code --task "#12"
```

```bash
soratree ui --open
```

Each worktree gets a `.soratree-context.md` (assignment, visible scope, shared board location and commands). Tell your agent: "Read `.soratree-context.md` before you start and follow it." Inside a worktree, agents can run `soratree status set review --note "..."`, `soratree context` and `soratree board append <file> --text "..."` without naming the worktree.

Run `soratree --help` for all commands. See the Japanese [README](README.md) for the full command table and [doc/](doc/) for specifications (in Japanese).

## Release notes

The latest two versions are listed here. See [release-notes.en.md](release-notes.en.md) for all versions.

### 0.1.0 (2026-12-04)

- feat: Released the early development version of the Git worktree management CLI (`soratree`) and local Web UI (supporting bare repositories, partial clones, sparse checkout, and a shared board)
- feat: Added installation from GitHub Release distribution archives and build number display in `soratree --version`

## License

[MIT License](LICENSE)

## Security

See [SECURITY.md](SECURITY.md) for how to report a vulnerability.
