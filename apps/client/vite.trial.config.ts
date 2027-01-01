/** Builds one trial page alone (`TRIAL=turns`, `den`, `storm` or `rukh`) into `dist/<name>`, to be opened from any folder. */
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const name = ['den', 'storm', 'rukh'].find((t) => t === process.env.TRIAL) ?? 'turns';

export default defineConfig({
  base: './',
  envDir: false,
  publicDir: false,
  plugins: [
    react(),
    {
      name: 'files-beside-the-page',
      enforce: 'pre',
      resolveId: (id) =>
        id.endsWith('/supabase.ts')
          ? fileURLToPath(new URL('./src/beast/turns/noSupabase.ts', import.meta.url))
          : null,
      transform(code, id) {
        // The built style sheet lies in `code/`, one folder down.
        if (id.endsWith('styles.css')) return code.replace(/url\((['"]?)\/assets\//g, 'url($1../assets/');
        if (!/apps\/client\/src\/.*\.tsx?$/.test(id.replaceAll('\\', '/'))) return null;
        const here = "new URL('.', document.baseURI).href.replace(/\\/$/, '')";
        return (
          code
            .replaceAll('${location.origin}', '')
            // The page carries the sounds as mp3, which every phone plays.
            .replaceAll('.ogg`', '.mp3`')
            .replace(/'(\/assets\/[^'\n]*)'/g, `(${here} + '$1')`)
            .replace(/`\/assets\//g, `\`\${${here}}/assets/`)
        );
      },
    },
  ],
  build: { outDir: `dist/${name}`, assetsDir: 'code', rollupOptions: { input: `${name}.html` } },
});
