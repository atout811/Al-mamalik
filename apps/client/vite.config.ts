import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { gameFilesPlugin } from './gameFilesPlugin.ts';

export default defineConfig(({ command, mode, isPreview }) => {
  const playtest = mode === 'playtest';
  if (
    playtest &&
    (command !== 'serve' ||
      isPreview ||
      process.env.PLAYTEST !== '1' ||
      process.env.NODE_ENV === 'production')
  ) {
    throw new Error('The playtest client requires PLAYTEST=1 and the Vite development server');
  }
  return {
    plugins: [react(), gameFilesPlugin()],
    envDir: playtest ? false : '../..',
    ...(playtest ? { cacheDir: `../../${process.env.PLAYTEST_DIR ?? '.playtest'}/vite` } : {}),
    define: { 'import.meta.env.PLAYTEST': JSON.stringify(playtest ? '1' : '0') },
    server: {
      ...(playtest
        ? { host: '127.0.0.1', port: Number(process.env.PLAYTEST_CLIENT_PORT ?? 5180), strictPort: true }
        : {}),
      proxy: {
        '/api': {
          target: playtest
            ? `http://127.0.0.1:${process.env.PLAYTEST_API_PORT ?? 3100}`
            : 'http://localhost:3000',
          rewrite: (path) => path.replace(/^\/api/, ''),
        },
      },
    },
  };
});
