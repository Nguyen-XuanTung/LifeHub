import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

function resolveGitSha(): string {
  if (process.env['LIFEHUB_GIT_SHA']?.trim()) {
    return process.env['LIFEHUB_GIT_SHA'].trim();
  }
  try {
    return execSync('git rev-parse --short HEAD', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return 'dev';
  }
}

const gitSha = resolveGitSha();
const builtAt = process.env['LIFEHUB_BUILT_AT']?.trim() || new Date().toISOString();
const compactStamp = builtAt.replace(/[-:T]/g, '').slice(0, 12);
const buildId = process.env['LIFEHUB_BUILD_ID']?.trim() || `${gitSha}-${compactStamp}`;

const versionManifestPlugin = {
  name: 'lifehub-version-manifest',
  closeBundle() {
    const outDir = resolve(__dirname, 'dist/client');
    mkdirSync(outDir, { recursive: true });
    writeFileSync(
      resolve(outDir, 'version.json'),
      `${JSON.stringify({ version: buildId, gitSha, builtAt }, null, 2)}\n`,
      'utf8',
    );
  },
  configureServer(server: {
    middlewares: {
      use: (
        path: string,
        handler: (
          req: unknown,
          res: { setHeader: (k: string, v: string) => void; end: (s: string) => void },
        ) => void,
      ) => void;
    };
  }) {
    server.middlewares.use('/version.json', (_req, res) => {
      const existingPath = resolve(__dirname, 'dist/client/version.json');
      const payload = existsSync(existingPath)
        ? readFileSync(existingPath, 'utf8')
        : JSON.stringify({ version: buildId, gitSha, builtAt });
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(payload);
    });
  },
};

export default defineConfig({
  plugins: [react(), tailwindcss(), versionManifestPlugin],
  define: {
    __APP_BUILD_ID__: JSON.stringify(buildId),
    __APP_GIT_SHA__: JSON.stringify(gitSha),
    __APP_BUILT_AT__: JSON.stringify(builtAt),
  },
  resolve: {
    alias: {
      '@shared': resolve(__dirname, 'src/shared'),
      '@client': resolve(__dirname, 'src/client'),
    },
  },
  build: {
    outDir: 'dist/client',
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          vendor: ['react', 'react-dom', 'react-router-dom'],
          storage: ['dexie', 'zod'],
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: true,
      },
    },
  },
});
