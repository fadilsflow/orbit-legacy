import {
  defaultPreferences,
  type PreferenceChange,
  type Preferences,
  theme,
} from '@orbit/contracts';
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from '@orbit/ui/components/ui/alert';
import { Button } from '@orbit/ui/components/ui/button';
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from '@orbit/ui/components/ui/field';
import { Kbd, KbdGroup } from '@orbit/ui/components/ui/kbd';
import {
  NativeSelect,
  NativeSelectOption,
} from '@orbit/ui/components/ui/native-select';
import { Separator } from '@orbit/ui/components/ui/separator';
import { Skeleton } from '@orbit/ui/components/ui/skeleton';
import { Switch } from '@orbit/ui/components/ui/switch';
import { CircleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';

export interface PreferencesAdapter {
  readPreferences(): Promise<Preferences>;
  updatePreferences(change: PreferenceChange): Promise<Preferences>;
}

export function usePreferences(adapter: PreferencesAdapter) {
  const [value, setValue] = useState(defaultPreferences);
  const [pending, setPending] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: Retrying reruns the same read with the same adapter.
  useEffect(() => {
    let current = true;
    setPending(true);
    setError('');
    void adapter
      .readPreferences()
      .then(
        (stored) => {
          if (current) setValue(stored);
        },
        () => {
          if (current) setError('Could not load preferences.');
        },
      )
      .finally(() => {
        if (current) setPending(false);
      });
    return () => {
      current = false;
    };
  }, [adapter, attempt]);

  useEffect(() => {
    const system = matchMedia('(prefers-color-scheme: dark)');
    const root = document.documentElement;
    function applyTheme() {
      root.classList.toggle(
        'dark',
        value.theme === 'dark' || (value.theme === 'system' && system.matches),
      );
    }
    applyTheme();
    root.dataset.reduceMotion = String(value.reduceMotion);
    system.addEventListener('change', applyTheme);
    return () => system.removeEventListener('change', applyTheme);
  }, [value]);

  async function update(change: PreferenceChange) {
    setPending(true);
    setError('');
    try {
      setValue(await adapter.updatePreferences(change));
    } catch {
      setError(
        'Could not save the change. The previous preference is still active.',
      );
    } finally {
      setPending(false);
    }
  }

  return {
    value,
    pending,
    error,
    update,
    retry: () => setAttempt((count) => count + 1),
  };
}

export function Appearance({
  state,
  platform,
}: {
  state: ReturnType<typeof usePreferences>;
  platform: 'desktop' | 'web';
}) {
  return (
    <div className="mx-auto w-full max-w-[46rem] px-5 py-8 md:px-10">
      <p className="mb-5 text-sm text-muted-foreground">
        {platform === 'desktop'
          ? 'Preferences are stored on this device.'
          : 'Preferences are stored in this browser.'}
      </p>
      {state.error && (
        <Alert variant="destructive" className="mb-4">
          <CircleAlert aria-hidden="true" />
          <AlertTitle>Preferences unavailable</AlertTitle>
          <AlertDescription>
            {state.error}
            <Button variant="outline" size="sm" onClick={state.retry}>
              Retry
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {state.pending && (
        <div role="status" className="mb-3">
          <span className="sr-only">Loading preferences</span>
          <Skeleton className="h-1 w-full" />
        </div>
      )}
      <FieldGroup
        className="gap-0 overflow-hidden rounded-xl border bg-card"
        aria-label="Appearance preferences"
      >
        <Field orientation="responsive" className="gap-3 px-4 py-4">
          <FieldContent>
            <FieldLabel htmlFor="orbit-theme">Theme</FieldLabel>
            <FieldDescription id="orbit-theme-description">
              Choose an appearance or follow the system.
            </FieldDescription>
          </FieldContent>
          <NativeSelect
            id="orbit-theme"
            aria-describedby="orbit-theme-description"
            value={state.value.theme}
            disabled={state.pending}
            onChange={(event) =>
              void state.update({
                key: 'theme',
                value: theme.parse(event.currentTarget.value),
              })
            }
          >
            <NativeSelectOption value="system">System</NativeSelectOption>
            <NativeSelectOption value="light">Light</NativeSelectOption>
            <NativeSelectOption value="dark">Dark</NativeSelectOption>
          </NativeSelect>
        </Field>
        <Separator />
        <Field orientation="horizontal" className="gap-3 px-4 py-4">
          <FieldContent>
            <FieldLabel htmlFor="orbit-motion">Reduce motion</FieldLabel>
            <FieldDescription id="orbit-motion-description">
              Minimize interface transitions and animations.
            </FieldDescription>
          </FieldContent>
          <Switch
            id="orbit-motion"
            aria-describedby="orbit-motion-description"
            checked={state.value.reduceMotion}
            disabled={state.pending}
            onCheckedChange={(value) =>
              void state.update({ key: 'reduceMotion', value })
            }
          />
        </Field>
      </FieldGroup>
    </div>
  );
}

export function Shortcuts() {
  return (
    <div className="mx-auto w-full max-w-[46rem] px-5 py-8 md:px-10">
      <dl className="divide-y rounded-xl border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4">
          <dt className="text-sm font-medium">Toggle the sidebar</dt>
          <dd>
            <KbdGroup aria-label="Command or Control plus B">
              <Kbd>⌘</Kbd>
              <span className="text-xs text-muted-foreground">/</span>
              <Kbd>Ctrl</Kbd>
              <Kbd>B</Kbd>
            </KbdGroup>
          </dd>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4">
          <dt className="text-sm font-medium">Return from settings</dt>
          <dd>
            <Kbd>Esc</Kbd>
          </dd>
        </div>
      </dl>
    </div>
  );
}
