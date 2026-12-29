const WIDTH = 68;
const HEIGHT = 24;
const PAD = 1.5;

/** A small price line, oldest first, in the colour of the direction it is given. */
export function Sparkline({ points, down }: { points: readonly number[]; down: boolean }) {
  if (points.length < 2) return null;
  const min = Math.min(...points);
  const span = Math.max(...points) - min;
  const xy = points.map((p, i) => {
    const x = (i / (points.length - 1)) * WIDTH;
    const y = span === 0 ? HEIGHT / 2 : PAD + (1 - (p - min) / span) * (HEIGHT - 2 * PAD);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  return (
    <svg className={`sparkline ${down ? 'down' : 'up'}`} width={WIDTH} height={HEIGHT} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} aria-hidden="true">
      <polyline points={xy.join(' ')} fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
    </svg>
  );
}
