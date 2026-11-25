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
  /** A chart's bars rising, and the frame its own bar's marker arrives on. */
  chart: FRAME * 16,
  mark: FRAME * 11,
  /** The veil coming down behind a dialog. */
  veil: FRAME * 6,
  /** A plate dropping into place, one unit a frame. */
  plate: FRAME * 4,
  /** The opening's line printing in. */
  print: FRAME * 18,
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

/** How hard a run of held frames slows or gathers (stepOut and stepIn, in animate.ts). */
export const CURVE = {
  /** Comes gently to rest. */
  settle: 2,
  /** Decelerates hard, like a die rolling to a stop. */
  roll: 3,
} as const;

export const DURATION = {
  /** The caret's full on-off cycle. */
  blink: 1060,
  /** A typed letter of the alien's printout (question, hint line). */
  typeChar: 22,
  /** Most letters a printout spends time on; longer text prints faster. */
  typeMaxChars: 34,
  /** A glyph cell flying from the field to its slot. */
  flight: FRAME * 11,
  /** Extra delay per letter, so a word peels off left to right. */
  letterStagger: 18,
  /** A stamp landing: four frames from 1.4x through an overshoot to rest. */
  slam: FRAME * 4,
  /** Three one-unit shakes of the guess that was refused. */
  shake: FRAME * 6,
  /** Glyph cells tumbling to the bottom of the pad. */
  fall: FRAME * 16,
  /** A dying lamp's flicker before it goes dark. */
  flicker: FRAME * 8,
  /** The instrument lowers out of view, giving the ending's world the frame. */
  cinemaRecede: FRAME * 12,
  /** The score's light fills once its digits have landed. */
  scoreFill: FRAME * 7,
  /** A score's digits roll up to its value, slowing into the last few. */
  count: FRAME * 12,
  /** The casing grows or shrinks to fit the next screen. */
  resize: FRAME * 5,
  /** The outgoing screen powers down before the next one prints. */
  fileOut: FRAME * 5,
  /** The full scan's line crossing the glass, top to bottom. */
  scan: FRAME * 18,
  /** An estimate's answer rolling along the slider from the guess to the truth. */
  reveal: FRAME * 18,
} as const;

/** The prompt clock in the footer. */
export const CLOCK = {
  /** Each second's digits flash bright for two frames as they change. */
  tick: FRAME * 2,
  /** In the last seconds the flash holds longer. */
  urgentTick: FRAME * 5,
  /** And the strip's clock lamp is lit for this much of each one. */
  urgentLamp: FRAME * 15,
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
  /** A blink lasts this long; each surveyor has its own seeded count of these between blinks. */
  blink: FRAME * 5,
  /** Every so often it looks down at the pad... */
  glance: 9000,
  /** ...for about a breath. */
  glanceBeat: 660,
  /** Quiet time between gusts that blow a few grains along the sand, before a seeded extra. */
  sandGap: 6000,
  sandSpread: 4000,
  /** A distant radio mast's warning light. */
  mastBlink: 700,
  /** The three star layers drift one pixel left every so often, far ones slowest. */
  drift: [9000, 4500, 2200] as const,
  /** The little blue planet turns and drifts on a slow, pixel-stepped orbit. */
  planetStep: 600,
  planetFrames: 40,
  /** Quiet time between shooting stars, before a seeded random extra of up to the same again. */
  meteorGap: 11_000,
  /** A shooting star's quickest streak across the sky... */
  meteor: 600,
  /** ...plus a seeded random share of this, so no two burn alike. */
  meteorSpread: 300,
  /** Before the first passing ship, give or take a seeded random share of the same again. */
  flybyFirst: 9000,
  /** Quiet time between passing ships, before a seeded random extra of up to the same again. */
  flybyGap: 24_000,
  /** How fast a passing ship crosses, in world pixels per millisecond. */
  flybySpeed: 0.045,
  /** Its engine glow pulses on this beat, like the departing saucer's. */
  flybyPulse: 66,
  /** The ship's roof dish turns to its next frame. */
  dishStep: 500,
  /** Between prompts after sunset, the two outer rim lamps blink amber on this beat. */
  hazardBlink: 600,
} as const;

export type Timeline = Readonly<Record<string, number>>;

