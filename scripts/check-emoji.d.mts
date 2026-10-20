export interface GlyphViolation {
  line: number;
  column: number;
  char: string;
  codePoint: string;
  reason: string;
}

export function findViolations(text: string): GlyphViolation[];
