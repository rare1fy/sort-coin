/// <reference types="vitest" />
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { realpathSync } from 'node:fs';

const ROOT = realpathSync.native(path.dirname(fileURLToPath(import.meta.url)));
const PXUI = path.resolve(ROOT, 'src/vendor/pxui');
const stamp = () => {
  const d = new Date(), z = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}`;
};

export default defineConfig(({ command, mode }) => ({
  base: './',
  root: ROOT,
  cacheDir: path.resolve(ROOT, '.vite'),
  resolve: {
    alias: [{ find: /^pxui\//, replacement: PXUI + '/' }],
    dedupe: ['three'],
  },
  define: {
    __FREE_MAIN__: JSON.stringify(mode === 'domain'),
    __GM_ENABLED__: JSON.stringify(mode === 'github-gm' || (command === 'serve' && process.env.GAME_GM !== '0')),
    __DEV__: JSON.stringify(command === 'serve'),
    __BUILD__: JSON.stringify(stamp()),
  },
  optimizeDeps: { entries: ['index.html'] },
  server: {
    host: '127.0.0.1',
    port: 5271,
    strictPort: false,
    fs: { allow: [ROOT] },
    hmr: { overlay: false },
    watch: { ignored: ['**/out/**', '**/dist/**', '**/dist-wx/**'] },
  },
  plugins: command === 'build' ? [viteSingleFile()] : [],
  build: {
    outDir: mode === 'github-gm' ? 'dist-github' : 'dist',
    emptyOutDir: true,
    target: 'es2020',
    assetsInlineLimit: 100_000_000,
    chunkSizeWarningLimit: 8000,
    reportCompressedSize: false,
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    globals: true,
  },
}));
