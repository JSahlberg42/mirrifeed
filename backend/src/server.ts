import fs from 'node:fs/promises';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createPool } from './db.js';
import { createStorage } from './storage/index.js';

async function main() {
  const config = loadConfig();
  const db = createPool(config);
  const storage = createStorage(config);
  if (config.storageDriver === 'local') {
    await fs.mkdir(config.uploadDir, { recursive: true });
  }

  const app = createApp({ config, db, storage });
  const server = app.listen(config.port, config.host, () => {
    const addr = server.address();
    let location = 'configured address';
    if (typeof addr === 'string') {
      location = addr;
    } else if (addr) {
      const host = addr.family === 'IPv6' ? `[${addr.address}]` : addr.address;
      location = `http://${host}:${addr.port}`;
    }
    const mode =
      config.env === 'production'
        ? 'production'
        : config.env === 'test'
          ? 'test'
          : 'development';
    console.log(`mirriFeed API listening on ${location} (${mode})`);
  });

  const shutdown = (signal: string) => {
    console.log(`${signal} received, shutting down`);
    server.close(() => {
      db.end().finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((_err) => {
  console.error('Application failed to start due to configuration or initialization error.');
  process.exit(1);
});
