import { createServer } from 'vite';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

if (process.env.NODE_ENV === 'production') throw new Error('Playtest requires a development process');
process.env.PLAYTEST = '1';
const server = await createServer({
  mode: 'playtest',
  configLoader: 'runner',
  ...(process.platform === 'win32' && {
    optimizeDeps: {
      esbuildOptions: {
        plugins: [
          {
            // Node resolves these files without esbuild enumerating protected Windows parent folders.
            name: 'playtest-relative-dependencies',
            setup(build) {
              build.onResolve({ filter: /^\.\.?\// }, ({ path, importer }) => {
                if (!importer) return;
                try {
                  return { path: createRequire(pathToFileURL(importer)).resolve(path) };
                } catch {
                  return;
                }
              });
            },
          },
        ],
      },
    },
  }),
});
await server.listen();
server.printUrls();
