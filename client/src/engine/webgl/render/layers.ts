/**
 * The 2D drawing that goes between the WebGL draws of a pane. Consecutive 2D paints share one offscreen canvas the
 * size of the pane in device pixels; when WebGL draws again, that run is uploaded and drawn at its place in the frame.
 */
import type { GlDevice, GlLayer } from '../gl/device';
import type { Region } from '../gl/driver';
import { createTarget, type Size } from '../../adapter/primitives/target';
import type { Paint } from '../../adapter/primitives/host';

export interface Surface {
  createElement(tag: 'canvas'): HTMLCanvasElement;
  context2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D | null;
}

interface Slot {
  canvas: HTMLCanvasElement;
  context: CanvasRenderingContext2D;
  layer: GlLayer;
}

export interface PaneLayers {
  /** Adds a paint to the run being collected. */
  draw(paint: Paint): void;
  /** Ends the run: whatever it drew goes on the WebGL canvas now, over what is there. */
  flush(): void;
  /** Ends the frame for this pane, letting go of the canvases it no longer needs. */
  end(): void;
}

function release(slot: Slot): void {
  slot.layer.dispose();
  slot.canvas.width = 0;
  slot.canvas.height = 0;
}

export function createLayers(surface: Surface, device: GlDevice) {
  const panes = new Map<object, Slot[]>();

  function createSlot(): Slot | null {
    const canvas = surface.createElement('canvas');
    const context = surface.context2d(canvas);
    return context ? { canvas, context, layer: device.createLayer() } : null;
  }

  return {
    /** The layers of one pane, drawn into `region` of the WebGL canvas. */
    pane(key: object, region: Region, mediaSize: Size): PaneLayers {
      let slots = panes.get(key);
      if (!slots) panes.set(key, (slots = []));
      const held = slots;
      /** The runs uploaded so far. */
      let runs = 0;
      /** The canvas of the run being collected, once cleared for it. */
      let open: Slot | null = null;
      let drawn = false;

      function start(): Slot | null {
        if (region.width <= 0 || region.height <= 0) return null;
        const slot = held[runs] ?? createSlot();
        if (!slot) return null;
        held[runs] = slot;
        const { canvas, context } = slot;
        // Assigning a size clears a canvas.
        if (canvas.width !== region.width || canvas.height !== region.height) {
          canvas.width = region.width;
          canvas.height = region.height;
        } else {
          context.setTransform(1, 0, 0, 1, 0, 0);
          context.clearRect(0, 0, region.width, region.height);
        }
        return slot;
      }

      return {
        draw(paint) {
          open ??= start();
          if (!open) return;
          paint(
            createTarget({
              context: open.context,
              x: 0,
              y: 0,
              bitmapSize: { width: region.width, height: region.height },
              mediaSize,
              used: () => void (drawn = true),
            }),
          );
        },
        flush() {
          if (!open || !drawn) return;
          open.layer.draw(open.canvas, region);
          runs++;
          open = null;
          drawn = false;
        },
        end() {
          this.flush();
          for (const slot of held.splice(runs)) release(slot);
        },
      };
    },
    /** Lets go of the panes that are gone. */
    prune(keys: readonly object[]): void {
      for (const [key, slots] of panes) {
        if (keys.includes(key)) continue;
        slots.forEach(release);
        panes.delete(key);
      }
    },
  };
}
