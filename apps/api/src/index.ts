import { createApp } from './app.js';
import { config } from './config.js';
import { initSchema, waitForDb } from './db.js';

async function main(): Promise<void> {
  await waitForDb();
  await initSchema();
  const app = createApp();
  app.listen(config.PORT, () => {
    // eslint-disable-next-line no-console
    console.log(`API listening on :${config.PORT}`);
  });
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('Fatal startup error:', err);
  process.exit(1);
});
