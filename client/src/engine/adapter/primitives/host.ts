/**
 * Runs the app's series and pane primitives as lightweight-charts 5.2.1 runs them: attaching them, collecting their
 * views by z-order, merging their autoscale room and deciding what is under the pointer. It knows nothing of any
 * engine's model or drawing code: the chart and series it hands a primitive are the public objects, and each set of
 * primitives is kept under the public object (a series or a pane) they are attached to.
 */
import type {
  AutoscaleInfo,
  CustomSeriesHitTestResult,
  IChartApi,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitiveAxisView,
  PrimitiveHoveredItem,
  PrimitivePaneViewZOrder,
  SeriesType,
  Time,
} from 'lightweight-charts';
import type { RenderTarget } from './target';

/** A series primitive, or a pane primitive, which has a part of the same members. */
export interface Primitive {
  attached?(param: never): void;
  detached?(): void;
  updateAllViews?(): void;
  paneViews?(): readonly IPrimitivePaneView[];
  priceAxisViews?(): readonly ISeriesPrimitiveAxisView[];
  timeAxisViews?(): readonly ISeriesPrimitiveAxisView[];
  priceAxisPaneViews?(): readonly IPrimitivePaneView[];
  timeAxisPaneViews?(): readonly IPrimitivePaneView[];
  autoscaleInfo?(from: never, to: never): AutoscaleInfo | null;
  hitTest?(x: number, y: number): PrimitiveHoveredItem | null;
}

/** What is under the pointer: a primitive's object, or a part of a series itself. */
export interface Hovered {
  /** The series or pane object. */
  owner: object;
  isSeries: boolean;
  itemType: string;
  externalId?: string;
  cursorStyle?: string;
  /** For a custom series' hit: what its renderer's `hitTest` gave to be drawn with. */
  hitTestData?: unknown;
  /** For a primitive's hit: the primitive, and what its `hitTest` answered. */
  primitive?: Primitive;
  data?: PrimitiveHoveredItem;
}

/** How a hit ranks against another: a point (2) beats anything else, between the rest the nearer wins. */
export interface Candidate {
  distance: number;
  priority: number;
}

export function betterHit(candidate: Candidate, best: Candidate | null): boolean {
  if (!best) return true;
  if ((candidate.priority === 2) !== (best.priority === 2)) return candidate.priority === 2;
  return candidate.distance < best.distance;
}

/** A hit a custom series' renderer answered, ranked against the other series' as the library ranks it. */
export interface CustomHit extends Candidate {
  priority: 0 | 1 | 2;
  type: 'custom';
  cursorStyle?: string;
  externalId?: string;
  hitTestData?: unknown;
}

const PRIORITY = { point: 2, range: 0, line: 1, custom: 1 } as const;

export function customHit(hit: CustomSeriesHitTestResult): CustomHit {
  return {
    distance: hit.distance,
    priority: PRIORITY[hit.type ?? 'custom'],
    type: 'custom',
    cursorStyle: hit.cursorStyle,
    externalId: hit.objectId,
    hitTestData: hit.hitTestData,
  };
}

/** A source of a pane for a hit test, with the hit test of what the engine itself draws for it. */
export interface HitSource {
  owner: object;
  isSeries: boolean;
  builtin?: () => (Candidate & { type: string } & Pick<Hovered, 'externalId' | 'cursorStyle' | 'hitTestData'>) | null;
}

/** A renderer is given these after its target, which the library's own type does not declare. */
type Draw = (target: unknown, isHovered: boolean, hitTestData: unknown) => void;

export type Pass = 'drawBackground' | 'draw';
export type Paint = (target: RenderTarget) => void;

const RANK: Record<PrimitivePaneViewZOrder, number> = { bottom: 0, normal: 1, top: 2 };

