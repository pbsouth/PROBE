/** Pixel icons as rows of '#' (ink) and '.' (empty). Drawn by PixelIcon at one unit per pixel. */
export const ICONS = {
  help: ['.###.', '#...#', '....#', '...#.', '..#..', '.....', '..#..'],
  stats: ['.....#.', '.....#.', '...#.#.', '...#.#.', '.#.#.#.', '.#.#.#.', '#######'],
  close: ['#...#', '.#.#.', '..#..', '.#.#.', '#...#'],
  share: ['..#..', '.###.', '#.#.#', '..#..', '..#..', '#...#', '#####'],
  search: ['.###...', '#...#..', '#...#..', '#...#..', '.###...', '....##.', '.....##'],
} as const satisfies Record<string, readonly string[]>;

export type IconName = keyof typeof ICONS;
