import type { GlDevice } from '../gl/device';
import type { Region } from '../gl/driver';
import { syncedMesh } from './syncedMesh';

/** One drawn thing: its geometry inputs go in, and its buffers live as long as it does. */
export interface Renderer<Input> {
  update(input: Input): void;
  /** Draws into the pane's rectangle of the canvas, in device pixels. */
  draw(region: Region): void;
  dispose(): void;
}

/** `build` returns the layers from bottom to top, always the same number of them. */
export function createRenderer<Input>(device: GlDevice, layers: number, build: (input: Input) => Float32Array[]): Renderer<Input> {
  const meshes = Array.from({ length: layers }, () => syncedMesh(device));
  return {
    update(input) {
      build(input).forEach((data, i) => meshes[i].set(data));
    },
    draw(region) {
      for (const mesh of meshes) mesh.draw(region);
    },
    dispose() {
      for (const mesh of meshes) mesh.dispose();
    },
  };
}
