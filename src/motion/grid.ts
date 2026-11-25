/**
 * The pixel grid every sprite is drawn on: rows of palette keys, '.' empty,
 * built by small drawing operations so every frame of a sprite has the same
 * size and the differences between frames read as poses.
 */

export type Sprite = readonly string[];

/** A sprite under construction: rows of palette keys, '.' empty. */
export class Grid {
  readonly rows: string[][];
  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.rows = Array.from({ length: h }, () => Array<string>(w).fill('.'));
  }
  put(x: number, y: number, c: string): this {
    const row = this.rows[y];
    if (row && x >= 0 && x < this.w) row[x] = c;
    return this;
  }
  span(x0: number, x1: number, y: number, c: string): this {
    for (let x = x0; x <= x1; x++) this.put(x, y, c);
    return this;
  }
  /** A row with an outline pixel at each end and a fill between. */
  band(x0: number, x1: number, y: number, fill: string, edge = 'k'): this {
    return this.span(x0 + 1, x1 - 1, y, fill).put(x0, y, edge).put(x1, y, edge);
  }
  shiftRows(dy: number): this {
    const blank = () => Array<string>(this.w).fill('.');
    const moved = this.rows.map((_, y) => this.rows[y - dy]?.slice() ?? blank());
    moved.forEach((r, y) => (this.rows[y] = r));
    return this;
  }
  /** Moves rows y0-y1 down by `dy`, over whatever is there; what they leave behind is empty. */
  moveRows(y0: number, y1: number, dy: number): this {
    const block = this.rows.slice(y0, y1 + 1).map((r) => r.slice());
    for (let y = y0; y <= y1; y++) this.rows[y] = Array<string>(this.w).fill('.');
    block.forEach((row, i) => row.forEach((c, x) => c !== '.' && this.put(x, y0 + i + dy, c)));
    return this;
  }
  /** Moves the same rows sideways by `dx`. */
  moveCols(y0: number, y1: number, dx: number): this {
    for (let y = y0; y <= y1; y++) {
      const row = this.rows[y]?.slice() ?? [];
      this.rows[y] = Array<string>(this.w).fill('.');
      row.forEach((c, x) => c !== '.' && this.put(x + dx, y, c));
    }
    return this;
  }
  done(): Sprite {
    return this.rows.map((r) => r.join(''));
  }
}
