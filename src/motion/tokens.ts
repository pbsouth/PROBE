/**
 * Motion tokens. Every duration and offset in the app lives here, named for
 * what it means in the fiction. Components and sequences never hold a
 * timing of their own.
 *
 * A timeline is a list of beats, each a millisecond offset from one trigger
 * moment (the submit, the page becoming ready, the last lamp dying). Beats
 * are listed in the order they happen; a test holds every timeline to that.
 */

/** One frame of stepped motion. Pixel motion moves in whole units, a frame at a time. */
export const FRAME = 33;

/** Small interface beats share the same whole-frame cadence as the world. */
export const UI_MOTION = {
  hover: FRAME * 3,
  enter: FRAME * 6,
  detail: FRAME * 5,
} as const;

export const EASE = {
  /** Machinery: holds each value, then snaps to the next. Used between hand-placed keyframes. */
  step: 'steps(1, end)',
  /** Something thrown that slows as it arrives. */
  out: 'cubic-bezier(0.2, 0.7, 0.2, 1)',
  /** Something falling that speeds up. */
  in: 'cubic-bezier(0.6, 0, 0.9, 0.4)',
  linear: 'linear',
} as const;

export const DURATION = {
  /** The caret's full on-off cycle. */
  blink: 1060,
  /** A typed letter of the alien's printout (question, hint line). */
  typeChar: 22,
  /** Most letters a printout spends time on; longer text prints faster. */
  typeMaxChars: 36,
  /** A glyph cell flying from the field to its slot. */
  flight: 360,
  /** Extra delay per letter, so a word peels off left to right. */
  letterStagger: 18,
  /** A stamp landing: four frames from 1.4x through an overshoot to rest. */
  slam: FRAME * 4,
  /** Three one-unit shakes of the guess that was refused. */
  shake: FRAME * 6,
  /** Glyph cells tumbling to the bottom of the pad. */
  fall: 520,
  /** A dying lamp's flicker before it goes dark. */
  flicker: 270,
} as const;

/** The prompt clock in the footer. */
export const CLOCK = {
  /** Each second's digits flash bright for two frames as they change. */
  tick: FRAME * 2,
} as const;

/** How long things stay before leaving on their own. */
export const HOLD = {
  /** A confirmation plate ("Result copied") stays long enough to read twice. */
  toast: 2200,
} as const;

/** Ambient loops while the survey is live. Each only changes the picture on its own tick. */
export const AMBIENT = {
  /** Running lights step to the next bulb. */
  rimStep: 140,
  /** Running lights when the survey completes. */
  rimStepFast: 55,
  /** Stars that twinkle swap brightness on this beat. */
  twinkle: 420,
  /** The alien breathes in, then out. */
  breath: 640,
  /** A distant radio mast's warning light. */
  mastBlink: 700,
  /** The three star layers drift one pixel left every so often, far ones slowest. */
  drift: [9000, 4500, 2200] as const,
  /** Quiet time between meteors, before a seeded random extra of up to the same again. */
  meteorGap: 22_000,
  /** A meteor crossing the sky. */
  meteor: 700,
  /** Before the first passing ship, give or take a seeded random share of the same again. */
  flybyFirst: 9000,
  /** Quiet time between passing ships, before a seeded random extra of up to the same again. */
  flybyGap: 24_000,
  /** How fast a passing ship crosses, in world pixels per millisecond. */
  flybySpeed: 0.045,
  /** Its running lights alternate on this beat. */
  flybyBlink: 120,
} as const;

export type Timeline = Readonly<Record<string, number>>;

/** First load of the day. Skippable with a tap or a key. */
export const ARRIVAL = {
  /** The night comes up star by star. */
  starsUp: 0,
  /** The planet starts to rise, one pixel row at a time. */
  planetRise: 150,
  /** The saucer drops in from above the frame, rocking slightly. */
  saucerEnter: 500,
  /** The planet is up. */
  planetRisen: 1300,
  /** Touchdown: a two-frame squash and a puff of dust. */
  touchdown: 1700,
  /** The hull settles after the squash. */
  settle: 1766,
  /** Running lights stop flickering and fall into a steady chase. */
  lightsSteady: 2000,
  /** The hatch starts to slide open. */
  hatchOpen: 2150,
  /** The alien steps out onto the ground. */
  alienOut: 2450,
  /** It turns toward you. */
  alienTurn: 2950,
  /** It raises the datapad. */
  padRaised: 3150,
  /** The datapad leaves the alien's hands and grows to its resting place. */
  padGrow: 3250,
  /** The datapad is in your hands. */
  padLanded: 3700,
  /** The glass powers on row by row, like a tube warming up. */
  powerOn: 3700,
  /** The question starts printing. */
  question: 4050,
  /** The five slots slide in from the right, one after another. */
  slots: 4400,
  /** Delay between one slot and the next. */
  slotStagger: 70,
  /** Slot 1 is selected and its caret blinks. Arrival is over. */
  done: 5000,
} as const satisfies Timeline;

