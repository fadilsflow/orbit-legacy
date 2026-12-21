import { type PreferenceChange, preferences } from '@orbit/contracts';
import Database from 'better-sqlite3';
import { workspaceStore } from './workspace';

const migrations = [
  `CREATE TABLE IF NOT EXISTS spike_launch (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    launches INTEGER NOT NULL
  );`,
  `CREATE TABLE local_preferences (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    theme TEXT NOT NULL CHECK (theme IN ('system', 'light', 'dark')),
    reduce_motion INTEGER NOT NULL CHECK (reduce_motion IN (0, 1))
  ) STRICT;
  INSERT INTO local_preferences VALUES (1, 'system', 0);`,
  `CREATE TABLE local_projects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    path TEXT NOT NULL UNIQUE,
    notes TEXT NOT NULL DEFAULT '',
    next_action TEXT NOT NULL DEFAULT ''
  ) STRICT;
  CREATE TABLE local_provider_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    model TEXT NOT NULL,
    mode TEXT NOT NULL CHECK (mode IN ('read-only', 'workspace-write'))
  ) STRICT;
  INSERT INTO local_provider_settings VALUES (1, '', 'read-only');
  CREATE TABLE local_sessions (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES local_projects(id),
    title TEXT NOT NULL,
    model TEXT NOT NULL,
    mode TEXT NOT NULL CHECK (mode IN ('read-only', 'workspace-write')),
    thread_id TEXT,
    archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
    updated_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX local_sessions_project_updated ON local_sessions(project_id, updated_at);
  CREATE TABLE local_messages (
    id INTEGER PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES local_sessions(id),
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    text TEXT NOT NULL
  ) STRICT;
  CREATE INDEX local_messages_session_order ON local_messages(session_id, id);`,
  `CREATE TABLE local_terminal_history (
    id TEXT PRIMARY KEY,
    project_id TEXT REFERENCES local_projects(id),
    name TEXT NOT NULL,
    started_at INTEGER NOT NULL,
    ended_at INTEGER,
    text TEXT NOT NULL DEFAULT '',
    truncated INTEGER NOT NULL DEFAULT 0 CHECK (truncated IN (0, 1))
  ) STRICT;
  CREATE INDEX local_terminal_history_started ON local_terminal_history(started_at);`,
];

function migrate(db: Database.Database) {
  db.transaction(() => {
    const version = db.pragma('user_version', { simple: true });
    if (
      typeof version !== 'number' ||
      !Number.isInteger(version) ||
      version < 0 ||
      version > migrations.length
    ) {
      throw new Error('Unsupported local database version');
    }
    for (const [index, sql] of migrations.entries()) {
      if (index < version) continue;
      db.exec(sql);
      db.pragma(`user_version = ${index + 1}`);
    }
  }).immediate();
}

export function openLocalStore(path: string) {
  const db = new Database(path);
  try {
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    migrate(db);
    const selectPreferences = db.prepare(
      'SELECT theme, reduce_motion AS reduceMotion FROM local_preferences WHERE id = 1',
    );
    const updateTheme = db.prepare(
      'UPDATE local_preferences SET theme = ? WHERE id = 1',
    );
    const updateMotion = db.prepare(
      'UPDATE local_preferences SET reduce_motion = ? WHERE id = 1',
    );
    function readPreferences() {
      const row = selectPreferences.get() as
        | { theme: unknown; reduceMotion: unknown }
        | undefined;
      return preferences.parse(
        row && {
          theme: row.theme,
          reduceMotion:
            row.reduceMotion === 1
              ? true
              : row.reduceMotion === 0
                ? false
                : row.reduceMotion,
        },
      );
    }

    return {
      recordLaunch: db.transaction(() => {
        db.prepare(
          'INSERT INTO spike_launch VALUES (1, 1) ON CONFLICT(id) DO UPDATE SET launches = launches + 1',
        ).run();
        return db
          .prepare(
            'SELECT launches, sqlite_version() AS sqlite FROM spike_launch',
          )
          .get();
      }),
      workspace: workspaceStore(db),
      readPreferences,
      updatePreferences: db.transaction((change: PreferenceChange) => {
        switch (change.key) {
          case 'theme':
            updateTheme.run(change.value);
            break;
          case 'reduceMotion':
            updateMotion.run(Number(change.value));
            break;
        }
        return readPreferences();
      }),
      close: () => db.close(),
    };
  } catch (error) {
    db.close();
    throw error;
  }
}

export type { WorkspaceStore } from './workspace';
