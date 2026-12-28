import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import type { Plugin, ResolvedConfig } from 'vite';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';

function listFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...listFiles(p));
    else out.push(p);
  }
  return out;
}

/**
 * После сборки подставляет в dist/sw.js реальный список файлов для precache
 * (хешированные JS/CSS/шрифты + оболочка) и версию кэша по их хешу.
 * Благодаря этому офлайн работает уже после первого визита, а новый релиз
 * автоматически сбрасывает старый кэш.
 */
function lexiServiceWorker(): Plugin {
  let config: ResolvedConfig;
  return {
    name: 'lexi-service-worker',
    apply: 'build',
    configResolved(resolved) {
      config = resolved;
    },
    closeBundle() {
      const outDir = resolve(config.root, config.build.outDir);
      const swPath = join(outDir, 'sw.js');
      if (!existsSync(swPath)) return;
      const assetsDir = join(outDir, 'assets');
      const assets = listFiles(assetsDir)
        .map((f) => '/assets/' + relative(assetsDir, f).split(sep).join('/'))
        .sort();
      const shell = [
        '/',
        '/index.html',
        '/manifest.webmanifest',
        '/favicon.svg',
        '/icons/icon-192.png',
        '/icons/icon-512.png',
        '/icons/maskable-512.png',
        '/icons/apple-touch-icon.png',
      ];
      const precache = [...shell, ...assets];
      const version = 'lexi-' + createHash('sha256').update(precache.join('|')).digest('hex').slice(0, 10);
      const source = readFileSync(swPath, 'utf8');
      writeFileSync(swPath, source.replace('__VERSION__', version).replace('__PRECACHE__', JSON.stringify(precache)), 'utf8');
      config.logger.info(`service worker: ${version}, ${precache.length} файлов в precache`);
    },
  };
}

export default defineConfig({
  plugins: [react(), lexiServiceWorker()],
  build: {
    target: 'es2022',
    cssCodeSplit: false,
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
