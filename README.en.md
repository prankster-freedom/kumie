---
title: Kumie — Git Worktree Orchestrator for Humans and AI Agents
description: A standalone app that builds lightweight Git worktrees with bare repositories, partial clones and sparse checkout, and interlocks parallel work by humans and multiple AI agents through a CLI and a three-pane UI.
tags: ["Kumie", "Git", "Worktree", "AI agents", "sparse checkout"]
---

# Kumie

- **Version**: `0.1.0` (early development)
- **Language**: [日本語](README.md) | English

> Structural branches that interlock parallel collaboration.
> Git worktree orchestrator that interlocks parallel work by humans and AI agents.

Kumie combines a single bare repository (`--bare`) as a core trunk with multiple worktrees (branches) and sparse checkout of only the directories you need, in a CLI and a three-pane UI. See which worktree, which agent and which task at a glance in a clear, interlocking structure.

<p align="center">
  <img src="doc/images/readme/dashboard.png" alt="Kumie dashboard (worktree cards, remote work, inspector)" width="90%">
</p>

## Features

| Problem                     | How Kumie helps                                                               |
| :-------------------------- | :---------------------------------------------------------------------------- |
| Repository size and traffic | `kumie init` sets up a bare, partial clone (`--filter=blob:none`) in one step |
| Agent token usage           | Sparse checkout per worktree, with file counts and estimated tokens shown before you apply |
| Reconfiguring sparse checkout | Toggle folders in a tree and apply. Uncommitted changes that would fall outside are detected, with a stash option |
| Visibility of parallel work | Assignee, task, status and note per worktree; agents report their own status from the CLI |
| Asynchronous communication  | A local shared board (`.shared-board/`, not tracked by Git), an orphan-branch viewer, and remote work inferred from branch names |

**CLI first**: AI agents cannot click a GUI, so everything is available from the `kumie` CLI (with `--json`), and the UI is built on top of it.

## Requirements

- Git 2.38 or later
- Node.js 22 or later
- Windows, macOS or Linux (no symbolic links or junctions are created on Windows)

## Install

Download `kumie-<version>.tgz` from the [latest GitHub Release](https://github.com/prankster-freedom/kumie/releases/latest) and install it with npm.

PowerShell (Windows):

```powershell
npm install -g .\kumie-<version>.tgz
```

macOS and Linux:

```bash
npm install -g ./kumie-<version>.tgz
```

`kumie --version` shows `<version> (build id: <number>)` when the installation is complete.

> [!NOTE]
> npm 12 and later refuse installs from Git or URLs by default (`EALLOWGIT`, `EALLOWREMOTE`), such as `npm install -g github:prankster-freedom/kumie`. Install from the downloaded file instead.

## Quick start

```bash
kumie init https://github.com/<owner>/<repo>.git my-project
```

```bash
cd my-project && kumie add wt-web --sparse apps/web,packages/types --assignee claude-code --task "#12"
```

```bash
kumie ui --open
```

Each worktree gets a `.kumie-context.md` (assignment, visible scope, shared board location and commands). Tell your agent: "Read `.kumie-context.md` before you start and follow it." Inside a worktree, agents can run `kumie status set review --note "..."`, `kumie context` and `kumie board append <file> --text "..."` without naming the worktree.

Run `kumie --help` for all commands. See the Japanese [README](README.md) for the full command table and [doc/](doc/) for specifications (in Japanese).

## Release notes

The latest two versions are listed here. See [release-notes.en.md](release-notes.en.md) for all versions.

### 0.1.0 (2026-12-04)

- feat: Released the early development version of the Git worktree management CLI (`soratree`) and local Web UI (supporting bare repositories, partial clones, sparse checkout, and a shared board)
- feat: Added installation from GitHub Release distribution archives and build number display in `soratree --version`

## License

[MIT License](LICENSE)

## Security

See [SECURITY.md](SECURITY.md) for how to report a vulnerability.
