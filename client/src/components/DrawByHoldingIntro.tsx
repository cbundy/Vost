/** The "Draw by holding" box Vost opens at every start (Settings > Charts turns it off): what each stroke and key does. */
import { Modal } from './Modal';
import {
  ArrowPicture,
  EllipsePicture,
  EscPicture,
  FibPicture,
  HorizontalLinePicture,
  PathPicture,
  QuickDragPicture,
  RayPicture,
  RectanglePicture,
  ScribblePicture,
  TabPicture,
  TrendLinePicture,
  VerticalLinePicture,
} from './DrawByHoldingCards';

/** Whether the box opens at start, for the saved `drawByHoldingIntro`: only `false` keeps it closed. */
export const introOpensAtStart = (pref: boolean | undefined): boolean => pref !== false;

interface Card {
  title: string;
  line: string;
  Picture: () => React.ReactNode;
}

const SHAPES: Card[] = [
  { title: 'Trend Line', line: 'a straight stroke', Picture: TrendLinePicture },
  { title: 'Ray', line: 'straight, into the price axis', Picture: RayPicture },
  { title: 'Horizontal Line', line: 'a flat stroke, lands on the wick', Picture: HorizontalLinePicture },
  { title: 'Vertical Line', line: 'an upright stroke', Picture: VerticalLinePicture },
  { title: 'Rectangle', line: 'four sides that close', Picture: RectanglePicture },
  { title: 'Ellipse', line: 'a round loop', Picture: EllipsePicture },
  { title: 'Fib Retracement', line: 'three sides, swing to swing', Picture: FibPicture },
  { title: 'Path', line: 'sharp turns', Picture: PathPicture },
  { title: 'Arrow', line: 'a shaft with a hook', Picture: ArrowPicture },
];

const GESTURES: Card[] = [
  { title: 'Scribble', line: 'zig-zag over it: gone', Picture: ScribblePicture },
  { title: 'Tab', line: 'the other reading', Picture: TabPicture },
  { title: 'Quick drag', line: 'still pans', Picture: QuickDragPicture },
  { title: 'Esc', line: 'removes it', Picture: EscPicture },
];

function cards(list: Card[], kind: 'shapes' | 'gestures') {
  return (
    <ul className={`dbh-grid dbh-${kind}`}>
      {list.map(({ title, line, Picture }) => (
        <li key={title} className="dbh-card">
          <Picture />
          <div className="dbh-text">
            <strong>{title}</strong>
            <span>{line}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function DrawByHoldingIntro({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Draw by holding" onClose={onClose} width={560} className="dbh-intro">
      <p className="dbh-lead">Hold 1/3 s anywhere on the chart, then draw one stroke. It becomes the drawing it looks like.</p>
      {cards(SHAPES, 'shapes')}
      {cards(GESTURES, 'gestures')}
      <p className="dbh-foot">You can turn this box off in Settings &gt; Charts.</p>
    </Modal>
  );
}