/** Selecting a slot. */
export const SELECT = {
  /** The new row lifts a unit and the old one sinks; the alien glances at the pad. */
  raise: 0,
  /** The submit key's label flickers for a frame as it changes rank. */
  flicker: 0,
  done: FRAME * 3,
} as const satisfies Timeline;

/** The right item in the right slot. From the submit. */
export const LOCK = {
  /** The typed letters lift out of the field as glyph cells. */
  lift: 0,
  /** The saucer's beam reaches the datapad. */
  beamOn: 260,
  /** The beam sweeps across the slot and the fill line resolves from dots to solid. */
  sweep: 340,
  /** The glyph cells have landed and become the answer. */
  landed: 600,
  /** The stamp slams down and the pad shakes a unit; the rank cell lights. */
  stamp: 700,
  /** The alien nods. */
  nod: 760,
  /** The beam lets go. */
  beamOff: 860,
  /** Rank 1 only: the rare accent pulses through the row and a few stars brighten. */
  rare: 860,
  /** Selection moves on to the next empty slot, caret blinking. */
  advance: 960,
  done: 1060,
} as const satisfies Timeline;

/** Not on the list. From the submit. */
export const MISS = {
  /** The refused letters shake a unit left and right, three times. */
  shake: 0,
  /** They fall out of the field, tumbling to the bottom of the pad. */
  fall: 200,
  /** The alien recoils for a frame. */
  recoil: 260,
  /** A strike lamp on the pad flickers... */
  lampFlicker: 260,
  /** ...and the hint line prints the verdict. */
  hint: 300,
  /** ...and dies. */
  lampDead: 530,
  /** Its twin under the saucer dies a beat later. */
  saucerLamp: 650,
  done: 760,
} as const satisfies Timeline;

/** On the list, wrong slot. From the submit. */
export const MISPLACED = {
  /** The letters lift out, as for a lock. */
  lift: 0,
  /** The beam reaches the pad... */
  beamOn: 260,
  /** ...and flags the row in the warning colour, with an arrow in the rank cell. */
  flag: 400,
  /** The letters drift a row toward where the item really ranks. */
  drift: 520,
  /** The alien shrugs. */
  shrug: 600,
  /** A strike lamp flickers. */
  lampFlicker: 600,
  /** The hint line prints which way. */
  hint: 640,
  /** The letters dissolve. */
  dissolve: 760,
  /** The lamp dies. */
  lampDead: 870,
  /** The beam lets go and the flag fades. */
  beamOff: 900,
  /** The saucer's lamp follows. */
  saucerLamp: 990,
  done: 1100,
} as const satisfies Timeline;

/** Already probed. Costs nothing. */
export const DUPLICATE = {
  /** The field pulses dim, the alien tilts its head, and the hint prints. */
  pulse: 0,
  done: 300,
} as const satisfies Timeline;

/** Fifth lock. From the end of that lock. */
export const WIN = {
  /** The five rows light in turn, from 5 up to 1. */
  rows: 0,
  /** Delay between rows. */
  rowStagger: 90,
  /** The beam widens over the whole pad, which lifts and hovers. */
  beamWide: 520,
  /** The alien celebrates, twice. */
  celebrate: 600,
  /** SURVEY COMPLETE slams across the pad; the running lights race; sparks rise; the stars brighten and hold. */
  stamp: 1250,
  /** Hand over to the result panel. */
  handoff: 2300,
} as const satisfies Timeline;

/** Third strike. From the end of that miss. */
export const LOSS = {
  /** The glass flickers... */
  flicker: 0,
  /** ...scanlines roll... */
  scanlines: 180,
  /** ...and the rows go dark from the bottom up. */
  rowsDark: 300,
  /** Delay between rows. */
  rowStagger: 90,
  /** The alien lowers its own pad and turns away. */
  lowerPad: 350,
  /** It walks back to the saucer. */
  walkBack: 650,
  /** The hatch closes behind it. */
  hatchClose: 1250,
  /** The running lights dim. */
  rimDim: 1450,
  /** The saucer lifts off, wobbling, in a puff of dust... */
  liftOff: 1650,
  /** ...and is gone off the top of the frame. */
  gone: 2450,
  /** Hand over to the result panel. */
  handoff: 2550,
} as const satisfies Timeline;

