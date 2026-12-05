# winget（Windows）の共通ルール

winget で確認・導入・更新するツールで併せて参照する。

- 導入元と更新可能な版は `winget list --id <ID> --exact` の「利用可能」列で確認する（`winget upgrade --id <ID>` は更新を実行するため確認に使わない）。パッケージ ID は `winget search --id <ID> --exact` で確かめる。
- 非対話の導入・更新コマンド:
  ```text
  winget install --id <ID> --exact --silent --accept-source-agreements --accept-package-agreements
  winget upgrade --id <ID> --exact --silent --accept-source-agreements --accept-package-agreements
  ```
- マシン全体に導入するパッケージは UAC 確認が出るため、事前承認の対象とする。
