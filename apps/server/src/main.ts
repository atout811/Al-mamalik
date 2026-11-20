import { buildApp } from './app.ts';

const port = Number(process.env['PORT'] ?? 3000);
const app = buildApp();

app.listen({ port, host: '0.0.0.0' }).catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
