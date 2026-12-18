# Release notes

Release notes for every version of Kumie. The latest two versions are also listed in [README.en.md](README.en.md#release-notes). ([日本語](release-notes.md))

## 0.4.1 (2026-12-18)

- ci: Builds and tests now always use the latest Node.js 26.x (26.15.1 or later), which fixes the vulnerability CVE-2026-143945

## 0.4.0 (2026-12-14)

- feat: Added substring filtering when selecting a remote branch
- feat: Switch the VS Code workspace folder when selecting a project
- feat: Added file deletion from the remote whiteboard and the orphan branch view
- feat: Added a confirmation dialog when changing a branch assignee that conflicts with another environment
- feat: Improved responsiveness by reflecting dashboard actions immediately and preventing network waits from blocking other operations
- feat: Made the extension available via VS Code Marketplace and Open VSX Registry
- fix: Ensured a newly added or cloned repository is reliably selected afterward
- fix: Improved handling of worktrees whose folders or registrations were removed externally

## 0.3.0 (2026-12-09)

- feat: Show an indeterminate state on parent folders in the sparse checkout tree when subfolders are selected
- feat: Run worktree creation and removal in the background so the dashboard remains usable during operations
- feat: Organized remote work environments into a dropdown selector and hid missing projects from the project switcher
- feat: Sped up initial dashboard loading and sparse checkout tree rendering
- fix: Use an anonymous ID or explicit label instead of raw hostnames in branch usage records
- fix: Fixed empty directories remaining after worktree removal and corrected the display of removed worktrees
- fix: Clarified the size source label in the sparse checkout tree
- fix: Keep in-progress entries when clearing the operation log
- fix: Prevent duplicate PATH entries in CLI installation instructions

## 0.2.1 (2026-12-08)

- fix: Show a loading indicator instead of empty-state messages ("No branches" / "No worktrees") while loading the dashboard or switching projects

## 0.2.0 (2026-12-08)

- feat: Added opening a worktree in the current editor window on double-click, or in a new window on Shift+double-click
- feat: Added selecting a branch card in Remote Environments to open New Worktree directly for that branch
- feat: Added the default branch (such as `main`) to Remote Environments so its status and worktree creation are visible
- feat: New Worktree now displays local branches immediately and suggests the selected base branch name as a candidate from the start
- feat: Added an option in the Add Repository dialog to open New Worktree right after adding or cloning a repository
- feat: Added a Log button in the dashboard header to inspect operation and IPC logs, along with timeouts for Git commands
- feat: Unified the CLI repository setup command into `kumie clone` (with `--existing` for existing bare repositories)
- fix: Refined the whiteboard flow animation so it runs only when files exist on a board and renders cleanly along the line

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
