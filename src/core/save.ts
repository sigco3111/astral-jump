import { SAVE_KEY, SETTINGS_KEY } from '../config';
import {
  activeProfile as findActive,
  createProfile as createInBook,
  deleteProfile as deleteInBook,
  openBook,
  profileKey,
  renameProfile as renameInBook,
  selectProfile as selectInBook,
  type Profile,
  type ProfileBook,
  type Store,
} from './profiles';
import { addRun, board, forgetPlayer, type BoardRow } from './leaderboard';
import { summarise, type ProfileSummary } from './players';
import type { SaveData, Settings } from '../types';

const DEFAULT_SETTINGS: Settings = { mute: false, language: 'ko' };

/**
 * Settings fields that belong to the player, not to the machine: they travel
 * with the profile. Mute and language stay device-wide.
 */
const LEGACY: {
  saveKey: string;
  settingsKey: string;
  progressFields: readonly string[];
  name: string;
} = {
  saveKey: SAVE_KEY,
  settingsKey: SETTINGS_KEY,
  progressFields: [
    'bestTimeMs',
    'bonusUnlocked',
    'completedLevels',
    'unlockedLevels',
    'collectedShards',
  ],
  name: 'Jugador 1',
};

/** Private mode and full quotas still play, they just forget on reload. */
const cache = new Map<string, string>();
const store: Store = {
  getItem(key) {
    try {
      const raw = localStorage.getItem(key);
      if (raw !== null) return raw;
    } catch {
      // Fall through to the session copy.
    }
    return cache.get(key) ?? null;
  },
  setItem(key, value) {
    cache.set(key, value);
    try {
      localStorage.setItem(key, value);
    } catch {
      // Keep the session copy only.
    }
  },
  removeItem(key) {
    cache.delete(key);
    try {
      localStorage.removeItem(key);
    } catch {
      // Nothing else to clear.
    }
  },
};

function book(): ProfileBook {
  return openBook(store, LEGACY);
}

function activeId(): string | null {
  const current = book();
  return findActive(current)?.id ?? null;
}

function read<T>(key: string): T | null {
  try {
    const raw = store.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  store.setItem(key, JSON.stringify(value));
}

// ---------------------------------------------------------------------------
// Players
// ---------------------------------------------------------------------------

export function profiles(): Profile[] {
  return book().profiles;
}

export function activeProfile(): Profile | null {
  return findActive(book());
}

export function hasProfile(): boolean {
  return activeProfile() !== null;
}

export function createProfile(name: string): Profile | null {
  return createInBook(store, name);
}

export function selectProfile(id: string): Profile | null {
  return selectInBook(store, id);
}

export function renameProfile(id: string, name: string): Profile | null {
  return renameInBook(store, id, name);
}

export function deleteProfile(id: string): void {
  deleteInBook(store, id);
  forgetPlayer(store, id);
}

export function profileSummary(id: string): ProfileSummary {
  const progress = read<Partial<Settings>>(profileKey(id, 'progress')) ?? {};
  const save = read<SaveData>(profileKey(id, 'save'));
  const record = board(store, [{ id, name: '', bestMs: 0 }])[0];
  return summarise(progress, save?.version === 1 ? save : null, record?.character ?? null);
}

/** Logs a finished run of the active player on the local board. */
export function recordRun(character: string, timeMs: number, shards: number, rooms: number): void {
  const id = activeId();
  if (id) addRun(store, { playerId: id, character, timeMs, shards, rooms });
}

export function leaderboard(): BoardRow[] {
  return board(
    store,
    profiles().map(({ id, name }) => {
      const { bestMs, bestRooms } = profileSummary(id);
      return { id, name, bestMs, bestRooms };
    })
  );
}

// ---------------------------------------------------------------------------
// Settings: device-wide mute and language, player-wide progress
// ---------------------------------------------------------------------------

export function loadSettings(): Settings {
  const device = read<Partial<Settings>>(SETTINGS_KEY) ?? {};
  const id = activeId();
  const progress = id ? read<Partial<Settings>>(profileKey(id, 'progress')) ?? {} : {};
  return {
    mute: device.mute ?? DEFAULT_SETTINGS.mute,
    language: device.language ?? DEFAULT_SETTINGS.language,
    bestTimeMs: progress.bestTimeMs,
    bestRooms: progress.bestRooms,
    musicVolume: device.musicVolume ?? 1,
    sfxVolume: device.sfxVolume ?? 1,
    bonusUnlocked: progress.bonusUnlocked,
    completedLevels: progress.completedLevels,
    unlockedLevels: progress.unlockedLevels,
    collectedShards: progress.collectedShards,
  };
}

export function saveSettings(settings: Settings): void {
  write(SETTINGS_KEY, {
    mute: settings.mute,
    language: settings.language,
    musicVolume: settings.musicVolume,
    sfxVolume: settings.sfxVolume,
  });
  const id = activeId();
  if (!id) return;
  write(profileKey(id, 'progress'), {
    bestTimeMs: settings.bestTimeMs,
    bestRooms: settings.bestRooms,
    bonusUnlocked: settings.bonusUnlocked,
    completedLevels: settings.completedLevels,
    unlockedLevels: settings.unlockedLevels,
    collectedShards: settings.collectedShards,
  });
}

// ---------------------------------------------------------------------------
// The run
// ---------------------------------------------------------------------------

export function loadSave(): SaveData | null {
  const id = activeId();
  if (!id) return null;
  const save = read<SaveData>(profileKey(id, 'save'));
  if (!save || save.version !== 1) return null;
  return save;
}

export function writeSave(save: SaveData): void {
  const id = activeId();
  if (!id) return;
  write(profileKey(id, 'save'), save);
}

export function eraseSave(): void {
  const id = activeId();
  if (!id) return;
  store.removeItem(profileKey(id, 'save'));
}
