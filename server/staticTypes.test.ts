import { describe, expect, it } from 'vitest';
import { MIME, TEXT_TYPES } from './staticTypes.ts';

describe('static content types', () => {
  it('sends MP3 files as audio', () => {
    expect(MIME['.mp3']).toBe('audio/mpeg');
    expect(TEXT_TYPES.has('.mp3')).toBe(false);
  });

  it('keeps the other types', () => {
    const { '.mp3': _mp3, ...others } = MIME;
    expect(others).toEqual({
      '.html': 'text/html; charset=utf-8',
      '.js': 'text/javascript; charset=utf-8',
      '.mjs': 'text/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
      '.svg': 'image/svg+xml',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.gif': 'image/gif',
      '.ico': 'image/x-icon',
      '.woff': 'font/woff',
      '.woff2': 'font/woff2',
      '.txt': 'text/plain; charset=utf-8',
      '.csv': 'text/csv; charset=utf-8',
      '.map': 'application/json; charset=utf-8',
      '.wasm': 'application/wasm',
    });
    expect([...TEXT_TYPES].sort()).toEqual(['.css', '.csv', '.html', '.js', '.json', '.map', '.mjs', '.svg', '.txt']);
  });
});
