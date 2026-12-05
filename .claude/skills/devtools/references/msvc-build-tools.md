# MSVC Build Tools・Windows SDK（Windows）

- **版の確認**:
  ```text
  & "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe" -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -format json
  ```
  何も返らなければ C++ ツールは未導入。Windows SDK は `${env:ProgramFiles(x86)}\Windows Kits\10\Lib` の版フォルダで確認する。
- **更新できる版**: 導入済みの製品に対応する ID で `winget list --id <ID> --exact`（[winget.md](winget.md)。例: `Microsoft.VisualStudio.BuildTools`、旧世代は `Microsoft.VisualStudio.2022.BuildTools`）。
- **導入**: C++ ビルドツールのワークロードを指定する。
  ```text
  winget install --id Microsoft.VisualStudio.BuildTools --exact --override "--passive --wait --norestart --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
  ```
- **更新**: 導入元（winget または Visual Studio Installer）。
- **注意**: UAC が必要で、サイズが大きく時間がかかる。Visual Studio 本体が導入済みなら、別製品を足さず Visual Studio Installer でワークロードを追加する方法を相談する。
