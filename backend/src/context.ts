import type { Config } from './config.js';
import type { Db } from './db.js';
import type { StorageAdapter } from './storage/index.js';

export interface AppContext {
  config: Config;
  db: Db;
  storage: StorageAdapter;
}
