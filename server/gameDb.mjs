import fs from 'node:fs';
import path from 'node:path';

/**
 * Friends, match history, achievements and reports. SQLite is part of Node, so this adds no
 * service and no dependency. It is a file of its own beside the account file: the account file
 * keeps its format, and an older version of the server simply ignores this one.
 *
 * Migrations only ever add. Append new ones; never edit one that has been released.
 */
export const MIGRATIONS = [
  `
  CREATE TABLE friends (
    user_id TEXT NOT NULL, friend_id TEXT NOT NULL, since INTEGER NOT NULL,
    PRIMARY KEY (user_id, friend_id)
  ) WITHOUT ROWID;
  CREATE TABLE friend_requests (
    from_id TEXT NOT NULL, to_id TEXT NOT NULL, at INTEGER NOT NULL,
    PRIMARY KEY (from_id, to_id)
  ) WITHOUT ROWID;
  CREATE INDEX friend_requests_to ON friend_requests (to_id, at);
  CREATE TABLE blocks (
    user_id TEXT NOT NULL, blocked_id TEXT NOT NULL, at INTEGER NOT NULL,
    PRIMARY KEY (user_id, blocked_id)
  ) WITHOUT ROWID;
  CREATE TABLE matches (
    match_id TEXT PRIMARY KEY, room_name TEXT NOT NULL, mode TEXT NOT NULL,
    started_at INTEGER NOT NULL, ended_at INTEGER NOT NULL, player_count INTEGER NOT NULL,
    winner TEXT NOT NULL, reason TEXT NOT NULL, mvp_name TEXT, nights INTEGER NOT NULL, log TEXT NOT NULL
  ) WITHOUT ROWID;
  CREATE TABLE match_players (
    match_id TEXT NOT NULL REFERENCES matches (match_id), user_id TEXT NOT NULL,
    place INTEGER NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL,
    won INTEGER NOT NULL, mvp INTEGER NOT NULL, alive INTEGER NOT NULL, chief INTEGER NOT NULL, score INTEGER NOT NULL,
    highlights TEXT NOT NULL, ended_at INTEGER NOT NULL, play_ms INTEGER NOT NULL,
    wolf_finds INTEGER NOT NULL, witch_saves INTEGER NOT NULL, guard_blocks INTEGER NOT NULL, correct_votes INTEGER NOT NULL,
    PRIMARY KEY (match_id, user_id)
  ) WITHOUT ROWID;
  CREATE INDEX match_players_user ON match_players (user_id, ended_at DESC, match_id DESC);
  CREATE TABLE achievements (
    user_id TEXT NOT NULL, achievement_id TEXT NOT NULL, at INTEGER NOT NULL, seen INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, achievement_id)
  ) WITHOUT ROWID;
  CREATE TABLE titles (user_id TEXT PRIMARY KEY, achievement_id TEXT NOT NULL) WITHOUT ROWID;
  CREATE TABLE reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT, reporter_id TEXT NOT NULL, target_id TEXT NOT NULL,
    reason TEXT NOT NULL, note TEXT NOT NULL, room TEXT, at INTEGER NOT NULL, done_at INTEGER, done_by TEXT
  );
  CREATE INDEX reports_open ON reports (done_at, at);
  CREATE INDEX reports_pair ON reports (reporter_id, target_id, at);
  `,
];

export class GameDb {
  /** @param {string | null} file null keeps everything in memory (unit tests) */
  constructor(file) {
    const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
    if (file) fs.mkdirSync(path.dirname(file), { recursive: true });
    this.db = new DatabaseSync(file ?? ':memory:');
    this.db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 2000; PRAGMA cache_size = -4096;');
    this.statements = new Map();
    this.migrate();
  }

  migrate() {
    const { user_version: at } = this.db.prepare('PRAGMA user_version').get();
    for (let v = at; v < MIGRATIONS.length; v += 1) {
      this.transaction(() => {
        this.db.exec(MIGRATIONS[v]);
        this.db.exec(`PRAGMA user_version = ${v + 1}`);
      });
    }
  }

  transaction(work) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const out = work();
      this.db.exec('COMMIT');
      return out;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  statement(sql) {
    let s = this.statements.get(sql);
    if (!s) {
      s = this.db.prepare(sql);
      this.statements.set(sql, s);
    }
    return s;
  }

  get(sql, ...args) {
    return this.statement(sql).get(...args);
  }

  all(sql, ...args) {
    return this.statement(sql).all(...args);
  }

  /** Runs a change and returns how many rows it touched. */
  run(sql, ...args) {
    return Number(this.statement(sql).run(...args).changes);
  }

  close() {
    this.statements.clear();
    this.db.close();
  }
}
