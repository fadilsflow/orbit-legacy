import { randomUUID } from 'node:crypto';
import { basename } from 'node:path';
import { type Project, project } from '@orbit/contracts';
import {
  type AgentSettings,
  agentMessage,
  agentSession,
  agentSettings,
  type Notes,
  type TerminalHistoryEntry,
  terminalHistory,
  terminalHistoryEntry,
} from '@orbit/contracts/ade';
import type Database from 'better-sqlite3';

interface SessionRow {
  id: string;
  projectId: string;
  title: string;
  model: string;
  mode: string;
  threadId: string | null;
  archived: number;
  updatedAt: number;
}

function fromRow(row: SessionRow) {
  return agentSession.parse({
    id: row.id,
    title: row.title,
    projectId: row.projectId,
    settings: { model: row.model, mode: row.mode },
    archived: row.archived === 1,
    updatedAt: row.updatedAt,
  });
}

export function workspaceStore(db: Database.Database) {
  const selectSession = `SELECT id, project_id AS projectId, title, model, mode,
    thread_id AS threadId, archived, updated_at AS updatedAt FROM local_sessions`;
  const getProject = (id: string) => {
    const value = db
      .prepare('SELECT id, name, path FROM local_projects WHERE id = ?')
      .get(id);
    if (!value) throw new Error('Select a registered project.');
    return project.parse(value);
  };
  const readSettings = () =>
    agentSettings.parse(
      db
        .prepare('SELECT model, mode FROM local_provider_settings WHERE id = 1')
        .get(),
    );
  const getSession = (id: string) => {
    const row = db.prepare(`${selectSession} WHERE id = ?`).get(id) as
      | SessionRow
      | undefined;
    if (!row) throw new Error('The session does not exist.');
    return { session: fromRow(row), threadId: row.threadId };
  };

  const selectTerminal =
    'SELECT id, name, project_id AS projectId, started_at AS startedAt, ended_at AS endedAt';
  const recordTerminal = db.prepare(
    'INSERT INTO local_terminal_history(id, project_id, name, started_at) VALUES (?, ?, ?, ?)',
  );
  const updateTerminal = db.prepare(
    'UPDATE local_terminal_history SET text = ?, truncated = ?, ended_at = ? WHERE id = ?',
  );
  const trimTerminals =
    db.prepare(`DELETE FROM local_terminal_history WHERE id IN (
    SELECT id FROM local_terminal_history ORDER BY (ended_at IS NULL) DESC, started_at DESC, id LIMIT -1 OFFSET 50
  )`);
  return {
    recordTerminal: db.transaction((entry: TerminalHistoryEntry) => {
      recordTerminal.run(
        entry.id,
        entry.projectId,
        entry.name,
        entry.startedAt,
      );
      trimTerminals.run();
    }),
    updateTerminal(
      id: string,
      text: string,
      truncated: boolean,
      endedAt: number | null,
    ) {
      updateTerminal.run(text, Number(truncated), endedAt, id);
    },
    terminalHistory: () =>
      terminalHistoryEntry
        .array()
        .parse(
          db
            .prepare(
              `${selectTerminal} FROM local_terminal_history ORDER BY started_at DESC, id LIMIT 50`,
            )
            .all(),
        ),
    terminalTranscript(id: string) {
      const row = db
        .prepare(
          `${selectTerminal}, text, truncated FROM local_terminal_history WHERE id = ?`,
        )
        .get(id) as Record<string, unknown> | undefined;
      if (!row)
        throw new Error('This local terminal log is no longer available.');
      return terminalHistory.parse({ ...row, truncated: row.truncated === 1 });
    },
    getProject,
    listProjects: () =>
      project
        .array()
        .parse(
          db
            .prepare(
              'SELECT id, name, path FROM local_projects ORDER BY name COLLATE NOCASE, path',
            )
            .all(),
        ),
    registerProject: db.transaction((path: string): Project => {
      const existing = db
        .prepare('SELECT id, name, path FROM local_projects WHERE path = ?')
        .get(path);
      if (existing) return project.parse(existing);
      if (db.prepare('SELECT id FROM local_projects LIMIT 1 OFFSET 31').get()) {
        throw new Error('Orbit can store up to 32 local projects.');
      }
      const entry = project.parse({
        id: randomUUID(),
        name: basename(path) || path,
        path,
      });
      db.prepare(
        'INSERT INTO local_projects (id, name, path) VALUES (?, ?, ?)',
      ).run(entry.id, entry.name, entry.path);
      return entry;
    }),
    readNotes(id: string) {
      const row = db
        .prepare(
          'SELECT notes, next_action AS next FROM local_projects WHERE id = ?',
        )
        .get(id) as Notes | undefined;
      if (!row) throw new Error('Select a registered project.');
      return row;
    },
    writeNotes(id: string, value: Notes) {
      if (
        !db
          .prepare(
            'UPDATE local_projects SET notes = ?, next_action = ? WHERE id = ?',
          )
          .run(value.notes, value.next, id).changes
      ) {
        throw new Error('Select a registered project.');
      }
      return value;
    },
    readSettings,
    writeSettings(value: AgentSettings) {
      db.prepare(
        'UPDATE local_provider_settings SET model = ?, mode = ? WHERE id = 1',
      ).run(value.model, value.mode);
      return readSettings();
    },
    getSession,
    listSessions(id: string) {
      getProject(id);
      return (
        db
          .prepare(
            `${selectSession} WHERE project_id = ? ORDER BY archived, updated_at DESC, id`,
          )
          .all(id) as SessionRow[]
      ).map(fromRow);
    },
    createSession: db.transaction((projectId: string, title: string) => {
      getProject(projectId);
      if (
        db
          .prepare(
            'SELECT id FROM local_sessions WHERE project_id = ? LIMIT 1 OFFSET 99',
          )
          .get(projectId)
      ) {
        throw new Error(
          'This folder has reached the local history limit of 100 sessions.',
        );
      }
      const id = randomUUID();
      const settings = readSettings();
      db.prepare(
        'INSERT INTO local_sessions (id, project_id, title, mode, model, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      ).run(id, projectId, title, settings.mode, settings.model, Date.now());
      return getSession(id).session;
    }),
    saveThread(id: string, threadId: string) {
      db.prepare('UPDATE local_sessions SET thread_id = ? WHERE id = ?').run(
        threadId,
        id,
      );
    },
    archiveSession(id: string, archive: boolean) {
      db.prepare(
        'UPDATE local_sessions SET archived = ?, updated_at = ? WHERE id = ?',
      ).run(Number(archive), Date.now(), id);
      return getSession(id).session;
    },
    history(id: string) {
      getSession(id);
      return agentMessage
        .array()
        .parse(
          db
            .prepare(
              'SELECT id, role, text FROM (SELECT id, role, text FROM local_messages WHERE session_id = ? ORDER BY id DESC LIMIT 100) ORDER BY id',
            )
            .all(id),
        );
    },
    append: db.transaction(
      (id: string, role: 'user' | 'assistant', text: string) => {
        db.prepare(
          'INSERT INTO local_messages (session_id, role, text) VALUES (?, ?, ?)',
        ).run(id, role, text);
        db.prepare('UPDATE local_sessions SET updated_at = ? WHERE id = ?').run(
          Date.now(),
          id,
        );
        db.prepare(`DELETE FROM local_messages WHERE session_id = ? AND id <
        (SELECT id FROM local_messages WHERE session_id = ? ORDER BY id DESC LIMIT 1 OFFSET 99)`).run(
          id,
          id,
        );
      },
    ),
  };
}

export type WorkspaceStore = ReturnType<typeof workspaceStore>;
