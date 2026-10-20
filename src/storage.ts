/** Only scores and an anonymous player session are stored; guesses never leave the game. */
import { isScore } from './game/distribution';

export interface CompletedRound {
  readonly id: string;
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
  rounds: 'probe.round-scores.v1',
  player: 'probe.player.v1',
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
    if (!object(entry) || !safeId(entry.id) || !isScore(entry.score) || typeof entry.sent !== 'boolean') continue;
    const previous = unique.get(entry.id);
    if (!previous) unique.set(entry.id, { id: entry.id, score: entry.score, sent: entry.sent });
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
