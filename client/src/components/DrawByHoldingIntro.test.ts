import { describe, expect, it, vi } from 'vitest';

const topKeydown = vi.hoisted(() => vi.fn());
vi.mock('../lib/useDialogKeys', () => ({ useTopKeydown: topKeydown }));
vi.mock('../lib/useFloatingDrag', () => ({ useFloatingDrag: () => ({ ref: null, pos: null, handle: {} }) }));

import { DrawByHoldingIntro, introOpensAtStart } from './DrawByHoldingIntro';
import { Modal } from './Modal';

/** Every element of a React tree that satisfies `pick`. */
function find(node: any, pick: (el: any) => boolean, out: any[] = []): any[] {
  if (node == null || typeof node !== 'object') return out;
  if (Array.isArray(node)) { node.forEach((n) => find(n, pick, out)); return out; }
  if (pick(node)) out.push(node);
  find(node.props?.children, pick, out);
  return out;
}

const text = (node: any): string =>
  typeof node === 'string' ? node : Array.isArray(node) ? node.map(text).join('') : node?.props ? text(node.props.children) : '';

const open = (onClose = () => {}) => DrawByHoldingIntro({ onClose }) as any;
const titles = (tree: any, grid: string) =>
  find(tree, (el) => el.type === 'ul' && el.props.className.includes(grid)).flatMap((ul) => find(ul, (el) => el.type === 'strong').map(text));

describe('the Draw by holding box', () => {
  it.each([
    [true, true],
    [undefined, true],
    [false, false],
  ])('opens at start for a saved %j: %j', (pref, want) => {
    expect(introOpensAtStart(pref)).toBe(want);
  });

  it('is a modal titled Draw by holding with the line about the hold and where to turn it off', () => {
    const tree = open();
    expect(tree.type).toBe(Modal);
    expect(tree.props.title).toBe('Draw by holding');
    expect(text(tree)).toContain('Hold 1/3 s anywhere on the chart, then draw one stroke. It becomes the drawing it looks like.');
    expect(text(tree)).toContain('turn this box off in Settings > Charts');
  });

  it('shows the nine shapes, then the four gestures, each with its own picture', () => {
    const tree = open();
    expect(titles(tree, 'dbh-shapes')).toEqual([
      'Trend Line', 'Ray', 'Horizontal Line', 'Vertical Line', 'Rectangle', 'Ellipse', 'Fib Retracement', 'Path', 'Arrow',
    ]);
    expect(titles(tree, 'dbh-gestures')).toEqual(['Scribble', 'Tab', 'Quick drag', 'Esc']);
    const pictures = find(tree, (el) => el.type === 'li').map((li) => li.props.children[0].type);
    expect(pictures).toHaveLength(13);
    expect(new Set(pictures).size).toBe(13);
  });

  it('closes from the close button, a press outside and Escape, and no other key', () => {
    const onClose = vi.fn();
    const modal = Modal(open(onClose).props) as any;
    const [close] = find(modal, (el) => el.props?.title === 'Close (Esc)');
    close.props.onClick();
    expect(onClose).toHaveBeenCalledTimes(1);

    const overlay = {};
    modal.props.onMouseDown({ target: {}, currentTarget: overlay });
    expect(onClose).toHaveBeenCalledTimes(1);
    modal.props.onMouseDown({ target: overlay, currentTarget: overlay });
    expect(onClose).toHaveBeenCalledTimes(2);

    const [active, onKey] = topKeydown.mock.lastCall!;
    expect(active).toBe(true);
    onKey({ key: 'Tab' });
    expect(onClose).toHaveBeenCalledTimes(2);
    onKey({ key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(3);
  });
});
