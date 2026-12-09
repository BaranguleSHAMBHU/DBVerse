import { app } from './app.js';
import { config, initializeMetadata } from './database/database.js';

async function start(): Promise<void> {
  await initializeMetadata();
  app.listen(config.port, '127.0.0.1', () => {
    console.log(`DBVerse API on http://127.0.0.1:${config.port}`);
  });
}

start().catch((error: Error) => {
  console.error('Start PostgreSQL first:', error.message);
  process.exit(1);
});
