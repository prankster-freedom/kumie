---
title: Soratree — Git Worktree Orchestrator for Humans and AI Agents
description: A standalone app that builds lightweight Git worktrees with bare repositories, partial clones and sparse checkout, and shows humans and multiple AI agents working in parallel in a three-pane view.
tags: ["Soratree", "Git", "Worktree", "AI agents", "sparse checkout"]
---

# Soratree

- **Version**: `0.0.0` (pre-development)
- **Language**: [日本語](README.md) | English

> Lightweight Git worktrees for humans and AI agents.
> Clear skies for multi-agent Git workflows.

Soratree is a standalone app that combines a hollow, lightweight structure (`--bare`) with sparse checkout of only the directories you need, and puts worktrees from local to cloud into a single clear view.

## Status

Only the repository scaffold exists so far. Implementation and specifications have not started, and the technology stack is undecided (see [AGENTS.repo.md](AGENTS.repo.md), section 1, in Japanese).

## Concept

| Element                             | Role                                                                         |
| :---------------------------------- | :--------------------------------------------------------------------------- |
| Bare repository (`.bare`) + partial clone | A trunk with no blobs, supporting any number of worktrees              |
| Sparse checkout (cone mode)         | Checks out only the needed directories to reduce context noise for agents    |
| One worktree per task               | Humans and agents work in parallel without Git lock contention               |
| `.shared-board` and orphan branches | Asynchronous sharing of context and hand-off notes between agents and humans |
| Three-pane UI                       | See which worktree, which agent and which issue at a glance                  |

See [doc/0.DTP/product-name-concept.md](doc/0.DTP/product-name-concept.md) (in Japanese) for the naming and brand direction.

## License

[MIT License](LICENSE)

## Security

See [SECURITY.md](SECURITY.md) for how to report a vulnerability.
