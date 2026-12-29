/**
 * The book as the exchange's own strings, best first, for the CRC32 checksums of
 * OKX and Kraken: they cover the price and size exactly as written.
 */

export interface ChecksumLevel {
  price: number;
  /** Price and size as the checksum wants them written. */
  text: [price: string, size: string];
}

export interface ChecksumSide {
  /** Sets one level's size; `null` removes it. */
  set(price: number, text: [string, string] | null): void;
  top(n: number): ChecksumLevel[];
  /** Cuts the side to `depth` levels and returns the prices that fell out. */
  trim(depth: number): number[];
}

/** `direction` 1 for asks (lowest first), -1 for bids. */
export function checksumSide(direction: 1 | -1): ChecksumSide {
  const levels: ChecksumLevel[] = [];
  return {
    set(price, text) {
      let low = 0;
      let high = levels.length;
      while (low < high) {
        const mid = (low + high) >> 1;
        if ((levels[mid].price - price) * direction < 0) low = mid + 1;
        else high = mid;
      }
      const found = levels[low]?.price === price;
      if (text === null) {
        if (found) levels.splice(low, 1);
      } else levels.splice(low, found ? 1 : 0, { price, text });
    },
    top: (n) => levels.slice(0, n),
    trim: (depth) => levels.splice(depth).map((l) => l.price),
  };
}
