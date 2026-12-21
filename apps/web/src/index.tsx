import { type PreferencesAdapter, WorkspaceShell } from '@orbit/app';
import { defaultPreferences, preferences } from '@orbit/contracts';
import '@orbit/ui/globals.css';
import { createRoot } from 'react-dom/client';

const storageKey = 'orbit.preferences';

function readStoredPreferences() {
  const stored = localStorage.getItem(storageKey);
  return stored === null
    ? defaultPreferences
    : preferences.parse(JSON.parse(stored));
}

const adapter: PreferencesAdapter = {
  async readPreferences() {
    return readStoredPreferences();
  },
  async updatePreferences(change) {
    const updated = preferences.parse({
      ...readStoredPreferences(),
      [change.key]: change.value,
    });
    localStorage.setItem(storageKey, JSON.stringify(updated));
    return updated;
  },
};

const root = document.getElementById('root');
if (!root) throw new Error('Missing Orbit renderer mount');
createRoot(root).render(
  <WorkspaceShell platform="web" preferences={adapter} />,
);
