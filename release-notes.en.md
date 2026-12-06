# Release notes

Release notes for every version of Kumie. The latest two versions are also listed in [README.en.md](README.en.md#release-notes). ([日本語](release-notes.md))

## 0.1.0 (2026-12-06)

- feat: Released the early development version of Kumie, a Git worktree orchestrator for humans and AI agents. It is distributed as a VS Code extension (`kumie-0.1.0.vsix`) and a CLI for use outside VS Code (`kumie-cli-0.1.0.zip`), with no executables, so antivirus software no longer blocks it
- feat: Added lightweight worktrees using bare repositories, partial clones and sparse checkout, with the visible folders changeable later
- feat: Added a dashboard that shows remote and local work environments as cards joined by wooden branches; open a card to see its details (sparse checkout, assignee, open in external tools, remove)
- feat: Added recording of the assignee (Claude Code, Antigravity, GitHub Copilot, a human, and more) and status per worktree, and suggestions of a likely assignee for unassigned worktrees based on the branch name
- feat: Added a local whiteboard shared on this PC and a remote whiteboard shared with other PCs through an orphan branch on origin, for handoff notes between humans and agents
- feat: Added sharing of branch usage records with other PCs, and pulling or deleting branches without a worktree from the dashboard
- feat: Added opening a worktree in VS Code, Antigravity or Claude
- feat: New Worktree now picks the base branch automatically and completes the branch and worktree names with Tab
- feat: Added the version and build number to `kumie --version` and the dashboard
