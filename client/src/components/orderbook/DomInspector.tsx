/** The card beside the hovered ladder row. */
import { useLayoutEffect, useRef, useState } from 'react';
import { formatRowPrice, formatSigned, formatSize, type Inspection } from '../../lib/domLadder';
import type { DomSettings } from '../../lib/domSettings';
import { ladderColors } from './DomLadderCanvas';
import { ROW_HEIGHT } from './ladderPaint';

export function DomInspector({
  inspection: r,
  top,
  height,
  step,
  theme,
}: {
  inspection: Inspection;
  /** The hovered row's top edge and the ladder's height. */
  top: number;
  height: number;
  step: number;
  theme: DomSettings['theme'];
}) {
  const [up, down] = ladderColors(theme);
  const sign = (value: number) => (Math.abs(value) < 1e-9 ? undefined : value > 0 ? up : down);
  const cardRef = useRef<HTMLDivElement>(null);
  const [card, setCard] = useState(120);
  useLayoutEffect(() => setCard(cardRef.current!.offsetHeight), []);
  // Above the row where there is room, else below, and always inside the ladder.
  const above = top - card - 8;
  const y = Math.max(0, above >= 0 ? above : Math.min(top + ROW_HEIGHT + 8, height - card));
  return (
    <div className="dom-inspector" ref={cardRef} style={{ top: y }} role="status" aria-label="Price details">
      <div className="dom-inspector-head">
        <strong>{formatRowPrice(r.row, step)}</strong>
        {r.resting && (
          <span style={{ color: r.resting.side === 'bid' ? up : down }}>
            {r.resting.side === 'bid' ? 'Bid' : 'Ask'} {formatSize(r.resting.size, 2)}
          </span>
        )}
      </div>
      <dl>
        <dt>VOLUME</dt>
        <dd>
          <span style={{ color: up }}>{formatSize(r.buy)}</span> / <span style={{ color: down }}>{formatSize(r.sell)}</span>
          <span className="dom-inspector-total">{formatSize(r.total)}</span>
        </dd>
        <dt>DELTA</dt>
        <dd style={{ color: sign(r.delta) }}>{formatSigned(r.delta)}</dd>
        <dt>PULL/STACK</dt>
        <dd style={{ color: sign(r.ps) }}>{formatSigned(r.ps)}</dd>
        <dt>PRINTS</dt>
        <dd>
          {r.printCount} · max {formatSize(r.printMax, 2)}
        </dd>
      </dl>
    </div>
  );
}
