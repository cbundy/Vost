/** Where the ladder's rows are on its canvas. */
export const ROW_HEIGHT = 14;

/** The top of a row; higher prices are higher up. */
export function rowTop(row: number, center: number, height: number): number {
  return Math.round(height / 2 - ROW_HEIGHT / 2) - (row - center) * ROW_HEIGHT;
}

export function rowAt(y: number, center: number, height: number): number {
  return center - Math.floor((y - Math.round(height / 2 - ROW_HEIGHT / 2)) / ROW_HEIGHT);
}
