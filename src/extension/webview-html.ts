// ダッシュボードの Webview に渡す HTML（ARC-004・ARC-012）。VS Code に依存しない部分を分け、テストで確かめる。
//
// 同梱ファイル（ui/dist）だけを読み込めるよう CSP を付ける。外部への通信・eval・インラインスクリプトは許さない。
// スタイルの 'unsafe-inline' は、画面の部品（React の style 属性）が使うため許す。

/** Webview の CSP。`source` は VS Code の `webview.cspSource` */
export function webviewCsp(source: string): string {
  return [
    "default-src 'none'",
    `img-src ${source} data:`,
    `style-src ${source} 'unsafe-inline'`,
    `script-src ${source}`,
    `font-src ${source}`,
  ].join("; ");
}

/**
 * ui/dist/index.html に CSP と基準 URL（同梱ファイルの場所）を足す。
 * Vite が付ける `crossorigin` は外す（Webview の同梱ファイルは CORS の応答を返さないため、付けたままだと読み込めないことがある）
 */
export function webviewHtml(indexHtml: string, source: string, baseUrl: string): string {
  const base = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
  const head = `<meta http-equiv="Content-Security-Policy" content="${webviewCsp(source)}"><base href="${base}">`;
  return indexHtml.replace(/\s+crossorigin(?:=(?:"[^"]*"|'[^']*'|[^\s>]+))?(?=[\s>])/gi, "").replace(/<head>/i, `<head>${head}`);
}