/** First load of the day. Skippable with a tap or a key. */
export const ARRIVAL = {
  /** The night comes up star by star. */
  starsUp: 0,
  /** The planet starts to rise, one pixel row at a time. */
  planetRise: FRAME * 5,
  /** The saucer drops in from above the frame, rocking slightly, its legs tucked up. */
  saucerEnter: FRAME * 15,
  /** The planet is up. */
  planetRisen: FRAME * 39,
  /** The legs fold down, a row at a time, over the last six frames before touchdown. */
  legsDown: FRAME * 45,
  /** Touchdown: a two-frame squash and a puff of dust. */
  touchdown: FRAME * 51,
  /** The hull settles after the squash. */
  settle: FRAME * 53,
  /** The hatch's warm light opens across the belly. */
  hatchOpen: FRAME * 58,
  /** Running lights stop flickering and settle into the round's score. */
  lightsSteady: FRAME * 60,
  /** The ramp drops from the hatch to the ground, a row a frame for four frames. */
  rampDown: FRAME * 60,
  /** The alien rises through the hatch onto the top of the ramp, head first. */
  alienRise: FRAME * 64,
  /** It has come down the ramp and steps out onto the ground. */
  alienOut: FRAME * 74,
  /** It turns toward you. */
  alienTurn: FRAME * 89,
  /** It raises the datapad. */
  padRaised: FRAME * 95,
  /** The datapad leaves the alien's hands and grows to its resting place. */
  padGrow: FRAME * 98,
  /** The datapad is in your hands. */
  padLanded: FRAME * 112,
  /** The glass, dark in flight, powers on row by row, like a tube warming up. */
  powerOn: FRAME * 112,
  /** The title starts printing. */
  question: FRAME * 123,
  /** The pad's rows slide in from the right, one after another. */
  slots: FRAME * 133,
  /** Delay between one row and the next. */
  slotStagger: FRAME * 2,
  /** The Begin key is live. Arrival is over. */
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
  beamOn: FRAME * 8,
  /** The beam sweeps across the slot and the fill line resolves from dots to solid. */
  sweep: FRAME * 10,
  /** The glyph cells have landed and become the answer. */
  landed: FRAME * 18,
  /** The stamp slams down and the pad shakes a unit; the rank cell lights. */
  stamp: FRAME * 21,
  /** The alien nods. */
  nod: FRAME * 23,
  /** The beam lets go. */
  beamOff: FRAME * 26,
  /** Rank 1 only: the rare accent pulses through the row and a few stars brighten. */
  rare: FRAME * 26,
  /** Selection moves on to the next empty slot, caret blinking. */
  advance: FRAME * 29,
  done: 1060,
} as const satisfies Timeline;

/** All five verified: the saucer re-reads the whole form. From the fifth lock's last beat. */
export const FULL_SCAN = {
  /** The wide beam opens over the glass and the saucer lifts off its legs. */
  beamOn: 0,
  /** A scanline steps down the glass, flashing each row as it crosses it. */
  scan: FRAME * 4,
  /** The line reaches the bottom: the beam closes, stars flare, the surveyor cheers. */
  beamOff: FRAME * 4 + DURATION.scan,
  /** The hint reprints: all five verified. */
  verified: FRAME * 5 + DURATION.scan,
  done: FRAME * 21 + DURATION.scan,
} as const satisfies Timeline;

