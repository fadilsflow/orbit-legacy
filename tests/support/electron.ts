import { _electron as electron } from '@playwright/test';

export async function launchDesktop(profile: string) {
  const packaged = process.env.ORBIT_SPIKE_EXECUTABLE;
  const profileArg = `--user-data-dir=${profile}`;
  return electron.launch({
    executablePath: packaged,
    args: packaged ? [profileArg] : ['.', profileArg],
  });
}
