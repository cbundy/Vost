/**
 * Who changed which setting: the settings route and the MCP tools report every saved change here, and
 * `GET /api/settings/events` streams them to the open pages, so a page re-reads what another wrote.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';

export interface SettingChange {
  name: string;
  /** The `x-vost-writer` id of the page that wrote, so it can ignore its own echo; null for anyone else. */
  writer: string | null;
}

export interface ChangeListener {
  onChange(change: SettingChange): void;
  /** The server is shutting down. */
  onEnd(): void;
}

export interface SettingsChanges {
  emit(name: string, writer: string | null): void;
  subscribe(listener: ChangeListener): () => void;
  /** Ends every stream, so the server can close. */
  close(): void;
}

export function createSettingsChanges(): SettingsChanges {
  const listeners = new Set<ChangeListener>();
  return {
    emit(name, writer) {
      for (const l of [...listeners]) l.onChange({ name, writer });
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    close() {
      for (const l of [...listeners]) l.onEnd();
    },
  };
}

const WRITER = /^[A-Za-z0-9_-]{1,64}$/;

/** The writer id a request names, or null when it names none or an odd one. */
export function writerOf(req: IncomingMessage): string | null {
  const id = req.headers['x-vost-writer'];
  return typeof id === 'string' && WRITER.test(id) ? id : null;
}

/** Answers with the SSE stream of changes until the client goes away. */
export function streamChanges(res: ServerResponse, changes: SettingsChanges, heartbeatMs: number): void {
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no', connection: 'keep-alive' });
  res.flushHeaders();
  const write = (chunk: string): void => {
    if (!res.writableEnded && !res.destroyed) res.write(chunk);
  };
  const off = changes.subscribe({ onChange: (c) => write(`event: changed\ndata: ${JSON.stringify(c)}\n\n`), onEnd: () => res.end() });
  const heartbeat = setInterval(() => write(': ping\n\n'), heartbeatMs);
  res.on('close', () => {
    clearInterval(heartbeat);
    off();
  });
}
