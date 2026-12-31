import type { GlDevice } from '../gl/device';
import type { Region } from '../gl/driver';
import { VERTEX_FLOATS } from '../gl/format';

/** Room kept beyond the data, so that appended bars fit without a new buffer. */
const spareVertices = (vertices: number) => Math.max(600, Math.ceil(vertices / 4));

export interface SyncedMesh {
  /** Brings the buffer up to `data`, uploading as little as it can. */
  set(data: Float32Array): void;
  draw(region: Region): void;
  dispose(): void;
}

/** The first and past-the-last float of `next` that differ from `previous`, on whole vertices; null when none does. */
function changed(previous: Float32Array, next: Float32Array): [number, number] | null {
  let from = 0;
  while (from < next.length && previous[from] === next[from]) from++;
  if (from === next.length) return null;
  let to = next.length;
  while (to > from && previous[to - 1] === next[to - 1]) to--;
  return [from - (from % VERTEX_FLOATS), Math.ceil(to / VERTEX_FLOATS) * VERTEX_FLOATS];
}

/**
 * Decides between reuse, a partial upload and a rebuild from what actually changed. A change to the last bar or an
 * appended one is a short stretch at the end; a moved visible range or scale changes most of the mesh.
 */
export function syncedMesh(device: GlDevice): SyncedMesh {
  const mesh = device.createMesh();
  return {
    set(data) {
      const vertices = data.length / VERTEX_FLOATS;
      const range = changed(mesh.data, data);
      if (!range) return mesh.keep(data);
      const [from, to] = range;
      const fits = vertices <= mesh.capacity;
      if (fits && (to - from) * 2 <= data.length) mesh.patch(data, from, to);
      else mesh.allocate(data, vertices + spareVertices(vertices));
    },
    draw: (region) => mesh.draw(region),
    dispose: () => mesh.dispose(),
  };
}
