import { z } from 'zod';

export const foundationChannel = 'orbit:foundation';
export const theme = z.enum(['system', 'light', 'dark']);
export type Theme = z.infer<typeof theme>;
export const preferences = z.strictObject({ theme, reduceMotion: z.boolean() });
export type Preferences = z.infer<typeof preferences>;
export const defaultPreferences: Preferences = {
  theme: 'system',
  reduceMotion: false,
};

export const preferenceChange = z.discriminatedUnion('key', [
  z.strictObject({ key: z.literal('theme'), value: theme }),
  z.strictObject({ key: z.literal('reduceMotion'), value: z.boolean() }),
]);
export type PreferenceChange = z.infer<typeof preferenceChange>;

export const projectId = z.uuid();
export const project = z.strictObject({
  id: projectId,
  name: z.string().min(1).max(1_024),
  path: z.string().min(1).max(4_096),
});
export type Project = z.infer<typeof project>;

export const preferencesRead = z.strictObject({
  operation: z.literal('preferences.read'),
});
export const preferencesUpdate = z.strictObject({
  operation: z.literal('preferences.update'),
  change: preferenceChange,
});
export const foundationRequest = z.discriminatedUnion('operation', [
  preferencesRead,
  preferencesUpdate,
  z.strictObject({ operation: z.literal('project.choose') }),
  z.strictObject({ operation: z.literal('project.reveal'), projectId }),
]);
export type FoundationRequest = z.infer<typeof foundationRequest>;

export const failure = z.strictObject({
  ok: z.literal(false),
  message: z.string().min(1).max(160),
});
export type Failure = z.infer<typeof failure>;

export const preferencesReply = z.discriminatedUnion('ok', [
  z.strictObject({ ok: z.literal(true), value: preferences }),
  failure,
]);
export type PreferencesReply = z.infer<typeof preferencesReply>;

export const projectReply = z.discriminatedUnion('ok', [
  z.strictObject({ ok: z.literal(true), value: project.nullable() }),
  failure,
]);
export const revealReply = z.discriminatedUnion('ok', [
  z.strictObject({ ok: z.literal(true) }),
  failure,
]);

export const runtimePreferencesRequest = z.strictObject({
  type: z.literal('preferences'),
  id: z.number().int().positive(),
  request: z.discriminatedUnion('operation', [
    preferencesRead,
    preferencesUpdate,
  ]),
});
export type RuntimePreferencesRequest = z.infer<
  typeof runtimePreferencesRequest
>;
export const runtimePreferencesResponse = z.strictObject({
  type: z.literal('preferences'),
  id: z.number().int().positive(),
  reply: preferencesReply,
});

export interface FoundationBridge {
  readPreferences(): Promise<Preferences>;
  updatePreferences(change: PreferenceChange): Promise<Preferences>;
  chooseProject(): Promise<Project | null>;
  revealProject(id: string): Promise<void>;
}