/** Gave up. Shorter than a loss: nobody needs to watch a saucer leave. From the confirm. */
export const ABANDON = {
  /** The alien reaches out and takes the pad back. */
  takeBack: 0,
  /** The rows go dark from the bottom up. */
  rowsDark: 120,
  rowStagger: 60,
  /** Hand over to the result panel. */
  handoff: 700,
} as const satisfies Timeline;

/** The result panel arriving on the glass. From its first frame. */
export const HANDOFF = {
  /** The contents slide up into place. */
  compact: 0,
  /** Rows come up one at a time. */
  rows: 120,
  /** Delay between rows (a loss reveals more slowly, one verdict at a time). */
  rowStagger: 80,
  rowStaggerSlow: 150,
  /** Values print in under their names. */
  values: 300,
  /** The outcome stamp lands last. */
  stamp: 900,
  done: 1100,
} as const satisfies Timeline;

/** A prompt printing onto the pad. From the start of its intro; the clock starts when it is done. */
export const PROMPT_IN = {
  /** The question prints. */
  question: 0,
  /** The qualifier, then the slots or the slider, arrive. */
  body: 300,
  /** Delay between one slot and the next. */
  slotStagger: 60,
  /** The field and key come up in the dock. */
  dock: 420,
  /** The prompt is live and the clock runs. */
  done: 760,
} as const satisfies Timeline;

/** The clock hits zero on a rank prompt. From the zero. */
export const TIME_UP = {
  /** The clock's digits flash in the warning colour. */
  flash: 0,
  /** The pad shudders once and freezes. */
  freeze: 0,
  /** The rows dim, leaving what was locked. */
  dim: 160,
  /** On to the score card. */
  done: 760,
} as const satisfies Timeline;

/** An estimate locked in, by the key or by the clock. From that moment. */
export const ESTIMATE = {
  /** The readout stamps down on the glass. */
  stamp: 0,
  /** The slider's thumb flashes as it locks. */
  lock: 0,
  /** On to the score card. */
  done: 620,
} as const satisfies Timeline;

/** A score card arriving on the glass. From its first frame. */
export const SCORE = {
  /** The card slides up into place. */
  compact: 0,
  /** The prompt's points print. */
  points: 150,
  /** The round's running total prints beside them. */
  total: 350,
  /** Rank: the true five come up one at a time. Estimate: the answer drops onto the scale... */
  rows: 450,
  rowStagger: 70,
  /** ...then the guess drops beside it. */
  yours: 620,
  done: 950,
} as const satisfies Timeline;

/** The round results arriving. From their first frame. */
export const RESULTS = {
  /** The seven rows come up in the order they were played. */
  rows: 0,
  rowStagger: 70,
  /** The total prints. */
  total: 560,
  /** The best-of lines follow. */
  summary: 760,
  done: 900,
} as const satisfies Timeline;

export const TIMELINES = {
  ARRIVAL,
  SELECT,
  LOCK,
  MISS,
  MISPLACED,
  DUPLICATE,
  WIN,
  LOSS,
  ABANDON,
  HANDOFF,
  PROMPT_IN,
  TIME_UP,
  ESTIMATE,
  SCORE,
  RESULTS,
} as const;

export type SequenceName = keyof typeof TIMELINES;

/**
 * Each sequence's reduced-motion variant: the same news, as a plain fade of
 * the element that carries it. All between 120 and 200 ms.
 */
export const REDUCED: Readonly<Record<SequenceName, number>> = {
  /** The pad simply fades into your hands. */
  ARRIVAL: 120,
  /** The new slot's caret fades in. */
  SELECT: 120,
  /** The answer, its stamp and the lit cell fade in together. */
  LOCK: 160,
  /** The hint and the dead lamp fade in. */
  MISS: 160,
  MISPLACED: 160,
  DUPLICATE: 160,
  /** The completion stamp fades in. */
  WIN: 200,
  /** The world is simply empty; the pad dims. */
  LOSS: 200,
  ABANDON: 160,
  /** The result panel fades in. */
  HANDOFF: 200,
  /** The prompt fades in whole. */
  PROMPT_IN: 160,
  /** The pad dims. */
  TIME_UP: 160,
  /** The readout fades to its locked colour. */
  ESTIMATE: 160,
  /** The score card fades in. */
  SCORE: 200,
  /** The results fade in. */
  RESULTS: 200,
};

/** Beats that are spacings between repeated things rather than moments on the timeline. */
export const SPACING_BEATS = new Set(['slotStagger', 'rowStagger', 'rowStaggerSlow']);

/** Printing time for `chars` letters, capped so long text never drags. */
export function typeDuration(chars: number): number {
  return Math.min(chars, DURATION.typeMaxChars) * DURATION.typeChar;
}
