/** A day drawn as what it is: three rank slots and four estimate slots. */

export type SlotKind = 'rank' | 'estimate';
export type Slot = { kind: SlotKind; state: 'verified' | 'unchecked' | 'writing' | 'open' };

const SHAPE: [SlotKind, number][] = [['rank', 3], ['estimate', 4]];

/**
 * The seven slots of a day: its prompts first (verified unless their fact
 * check says otherwise), then ideas being written for it, then open slots.
 */
export function daySlots(prompts: { kind: string; check?: string }[], writing: { rank: number; estimate: number } = { rank: 0, estimate: 0 }): Slot[] {
  return SHAPE.flatMap(([kind, size]) => {
    const held = prompts.filter((p) => p.kind === kind).slice(0, size);
    const coming = Math.min(writing[kind], size - held.length);
    return [
      ...held.map((p): Slot => ({ kind, state: p.check === undefined || p.check === 'pass' ? 'verified' : 'unchecked' })),
      ...Array.from({ length: coming }, (): Slot => ({ kind, state: 'writing' })),
      ...Array.from({ length: size - held.length - coming }, (): Slot => ({ kind, state: 'open' })),
    ];
  });
}

/** "1 of 3 rank and 4 of 4 estimate ready, 1 being written". */
export function slotsLabel(slots: Slot[]): string {
  const ready = (kind: SlotKind) => slots.filter((s) => s.kind === kind && s.state === 'verified').length;
  const size = (kind: SlotKind) => slots.filter((s) => s.kind === kind).length;
  const writing = slots.filter((s) => s.state === 'writing').length;
  const unchecked = slots.filter((s) => s.state === 'unchecked').length;
  return [
    `${ready('rank')} of ${size('rank')} rank and ${ready('estimate')} of ${size('estimate')} estimate ready`,
    writing && `${writing} being written`,
    unchecked && `${unchecked} not checked`,
  ].filter(Boolean).join(', ');
}

/** The most ideas Pick a day for me says yes to: enough for one empty day, allowing for write-ups that fail (as the server picks). */
export function pickLimit(rates: { rank: number; estimate: number }): number {
  const size = Object.fromEntries(SHAPE) as Record<SlotKind, number>;
  return Math.ceil(size.rank / rates.rank) + Math.ceil(size.estimate / rates.estimate);
}
