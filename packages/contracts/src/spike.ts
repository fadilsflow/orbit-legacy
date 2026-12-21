import { z } from 'zod';
import { terminalId } from './ade';

export const terminalConnect = 'spike:terminal-connect';
export const terminalPort = 'spike:terminal-port';
export const chunkLimit = 8_192;

export const terminalCommand = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('input'),
    data: z.string().min(1).max(chunkLimit),
  }),
  z.strictObject({
    type: z.literal('resize'),
    cols: z.number().int().min(2).max(500),
    rows: z.number().int().min(1).max(300),
  }),
  z.strictObject({ type: z.literal('ack'), id: z.number().int().positive() }),
]);
export type TerminalCommand = z.infer<typeof terminalCommand>;

export const terminalEvent = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('ready'),
    runtimePid: z.number().int().positive(),
    shellPid: z.number().int().positive(),
    launches: z.number().int().positive(),
    sqlite: z.string().max(30),
    abi: z.string().max(10),
  }),
  z.strictObject({
    type: z.literal('data'),
    data: z.string().max(chunkLimit),
    id: z.number().int().positive(),
  }),
  z.strictObject({ type: z.literal('status'), text: z.string().max(160) }),
]);
export type TerminalEvent = z.infer<typeof terminalEvent>;

export const terminalAttach = z.strictObject({
  id: terminalId,
  token: z.number().int().positive(),
});

export interface TerminalBridge {
  connect: (id: string, receive: (event: TerminalEvent) => void) => void;
  disconnect: (id: string) => void;
  send: (id: string, command: TerminalCommand) => void;
}

export const runtimeCommand = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('attach'), id: terminalId }),
  z.strictObject({ type: z.literal('shutdown') }),
]);

export const runtimeEvent = z.enum(['ready', 'failed', 'stopped']);

export const terminalNotice = 'spike:terminal-notice';
