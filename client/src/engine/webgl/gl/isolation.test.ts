import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ENGINE = path.resolve(import.meta.dirname, '..');
const CONTEXT = /WebGLRenderingContext|WebGL2RenderingContext|getContext\(/;

const sources = (readdirSync(ENGINE, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f));
const touching = sources.filter((f) => CONTEXT.test(readFileSync(path.join(ENGINE, f), 'utf8')));

describe('the GL wrapper', () => {
  it('is the only code that touches a WebGL context', () => {
    expect(touching.filter((f) => !f.startsWith(`gl${path.sep}`))).toEqual([]);
  });

  it('is found by the search that guards it', () => {
    expect(touching).toContain(path.join('gl', 'canvas2d.ts'));
    expect(touching).toContain(path.join('gl', 'createDevice.ts'));
    expect(touching).toContain(path.join('gl', 'webglDriver.ts'));
    expect(sources).toContain(path.join('render', 'syncedMesh.ts'));
  });
});
