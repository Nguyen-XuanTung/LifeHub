import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

function readBuildVersion(): string {
  if (process.env['LIFEHUB_BUILD_ID']?.trim()) {
    return process.env['LIFEHUB_BUILD_ID'].trim();
  }
  const versionPath = resolve(__dirname, 'dist/client/version.json');
  if (existsSync(versionPath)) {
    try {
      const parsed = JSON.parse(readFileSync(versionPath, 'utf8')) as { version?: string };
      if (parsed.version) return parsed.version;
    } catch {
      // Fallback below
    }
  }
  return `dev-${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12)}`;
}

const buildId = readBuildVersion();

export default defineConfig({
  define: {
    __APP_BUILD_ID__: JSON.stringify(buildId),
  },
  resolve: {
    alias: {
      '@shared': resolve(__dirname, 'src/shared'),
      '@client': resolve(__dirname, 'src/client'),
    },
  },
  build: {
    outDir: 'dist/client',
    emptyOutDir: false,
    lib: {
      entry: resolve(__dirname, 'src/client/sw.ts'),
      formats: ['es'],
      fileName: () => 'sw.js',
    },
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
      },
    },
  },
});