export function createPrimitiveHost(chart: () => IChartApi, requestUpdate: () => void) {
  const attached = new Map<object, Primitive[]>();
  const of = (owner: object): readonly Primitive[] => attached.get(owner) ?? [];

  function detach(owner: object, primitive: Primitive): boolean {
    const list = of(owner);
    const at = list.indexOf(primitive);
    if (at < 0) return false;
    const rest = list.filter((_, i) => i !== at);
    if (rest.length) attached.set(owner, rest);
    else attached.delete(owner);
    primitive.detached?.();
    return true;
  }

  /** The paints of the views at `zOrder` for one pass, in attach order. */
  function paints(views: readonly IPrimitivePaneView[], zOrder: PrimitivePaneViewZOrder, pass: Pass, hovered: boolean, data: unknown): Paint[] {
    const found: Paint[] = [];
    for (const view of views) {
      if ((view.zOrder?.() ?? 'normal') !== zOrder) continue;
      const renderer: IPrimitivePaneRenderer | null = view.renderer();
      const draw = renderer?.[pass] as Draw | undefined;
      if (draw) found.push((target) => draw.call(renderer, target, hovered, data));
    }
    return found;
  }

  function views(
    owner: object,
    read: (primitive: Primitive) => readonly IPrimitivePaneView[],
    zOrder: PrimitivePaneViewZOrder,
    pass: Pass,
    hovered: Hovered | null,
  ): Paint[] {
    const isHovered = hovered?.owner === owner;
    return of(owner).flatMap((primitive) => paints(read(primitive), zOrder, pass, isHovered, isHovered ? hovered!.data : undefined));
  }

  return {
    attach(owner: object, primitive: Primitive, series?: ISeriesApi<SeriesType, Time>): void {
      attached.set(owner, [...of(owner), primitive]);
      primitive.attached?.({ chart: chart(), ...(series ? { series } : {}), requestUpdate } as never);
    },
    /** False when the primitive was not attached there, and nothing happened. */
    detach,
    /** Detaches everything a series or pane that is going away holds. */
    release(owner: object): void {
      for (const primitive of of(owner)) detach(owner, primitive);
    },
    /** The series and panes that hold primitives. */
    owners: (): object[] => [...attached.keys()],
    has: (owner: object): boolean => attached.has(owner),
    holds: (owner: object, primitive: Primitive): boolean => of(owner).includes(primitive),
    /** Forgets everything without telling the primitives, as removing a chart does in the library. */
    clear: (): void => attached.clear(),

    updateAllViews(): void {
      for (const list of [...attached.values()]) for (const primitive of list) primitive.updateAllViews?.();
    },

    paneViews: (owner: object, zOrder: PrimitivePaneViewZOrder, pass: Pass, hovered: Hovered | null) =>
      views(owner, (p) => p.paneViews?.() ?? [], zOrder, pass, hovered),
    priceAxisPaneViews: (owner: object, zOrder: PrimitivePaneViewZOrder, pass: Pass, hovered: Hovered | null) =>
      views(owner, (p) => p.priceAxisPaneViews?.() ?? [], zOrder, pass, hovered),
    timeAxisPaneViews: (owner: object, zOrder: PrimitivePaneViewZOrder, pass: Pass) =>
      views(owner, (p) => p.timeAxisPaneViews?.() ?? [], zOrder, pass, null),

    priceAxisViews: (owner: object): ISeriesPrimitiveAxisView[] => of(owner).flatMap((p) => [...(p.priceAxisViews?.() ?? [])]),
    timeAxisViews: (owner: object): ISeriesPrimitiveAxisView[] => of(owner).flatMap((p) => [...(p.timeAxisViews?.() ?? [])]),

    /** The room a series' primitives ask for over the logical range: their ranges together, the last one's margins. */
    autoscaleInfo(owner: object, from: number, to: number): AutoscaleInfo | null {
      let priceRange: AutoscaleInfo['priceRange'] = null;
      let margins: AutoscaleInfo['margins'];
      for (const primitive of of(owner)) {
        const info = primitive.autoscaleInfo?.(from as never, to as never);
        const range = info?.priceRange;
        if (range) {
          priceRange = priceRange
            ? { minValue: Math.min(priceRange.minValue, range.minValue), maxValue: Math.max(priceRange.maxValue, range.maxValue) }
            : range;
        }
        if (info?.margins) margins = info.margins;
      }
      return priceRange || margins ? { priceRange, margins } : null;
    },

    /**
     * What is at (x, y) of a pane, as the library's `hitTestPane` decides it. `sources` are topmost first. A primitive
     * hit on the top layer beats everything; a normal one blocks the sources under its own; a bottom one counts only
     * when nothing else is hit.
     */
    hitTest(sources: readonly HitSource[], x: number, y: number): Hovered | null {
      let best: (Candidate & { rank: number; blocks: boolean; isBackground: boolean; source: HitSource; hovered: Hovered }) | null = null;
      for (const source of sources) {
        for (const primitive of of(source.owner)) {
          const item = primitive.hitTest?.(x, y);
          if (!item) continue;
          const candidate = {
            distance: item.distance ?? 0,
            priority: item.hitTestPriority ?? (item.itemType === 'marker' ? 2 : 0),
          };
          const rank = RANK[item.zOrder];
          if (best && (rank < best.rank || (rank === best.rank && !betterHit(candidate, best)))) continue;
          best = {
            ...candidate,
            rank,
            blocks: item.zOrder !== 'bottom',
            isBackground: item.isBackground === true,
            source,
            hovered: {
              owner: source.owner,
              isSeries: source.isSeries,
              itemType: item.itemType ?? 'primitive',
              externalId: item.externalId,
              cursorStyle: item.cursorStyle,
              primitive,
              data: item,
            },
          };
        }
      }
      if (best && best.rank === RANK.top) return best.hovered;

      let found: Hovered | null = null;
      let nearest: Candidate | null = null;
      for (const source of sources) {
        const own = best?.blocks && best.source === source;
        if (own && !best!.isBackground) return found ?? best!.hovered;
        const hit = source.builtin?.();
        if (hit && betterHit(hit, nearest)) {
          nearest = hit;
          const { type: itemType, externalId, cursorStyle, hitTestData } = hit;
          found = { owner: source.owner, isSeries: source.isSeries, itemType, externalId, cursorStyle, hitTestData };
        }
        // A hit on what a primitive draws behind still loses to its own source's shape.
        if (own) return found ?? best!.hovered;
      }
      return found ?? best?.hovered ?? null;
    },
  };
}

export type PrimitiveHost = ReturnType<typeof createPrimitiveHost>;
