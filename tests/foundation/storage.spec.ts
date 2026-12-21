import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import Database from 'better-sqlite3';
import { openLocalStore } from '../../packages/local-storage/src/index';

test('migrates an existing spike database and persists validated preferences', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'orbit-migration-'));
  const filename = join(directory, 'spike.sqlite3');
  try {
    const old = new Database(filename);
    try {
      old.exec(
        'CREATE TABLE spike_launch (id INTEGER PRIMARY KEY CHECK (id = 1), launches INTEGER NOT NULL); INSERT INTO spike_launch VALUES (1, 4);',
      );
    } finally {
      old.close();
    }
    const store = openLocalStore(filename);
    try {
      expect(store.recordLaunch()).toMatchObject({ launches: 5 });
      expect(store.readPreferences()).toEqual({
        theme: 'system',
        reduceMotion: false,
      });
      expect(
        store.updatePreferences.immediate({ key: 'theme', value: 'dark' }),
      ).toEqual({
        theme: 'dark',
        reduceMotion: false,
      });
      store.updatePreferences.immediate({ key: 'reduceMotion', value: true });
    } finally {
      store.close();
    }
    const reopened = openLocalStore(filename);
    try {
      expect(reopened.readPreferences()).toEqual({
        theme: 'dark',
        reduceMotion: true,
      });
      expect(reopened.recordLaunch()).toMatchObject({ launches: 6 });
    } finally {
      reopened.close();
    }
    const database = new Database(filename);
    try {
      expect(database.pragma('user_version', { simple: true })).toBe(4);
      expect(database.pragma('journal_mode', { simple: true })).toBe('wal');
      expect(() =>
        database.exec("UPDATE local_preferences SET theme = 'invalid'"),
      ).toThrow();
      database.pragma('user_version = 999');
    } finally {
      database.close();
    }
    expect(() => openLocalStore(filename)).toThrow(
      'Unsupported local database version',
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
