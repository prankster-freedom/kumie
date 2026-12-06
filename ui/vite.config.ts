import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const root = fileURLToPath(new URL('.', import.meta.url));

// 出力先 ui/dist は VS Code 拡張の Webview（src/extension/panel.ts）と E2E の中継（test/e2e/bridge.ts）が読む。
// Webview は CSP で外部の読み込みを禁じるため、すべて相対パスの同梱ファイルにする
export default defineConfig({
  root,
  base: './',
  plugins: [react(), tailwindcss()],
  clearScreen: false,
  server: { port: 5173, strictPort: true },
  build: {
    outDir: fileURLToPath(new URL('./dist', import.meta.url)),
    emptyOutDir: true,
    target: 'es2022',
  },
});
