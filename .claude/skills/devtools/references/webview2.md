# WebView2 Runtime（Windows）

- **版の確認**: 次のいずれかのキーの `pv` の値（`Get-ItemProperty`）。
  - `HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}`
  - `HKCU:\Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}`
- **導入**: winget（`Microsoft.EdgeWebView2Runtime`、[winget.md](winget.md)）。
- **更新**: Evergreen 版は自動更新されるため、通常は導入の有無の確認だけでよい。
