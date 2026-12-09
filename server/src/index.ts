import { app } from './app.js';
import { config, initializeMetadata } from './database/database.js';
import { initializeAuth } from './services/authService.js';

async function start() {
  await initializeMetadata();
  await initializeAuth();
  const host = process.env.HOST ?? '127.0.0.1';
  app.listen(config.port, host, () =>
    console.log(`DBVerse API listening on ${host}:${config.port}`)
  );
}
start().catch((error: Error) => {
  console.error('DBVerse startup failed:', error.message);
  process.exit(1);
});
