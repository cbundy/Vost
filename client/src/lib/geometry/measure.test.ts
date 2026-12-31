import { describe, expect, it } from 'vitest';
import { MOUSE_HIT, TOUCH_HIT, measureSummary } from '../drawingGeometry';
import { measureCardPlace, measureExtent, measurePress, moveMeasure, moveMeasurePoint } from './measure';

// Start at the lower left, end at the upper right; half a bar is 5px.
const a = { x: 100, y: 300 };
const b = { x: 200, y: 200 };
const card = { width: 120, height: 48 };
const pane = { width: 600, height: 400 };

describe('measureExtent', () => {
  it('reaches half a bar past each point in time, either way round', () => {
    const box = { left: 95, right: 205, top: 200, bottom: 300 };
    expect(measureExtent(a, b, 5)).toEqual(box);
    expect(measureExtent(b, a, 5)).toEqual(box);
  });
});

describe('measureCardPlace', () => {
  it('sits 11px outside the box on the end point side, centred on the end point', () => {
    expect(measureCardPlace(a, b, 5, card, pane)).toEqual({ x: 216, y: 176 });
    // drawn leftwards: left of the box
    expect(measureCardPlace({ x: 400, y: 300 }, { x: 300, y: 200 }, 5, card, pane)).toEqual({ x: 295 - 11 - 120, y: 176 });
  });
  it('goes to the other side of the whole box when it would not fit', () => {
    expect(measureCardPlace({ x: 400, y: 300 }, { x: 550, y: 200 }, 5, card, pane)).toEqual({ x: 395 - 11 - 120, y: 176 });
    expect(measureCardPlace({ x: 200, y: 300 }, { x: 50, y: 200 }, 5, card, pane)).toEqual({ x: 205 + 11, y: 176 });
  });
  it('is clamped inside the pane', () => {
    expect(measureCardPlace(a, { x: 200, y: 2 }, 5, card, pane).y).toBe(0);
    expect(measureCardPlace(a, { x: 200, y: 900 }, 5, card, pane).y).toBe(400 - 48);
    // no room on either side
    expect(measureCardPlace({ x: 10, y: 300 }, { x: 590, y: 200 }, 5, card, pane).x).toBe(0);
  });
});

describe('measurePress', () => {
  it('moves from the body, drags a point from the point and clears from outside', () => {
    expect(measurePress(a, b, 5, { x: 150, y: 250 }, MOUSE_HIT)).toBe('move');
    expect(measurePress(a, b, 5, { x: 96, y: 201 }, MOUSE_HIT)).toBe('move'); // inside the half bar
    expect(measurePress(a, b, 5, { x: 103, y: 297 }, MOUSE_HIT)).toBe('start');
    expect(measurePress(a, b, 5, { x: 204, y: 195 }, MOUSE_HIT)).toBe('end');
    expect(measurePress(a, b, 5, { x: 150, y: 320 }, MOUSE_HIT)).toBe('clear');
    expect(measurePress(a, b, 5, { x: 80, y: 250 }, MOUSE_HIT)).toBe('clear');
  });
  it('reaches further for a fingertip', () => {
    const p = { x: 200, y: 189 }; // 11px above the end point
    expect(measurePress(a, b, 5, p, MOUSE_HIT)).toBe('clear');
    expect(measurePress(a, b, 5, p, TOUCH_HIT)).toBe('end');
  });
  it('grabs a flat measure within the tolerance of its line', () => {
    const flat = { x: 200, y: 300 };
    expect(measurePress(a, flat, 5, { x: 150, y: 305 }, MOUSE_HIT)).toBe('move');
    expect(measurePress(a, flat, 5, { x: 150, y: 309 }, MOUSE_HIT)).toBe('clear');
  });
});

describe('dragging', () => {
  const times = [100, 200, 300, 400, 500];
  const anchors = [{ time: 100, price: 10 }, { time: 300, price: 20 }];
  it('moves both anchors by the same whole bars and the same price', () => {
    // the pointer went 1.6 bars right and 5 up, and past the last bar the slots go on
    expect(moveMeasure(times, anchors, { time: 210, price: 14 }, { time: 370, price: 19 })).toEqual([{ time: 300, price: 15 }, { time: 500, price: 25 }]);
    expect(moveMeasure(times, anchors, { time: 100, price: 14 }, { time: 500, price: 14 })).toEqual([{ time: 500, price: 10 }, { time: 700, price: 20 }]);
    expect(moveMeasure(times, anchors, { time: 210, price: 14 }, { time: 220, price: 14 })).toEqual(anchors);
  });
  it('drags one point alone, which flips the direction across the start price', () => {
    const next = moveMeasurePoint(anchors, 1, { time: 400, price: 5 });
    expect(next).toEqual([anchors[0], { time: 400, price: 5 }]);
    expect(measureSummary(anchors[0], anchors[1], times).direction).toBe('up');
    expect(measureSummary(next[0], next[1], times).direction).toBe('down');
  });
});
