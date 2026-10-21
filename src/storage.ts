/**
 * Only scores, today's progress and an anonymous player session are stored;
 * guesses never leave the device.
 */
import { isScore } from './game/distribution';
import { isDateKey } from './game/schedule';

export interface CompletedRound {
  readonly id: string;
  /** The local date the round was played: it is compared with that day's other rounds. */
  readonly date: string;
  readonly score: number;
}

export interface StoredRound extends CompletedRound {
  readonly sent: boolean;
}

export interface Player {
  readonly uid: string;
  readonly refreshToken: string;
}

export interface StoragePort {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const STORAGE_KEYS = {
  rounds: 'probe.round-scores.v2',
  player: 'probe.player.v1',
  days: 'probe.days.v1',
} as const;
export const MAX_STORED_ROUNDS = 100;

interface Memory {
  values: Map<string, string>;
  /** A failed write must remain readable even when the disk still holds an older value. */
  pending: Set<string>;
}

const unavailable: Memory = { values: new Map(), pending: new Set() };
const memories = new WeakMap<StoragePort, Memory>();

function browserStorage(): StoragePort | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

function memoryFor(storage: StoragePort | null): Memory {
  if (!storage) return unavailable;
  let memory = memories.get(storage);
  if (!memory) {
    memory = { values: new Map(), pending: new Set() };
    memories.set(storage, memory);
  }
  return memory;
}

function read(key: string, storage: StoragePort | null): string | null {
  const memory = memoryFor(storage);
  if (!storage || memory.pending.has(key)) return memory.values.get(key) ?? null;
  try {
    const value = storage.getItem(key);
    if (value === null) memory.values.delete(key);
    else memory.values.set(key, value);
    return value;
  } catch {
    return memory.values.get(key) ?? null;
  }
}

function write(key: string, value: unknown, storage: StoragePort | null): void {
  const serialized = JSON.stringify(value);
  const memory = memoryFor(storage);
  memory.values.set(key, serialized);
  memory.pending.add(key);
  if (!storage) return;
  try {
    storage.setItem(key, serialized);
    memory.pending.delete(key);
  } catch {
    // Private mode, quota limits, and blocked storage still leave this session usable.
  }
}

function parse(value: string | null): unknown {
  if (value === null) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function safeId(value: unknown, max = 80): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= max && /^[A-Za-z0-9_-]+$/.test(value);
}

/** Oldest to newest. Keep the latest result and pending uploads before older sent records. */
function validatedRounds(value: unknown): StoredRound[] {
  if (!Array.isArray(value)) return [];
  const unique = new Map<string, StoredRound>();
  for (const entry of value) {
    if (!object(entry) || !safeId(entry.id) || !isDateKey(entry.date) || !isScore(entry.score) || typeof entry.sent !== 'boolean') continue;
    const previous = unique.get(entry.id);
    if (!previous) unique.set(entry.id, { id: entry.id, date: entry.date, score: entry.score, sent: entry.sent });
    else if (previous.score === entry.score && entry.sent) unique.set(entry.id, { ...previous, sent: true });
  }
  const rounds = [...unique.values()];
  if (rounds.length <= MAX_STORED_ROUNDS) return rounds;
  const latest = rounds[rounds.length - 1]!;
  const keep = new Set([latest.id]);
  for (let i = rounds.length - 1; i >= 0 && keep.size < MAX_STORED_ROUNDS; i--) {
    if (!rounds[i]!.sent) keep.add(rounds[i]!.id);
  }
  for (let i = rounds.length - 1; i >= 0 && keep.size < MAX_STORED_ROUNDS; i--) keep.add(rounds[i]!.id);
  return rounds.filter((round) => keep.has(round.id));
}

export function loadRounds(storage: StoragePort | null = browserStorage()): StoredRound[] {
  return validatedRounds(parse(read(STORAGE_KEYS.rounds, storage)));
}

export function saveRounds(rounds: readonly StoredRound[], storage: StoragePort | null = browserStorage()): void {
  write(STORAGE_KEYS.rounds, validatedRounds(rounds), storage);
}

function validatedPlayer(value: unknown): Player | null {
  if (!object(value) || !safeId(value.uid, 128)) return null;
  const token = value.refreshToken;
  if (typeof token !== 'string' || token.length === 0 || token.length > 8192 || /\s|[\u0000-\u001f\u007f]/.test(token)) return null;
  return { uid: value.uid, refreshToken: token };
}

export function loadPlayer(storage: StoragePort | null = browserStorage()): Player | null {
  return validatedPlayer(parse(read(STORAGE_KEYS.player, storage)));
}

export function savePlayer(player: Player | null, storage: StoragePort | null = browserStorage()): void {
  write(STORAGE_KEYS.player, validatedPlayer(player), storage);
}

/** A rank or estimate prompt in progress when the page closed. Its clock kept running. */
export interface SavedLive {
  /** Every guess judged so far on a rank prompt, replayed through the rules on restore. */
  readonly guesses: readonly string[];
  /** The estimate being entered, so a clock that ran out while away still scores it. */
  readonly draft: string;
  /** When the prompt's clock runs out (epoch ms). */
  readonly deadline: number;
}

/** Today's round so far: a reload resumes it, and a finished round stays finished until midnight. */
export interface SavedDay {
  readonly date: string;
  /** The day's prompts when it was saved ("r12 e40 ..."). A save for a different lineup starts over. */
  readonly lineup: string;
  readonly roundId: string;
  /** Each finished prompt's result, checked against the day's prompts when restored. */
  readonly results: readonly unknown[];
  readonly live: SavedLive | null;
}

const MAX_GUESSES = 200;
const MAX_TEXT = 80;

function validatedLive(value: unknown): SavedLive | null {
  if (!object(value)) return null;
  const { guesses, draft, deadline } = value;
  if (!Array.isArray(guesses) || guesses.length > MAX_GUESSES) return null;
  if (!guesses.every((g) => typeof g === 'string' && g.length <= MAX_TEXT)) return null;
  if (typeof draft !== 'string' || draft.length > MAX_TEXT) return null;
  if (typeof deadline !== 'number' || !Number.isFinite(deadline)) return null;
  return { guesses: [...guesses] as string[], draft, deadline };
}

function validatedDay(value: unknown): SavedDay | null {
  if (!object(value) || !isDateKey(value.date) || !safeId(value.roundId) || !Array.isArray(value.results)) return null;
  const { lineup } = value;
  if (typeof lineup !== 'string' || lineup.length > MAX_TEXT * 4 || !/^[re0-9 ]*$/.test(lineup)) return null;
  const live = value.live === null ? null : validatedLive(value.live);
  if (value.live !== null && !live) return null;
  return { date: value.date, lineup, roundId: value.roundId, results: value.results, live };
}

/** Saves for the most recent dates are kept, so an old tab or a preview never wipes today's. */
export const MAX_SAVED_DAYS = 3;

function savedDays(storage: StoragePort | null): SavedDay[] {
  const value = parse(read(STORAGE_KEYS.days, storage));
  if (!Array.isArray(value)) return [];
  const byDate = new Map<string, SavedDay>();
  for (const entry of value) {
    const day = validatedDay(entry);
    if (day) byDate.set(day.date, day);
  }
  return [...byDate.values()];
}

/** The saved progress for `date`, or null when there is none. */
export function loadDay(date: string, storage: StoragePort | null = browserStorage()): SavedDay | null {
  return savedDays(storage).find((day) => day.date === date) ?? null;
}

export function saveDay(day: SavedDay, storage: StoragePort | null = browserStorage()): void {
  const valid = validatedDay(day);
  if (!valid) return;
  const days = [valid, ...savedDays(storage).filter((d) => d.date !== valid.date)]
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
    .slice(0, MAX_SAVED_DAYS);
  write(STORAGE_KEYS.days, days, storage);
}
