# リリースノート

Kumie の全版のリリースノートです。最新の 2 版は [README.md](README.md#リリースノート) にも載せています。（[English](release-notes.en.md)）

## 0.1.0（2026-12-06）

- feat: 人間と AI エージェントのための Git Worktree オーケストレーター Kumie の初期開発版を公開しました。VS Code 拡張（`kumie-0.1.0.vsix`）と、VS Code の外で使う CLI（`kumie-cli-0.1.0.zip`）で配布し、実行ファイルを含まないためウイルス対策ソフトに止められません
- feat: ベアリポジトリ・パーシャルクローン・スパースチェックアウトで軽い Worktree を作り、見えるフォルダを後から変えられるようにしました
- feat: ダッシュボードで、リモートとローカルの作業環境を木の枝でつながったカードとして見渡せるようにしました。カードから詳細（スパース・担当・外部ツールで開く・削除）を開けます
- feat: Worktree ごとに担当（Claude Code・Antigravity・GitHub Copilot・人間など）と状態を記録でき、担当が決まっていない Worktree にはブランチ名などから推測した担当を提案するようにしました
- feat: この PC で共有するローカルホワイトボードと、origin の Orphan ブランチで他の PC とも共有するリモートホワイトボードで、人とエージェントが引き継ぎメモをやり取りできるようにしました
- feat: ブランチの使用中の記録を他の PC と共有し、Worktree のないブランチの Pull・削除を画面から行えるようにしました
- feat: Worktree を VS Code・Antigravity・Claude で開けるようにしました
- feat: New Worktree でベースのブランチを自動で選び、ブランチ名と Worktree 名を Tab で補完できるようにしました
- feat: `kumie --version` と画面で、版とビルド番号を確かめられるようにしました
