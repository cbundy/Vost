/** Which strategy maker action a key press means (its page skips keys typed in a text field before asking). */
import type { KeyLike } from './drawingKeys';

export type StrategyKeyAction = 'undo' | 'redo' | 'brush' | 'eraser' | 'drop-tool' | null;

export function strategyKeyAction(e: KeyLike): StrategyKeyAction {
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === 'z') return e.shiftKey ? 'redo' : 'undo';
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  if (k === 'b') return 'brush';
  if (k === 'e') return 'eraser';
  if (k === 'escape') return 'drop-tool';
  return null;
}
