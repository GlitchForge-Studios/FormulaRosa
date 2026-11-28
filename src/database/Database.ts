import { DatabaseSync } from 'node:sqlite';

const db = new DatabaseSync('./data/f2_results.db');

db.exec('PRAGMA foreign_keys = ON');
db.exec('PRAGMA journal_mode = WAL');

export default db;