/** Not on the list. From the submit. */
export const MISS = {
  /** The refused letters shake a unit left and right, three times. */
  shake: 0,
  /** They fall out of the field, tumbling to the bottom of the pad. */
  fall: FRAME * 6,
  /** The alien recoils for a frame. */
  recoil: FRAME * 8,
  /** A strike lamp on the pad flickers... */
  lampFlicker: FRAME * 8,
  /** ...and the hint line prints the verdict. */
  hint: FRAME * 9,
  /** ...and dies. */
  lampDead: FRAME * 16,
  /** Its twin under the saucer dies a beat later. */
  saucerLamp: FRAME * 20,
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

/** All seven prompts filed: a farewell, boarding, ignition and departure. */
export const COMPLETION = {
  celebrate: 0,
  /** The instrument lowers before the surveyor walks back to the ship. */
  lowerPad: 260,
  /** A comic farewell gets its own quiet beat after the glass has cleared. */
  thanks: 660,
  farewellDone: 1700,
  /** It walks back to the foot of the ramp, and climbs it to stand in the hatch by `board`. */
  walkBack: 1800,
  /** It sinks in through the hatch... */
  board: 2450,
  /** ...and is aboard; the hatch light blinks once as it goes. */
  hatchClose: 2650,
  /** The ramp folds up, a row a frame for four frames, and the hatch light closes behind it. */
  rampUp: FRAME * 81,
  /** The running lights gather and the engine comes to life. */
  powerUp: 2900,
  liftOff: 3520,
  /** The first frame of the lift-off: the legs fold up under it. */
  legsUp: FRAME * 107,
  /** The ship contracts into a final point of light. */
  gone: 5080,
  /** A breath of empty sky before the score appears. */
  handoff: 5350,
} as const satisfies Timeline;

/** A round scoring more than this earns the ship's salute before the farewell. */
export const SALUTE_ABOVE = 5000;

/** The ship's salute, from the glass clearing (COMPLETION.thanks). The farewell waits for it. */
export const SALUTE = {
  /** The saucer lifts off its legs and its running lights chase in four colours. */
  lift: 0,
  /** The first flare leaves the hull... */
  launch: FRAME * 3,
  /** ...and the next ones follow this far apart. */
  flareStagger: 200,
  /** Each flare climbs this long, then bursts. The surveyor cheers at the first. */
  burst: FRAME * 3 + 330,
  /** The ship settles back onto its legs. */
  settle: 1100,
  /** The last sparks are out. */
  done: 1500,
} as const satisfies Timeline;

/** The completion with a salute: everything from the farewell on moves back to make room for it. */
export const COMPLETION_SALUTE = Object.fromEntries(
  Object.entries(COMPLETION).map(([beat, ms]) => [beat, ms >= COMPLETION.thanks ? ms + SALUTE.done : ms]),
) as { readonly [K in keyof typeof COMPLETION]: number };

/** A prompt is filed without judging the round as a win or a loss. */
export const PROMPT_OUT = {
  /** The answered form powers down off the glass. */
  dim: 0,
  done: DURATION.fileOut,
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
  /** The dock powers up, its parts a frame apart. */
  dock: 420,
  dockStagger: FRAME,
  /** The prompt is live and the clock runs. */
  done: 760,
} as const satisfies Timeline;

/**
 * The evening turning to its next light, in three held steps: the old light,
 * a palette half way between, then the new light. From the shift's start,
 * which is the prompt intro's question beat.
 */
export const PHASE_SHIFT = {
  /** The halfway palette. */
  half: FRAME * 6,
  /** The new light. */
  done: FRAME * 12,
} as const satisfies Timeline;

/** The clock hits zero on a rank prompt. From the zero. */
export const TIME_UP = {
  /** The clock's digits flash in the warning colour. */
  flash: 0,
  /** The pad shudders once and freezes. */
  freeze: 0,
  /** The rows dim, leaving what was locked. */
  dim: 160,
  /** The frozen form powers down off the glass. */
  fileOut: 760 - DURATION.fileOut,
  /** On to the score card. */
  done: 760,
} as const satisfies Timeline;

/** An estimate locked in, by the key or by the clock. From that moment. */
export const ESTIMATE = {
  /** The readout stamps down on the glass. */
  stamp: 0,
  /** The slider's thumb flashes as it locks. */
  lock: 0,
  /** The answer's pin lifts off the thumb and rolls along the track, its tag counting the values it passes. */
  launch: FRAME * 6,
  /** It comes to rest on the true answer and glows: green when near, red when far. */
  land: FRAME * 6 + DURATION.reveal,
  /** The strip's bank starts counting up to take in the score, now that it can't spoil anything. */
  total: FRAME * 6 + DURATION.reveal,
  /** Its flourish starts from the landed tag; the screen files once it is over. */
  flourish: FRAME * 8 + DURATION.reveal,
  /** The answered screen powers down off the glass. */
  fileOut: 1500 - DURATION.fileOut,
  /** On to the score card. */
  done: 1500,
} as const satisfies Timeline;

/** An estimate worth at least this many points earns a winning flourish; anything less, a groan. A rule, so it lives with the scoring. */
export { ESTIMATE_CHEER_FROM } from '../game/round';

/**
 * Where each judged probe's flourish starts, from its host's trigger. A
 * flourish rides on top of the verdict: the stamp and the dead lamp still
 * carry the news, and a flourish only adds the fanfare or the groan.
 */
export const FLOURISH_AT = {
  /** A lock: as the stamp lands. */
  lock: LOCK.stamp,
  /** A miss: as the refused letters start to fall. */
  miss: MISS.fall,
  /** An estimate: once its answer has landed on the slider. */
  estimate: ESTIMATE.flourish,
} as const;

/** The breath a flourish leaves before the readout it played over files away. */
export const FLOURISH_REST = FRAME * 3;

/**
 * The winning flourishes, one per lock or strong estimate, from FLOURISH_AT.
 * Each is a timeline of its own; `done` is when its last pixel is gone.
 */
export const CHEER = {
  /** Three quiet sparkles at the end of a verified answer, inside the lock's own time. */
  glint: { spark: 0, sparkStagger: FRAME, nod: FRAME * 2, done: FRAME * 10 },
  /** Paper squares burst from both ends of the answer and flutter down past it. */
  confetti: { burst: 0, flutter: FRAME * 6, done: FRAME * 26 },
  /** The saucer fires flares that burst over the landing site; the surveyor cheers. */
  fireworks: { launch: 0, flareStagger: FRAME * 5, cheer: 360, done: 1100 },
  /** A handful of shooting stars streak across the sky together. */
  starfall: { streak: 0, streakStagger: FRAME * 3, flare: FRAME * 4, done: FRAME * 26 },
  /** The surveyor dances, arm up on one side and then the other, and the answer hops along. */
  jig: { dance: 0, hop: FRAME * 2, hopAgain: FRAME * 10, done: FRAME * 24 },
  /** The saucer hops off its legs, rocking with its lights in four colours, and lands in a puff. */
  hop: { lift: 0, land: FRAME * 14, done: FRAME * 20 },
  /** Pixel hearts float up off the answer, swaying as they rise. */
  hearts: { rise: 0, riseStagger: FRAME * 2, done: FRAME * 26 },
  /** Rings of light spread out from the answer, and the glass jolts. */
  shockwave: { ring: 0, ringStagger: FRAME * 3, done: FRAME * 16 },
  /** A word of praise slams down over the answer, then floats off. */
  exclaim: { slam: 0, float: FRAME * 12, done: FRAME * 22 },
  /** Four-point sparkles wink on and off around the answer. */
  twinkle: { wink: 0, winkStagger: FRAME * 2, done: FRAME * 22 },
  /** The saucer's approving beam lifts motes of light off the answer. Waits for a lock's own beam to let go. */
  tractor: { beam: FRAME * 6, motes: FRAME * 8, done: FRAME * 28 },
  /** A gold star sticker slaps onto the answer's end and flips once. */
  goldStar: { slap: 0, flip: FRAME * 8, done: FRAME * 24 },
  /** Bulbs around the answer light up and chase like a marquee. */
  marquee: { lightsOn: 0, chase: FRAME * 2, done: FRAME * 22 },
} as const satisfies Record<string, Timeline>;

/** The groans, one per strike or weak estimate, from FLOURISH_AT. */
export const GROAN = {
  /** The glass tears into static for a few frames. */
  static: { tear: 0, done: FRAME * 10 },
  /** A small rain cloud gathers over the answer and drizzles on it; the surveyor slumps. */
  raincloud: { gather: 0, rain: FRAME * 4, done: FRAME * 26 },
  /** A big red cross stamps down over the answer and blinks away. */
  cross: { stamp: 0, blink: FRAME * 12, done: FRAME * 18 },
  /** A crack runs across the glass from the answer, then fades. */
  crack: { split: 0, fade: FRAME * 14, done: FRAME * 20 },
  /** Puffs of smoke rise off the answer as it fizzles; the surveyor coughs. */
  fizzle: { puff: 0, puffStagger: FRAME * 2, done: FRAME * 24 },
  /** The saucer's lights stutter, its hull coughs smoke, and it sags on its legs. */
  sputter: { cough: 0, coughAgain: FRAME * 8, done: FRAME * 22 },
  /** The surveyor shakes its head, and the answer wags along with it. */
  headshake: { shake: 0, done: FRAME * 20 },
  /** A buzzer: the answer flashes red, BZZT jitters beside it, the glass rattles. */
  buzzer: { buzz: 0, done: FRAME * 14 },
  /** The answer melts: drips gather under it and fall away. */
  melt: { drip: 0, dripStagger: FRAME, done: FRAME * 24 },
  /** Question marks pop up over the surveyor's head, one after another. */
  puzzled: { pop: 0, popStagger: FRAME * 4, done: FRAME * 24 },
  /** The answer squashes flat like a let-down balloon, puffing air, then springs back. */
  deflate: { squash: 0, puff: FRAME * 2, done: FRAME * 14 },
  /** A tumbleweed rolls across the desert floor. */
  tumbleweed: { roll: 0, done: FRAME * 30 },
} as const satisfies Record<string, Timeline>;

/** A score card arriving on the glass. From its first frame. */
export const SCORE = {
  /** The card slides up into place. */
  compact: 0,
  /** The prompt's points print. */
  points: 150,
  /** The round's running total prints beside them. */
  total: 350,
  /** The rank prompt's true five come up one at a time. */
  rows: 450,
  rowStagger: 70,
  done: 950,
} as const satisfies Timeline;

/** The round results arriving. From their first frame. */
export const RESULTS = {
  /** The seven rows are filed, in the order they were played. */
  rows: 0,
  rowStagger: FRAME * 2,
  /** The total rolls in once the last row is down. */
  total: FRAME * 18,
  /** The chart rises under the total. */
  chart: FRAME * 34,
  /** The stamp comes down on the round. */
  stamp: FRAME * 36,
  /** A strong round: a shine crosses the bar. */
  shine: FRAME * 38,
  /** The score, the rows and the chart have settled. */
  done: FRAME * 50,
} as const satisfies Timeline;

/** A score card's points rolling in like an odometer. From the points printing (SCORE.points). */
export const JACKPOT = {
  /** Every digit spins in place. */
  spin: 0,
  /** The first digit drops into place, then each one after it a beat later. */
  lock: FRAME * 6,
  lockStagger: FRAME * 3,
} as const satisfies Timeline;

/** A close or perfect score. From its last digit landing. */
export const FANFARE = {
  /** Perfect: the digits flash and the pad jolts two units. */
  flash: 0,
  /** The badge slams down beside the points. */
  badge: FRAME * 2,
  /** A shine crosses the points, then the bar. */
  shine: FRAME * 4,
  /** Perfect: the stars flare and the surveyor cheers. */
  cheer: FRAME * 6,
  done: FRAME * 18,
} as const satisfies Timeline;

export const TIMELINES = {
  ARRIVAL,
  SELECT,
  LOCK,
  FULL_SCAN,
  MISS,
  MISPLACED,
  DUPLICATE,
  COMPLETION,
  PROMPT_OUT,
  ABANDON,
  HANDOFF,
  PROMPT_IN,
  TIME_UP,
  ESTIMATE,
  SCORE,
  RESULTS,
} as const;

export type SequenceName = keyof typeof TIMELINES;

/** Timelines that play inside another sequence rather than on their own. */
export const NESTED = { SALUTE, JACKPOT, FANFARE } as const;

/**
 * Each sequence's reduced-motion variant: the same news, as a plain fade of
 * the element that carries it. Fades take 120–200 ms; the still farewell
 * stays visible long enough to read before the score handoff.
 */
export const REDUCED: Readonly<Record<SequenceName, number>> = {
  /** The pad simply fades into your hands. */
  ARRIVAL: 120,
  /** The new slot's caret fades in. */
  SELECT: 120,
  /** The answer, its stamp and the lit cell fade in together. */
  LOCK: 160,
  /** The hint fades in: all five verified. */
  FULL_SCAN: 160,
  /** The hint and the dead lamp fade in. */
  MISS: 160,
  MISPLACED: 160,
  DUPLICATE: 160,
  /** A still thank-you, followed by the final round score. */
  COMPLETION: 1400,
  PROMPT_OUT: 160,
  ABANDON: 160,
  /** The result panel fades in. */
  HANDOFF: 200,
  /** The prompt fades in whole. */
  PROMPT_IN: 160,
  /** The pad dims. */
  TIME_UP: 160,
  /** The answer's pin and tag fade in where they rest, already green or red. */
  ESTIMATE: 160,
  /** The score card fades in. */
  SCORE: 200,
  /** The results fade in. */
  RESULTS: 200,
};

/** Beats that are spacings between repeated things rather than moments on the timeline. */
export const SPACING_BEATS = new Set([
  'slotStagger',
  'dockStagger',
  'sparkStagger',
  'rowStagger',
  'rowStaggerSlow',
  'flareStagger',
  'lockStagger',
  'streakStagger',
  'riseStagger',
  'ringStagger',
  'winkStagger',
  'puffStagger',
  'dripStagger',
  'popStagger',
]);

/** Printing time for `chars` letters, capped so long text never drags. */
export function typeDuration(chars: number): number {
  return Math.min(chars, DURATION.typeMaxChars) * DURATION.typeChar;
}
