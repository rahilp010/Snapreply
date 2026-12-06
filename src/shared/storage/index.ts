// src/shared/storage/index.ts
import { UserSettings, HistoryItem } from '../types';
import { encryptJson, decryptJson } from '../crypto';

export const DEFAULT_SETTINGS: UserSettings = {
  provider: 'nararouter', // NaraRouter (auto/bynara) as default for real & humanized answers
  apiKeys: {
    nararouter: '',
    openai: '',
    gemini: '',
    anthropic: '',
    custom: '',
  },
  customEndpoint: 'http://localhost:11434/v1',
  customModel: 'llama3:latest',
  selectedModels: {
    nararouter: 'auto/bynara',
    openai: 'gpt-4o-mini',
    gemini: 'gemini-1.5-flash',
    anthropic: 'claude-3-5-haiku-20241022',
  },
  defaultTone: 'friendly',
  defaultLength: 'short',
  lengthDefaultMigratedV1: true,
  defaultLanguage: 'Auto',
  customTonePrompt: '',
  theme: 'system',
  floatingActionEnabled: true,
  historyEnabled: true,
  autoCopy: false,
  autoGenerateOnQuestion: true,
  detectCopiedQuestions: true,
  onboardingCompleted: false,
};

const SETTINGS_KEY = 'snapreply_settings';
const HISTORY_KEY = 'snapreply_history';
const TRIAL_KEY = 'snapreply_daily_trial';

export const DAILY_TRIAL_LIMIT = 5;

export interface DailyTrialStatus {
  date: string;
  count: number;
  remaining: number;
  limit: number;
  isBlocked: boolean;
}

function getTodayDateString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isSnapyProvider(provider?: string): boolean {
  return !provider || provider === 'snapy' || provider === 'mock';
}

export function isGuestTrialMode(settings: UserSettings): boolean {
  // Trial limit applies ONLY to the built-in Snapy AI provider
  return isSnapyProvider(settings.provider);
}

export async function getDailyTrialStatus(): Promise<DailyTrialStatus> {
  const today = getTodayDateString();
  let count = 0;

  if (isChromeStorageAvailable()) {
    count = await new Promise<number>((resolve) => {
      chrome.storage.local.get([TRIAL_KEY], (result) => {
        const stored = result?.[TRIAL_KEY];
        if (stored && stored.date === today && typeof stored.count === 'number') {
          resolve(stored.count);
        } else {
          resolve(0);
        }
      });
    });
  } else {
    try {
      const raw = localStorage.getItem(TRIAL_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.date === today && typeof parsed?.count === 'number') {
          count = parsed.count;
        }
      }
    } catch {
      // Ignore storage error
    }
  }

  return {
    date: today,
    count,
    remaining: Math.max(0, DAILY_TRIAL_LIMIT - count),
    limit: DAILY_TRIAL_LIMIT,
    isBlocked: count >= DAILY_TRIAL_LIMIT,
  };
}

export async function incrementDailyTrialCount(): Promise<DailyTrialStatus> {
  const current = await getDailyTrialStatus();
  const nextCount = current.count + 1;
  const payload = { date: current.date, count: nextCount };

  if (isChromeStorageAvailable()) {
    await new Promise<void>((resolve) => {
      chrome.storage.local.set({ [TRIAL_KEY]: payload }, () => resolve());
    });
  } else {
    try {
      localStorage.setItem(TRIAL_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage error
    }
  }

  return {
    date: current.date,
    count: nextCount,
    remaining: Math.max(0, DAILY_TRIAL_LIMIT - nextCount),
    limit: DAILY_TRIAL_LIMIT,
    isBlocked: nextCount >= DAILY_TRIAL_LIMIT,
  };
}

// Safe storage access with localStorage fallback for web environments
const isChromeStorageAvailable = () => {
  return typeof chrome !== 'undefined' && Boolean(chrome?.storage?.local);
};

function mergeSettings(stored?: Partial<UserSettings> | null): UserSettings {
  if (!stored) return DEFAULT_SETTINGS;
  const needsShortDefaultMigration = !stored.lengthDefaultMigratedV1;
  const resolvedLength =
    needsShortDefaultMigration || stored.defaultLength === 'detailed'
      ? 'short'
      : stored.defaultLength || 'short';

  return {
    ...DEFAULT_SETTINGS,
    ...stored,
    defaultLength: resolvedLength,
    lengthDefaultMigratedV1: true,
    apiKeys: { ...DEFAULT_SETTINGS.apiKeys, ...(stored.apiKeys || {}) },
    selectedModels: { ...DEFAULT_SETTINGS.selectedModels, ...(stored.selectedModels || {}) },
  };
}

export async function getSettings(): Promise<UserSettings> {
  if (isChromeStorageAvailable()) {
    return new Promise((resolve) => {
      chrome.storage.local.get([SETTINGS_KEY], async (result) => {
        try {
          if (result && result[SETTINGS_KEY]) {
            const stored = await decryptJson<Partial<UserSettings>>(result[SETTINGS_KEY]);
            const merged = mergeSettings(stored);
            if (stored && !stored.lengthDefaultMigratedV1) {
              const encrypted = await encryptJson(merged);
              chrome.storage.local.set({ [SETTINGS_KEY]: encrypted });
            }
            resolve(merged);
            return;
          }
        } catch {
          // Ignore decryption/parse errors
        }
        resolve(DEFAULT_SETTINGS);
      });
    });
  }

  // Fallback to localStorage
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const parsed = await decryptJson<Partial<UserSettings>>(raw);
      const merged = mergeSettings(parsed);
      if (parsed && !parsed.lengthDefaultMigratedV1) {
        localStorage.setItem(SETTINGS_KEY, await encryptJson(merged));
      }
      return merged;
    }
  } catch {
    // Ignore error
  }
  return DEFAULT_SETTINGS;
}

export async function saveSettings(settings: Partial<UserSettings>): Promise<UserSettings> {
  const current = await getSettings();
  const updated: UserSettings = { ...current, ...settings, lengthDefaultMigratedV1: true };
  const encrypted = await encryptJson(updated);

  if (isChromeStorageAvailable()) {
    await new Promise<void>((resolve) => {
      chrome.storage.local.set({ [SETTINGS_KEY]: encrypted }, () => resolve());
    });
  } else {
    try {
      localStorage.setItem(SETTINGS_KEY, encrypted);
    } catch {
      // Ignore error
    }
  }

  return updated;
}

export async function getHistory(): Promise<HistoryItem[]> {
  if (isChromeStorageAvailable()) {
    return new Promise((resolve) => {
      chrome.storage.local.get([HISTORY_KEY], async (result) => {
        try {
          const decoded = await decryptJson<HistoryItem[]>(result?.[HISTORY_KEY]);
          resolve(Array.isArray(decoded) ? decoded : []);
        } catch {
          resolve([]);
        }
      });
    });
  }

  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (raw) {
      const decoded = await decryptJson<HistoryItem[]>(raw);
      return Array.isArray(decoded) ? decoded : [];
    }
  } catch {
    // Ignore error
  }
  return [];
}

export async function addHistoryItem(item: Omit<HistoryItem, 'id' | 'timestamp'>): Promise<HistoryItem[]> {
  const settings = await getSettings();
  if (!settings.historyEnabled) return [];

  const history = await getHistory();
  const newItem: HistoryItem = {
    ...item,
    id: `hist_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    timestamp: Date.now(),
  };

  // Keep max 50 items locally (encrypted)
  const updatedHistory = [newItem, ...history].slice(0, 50);
  const encryptedHistory = await encryptJson(updatedHistory);

  if (isChromeStorageAvailable()) {
    await new Promise<void>((resolve) => {
      chrome.storage.local.set({ [HISTORY_KEY]: encryptedHistory }, () => resolve());
    });
  } else {
    try {
      localStorage.setItem(HISTORY_KEY, encryptedHistory);
    } catch {
      // Ignore error
    }
  }

  return updatedHistory;
}

export async function deleteHistoryItem(id: string): Promise<HistoryItem[]> {
  const history = await getHistory();
  const updated = history.filter((item) => item.id !== id);
  const encryptedHistory = await encryptJson(updated);

  if (isChromeStorageAvailable()) {
    await new Promise<void>((resolve) => {
      chrome.storage.local.set({ [HISTORY_KEY]: encryptedHistory }, () => resolve());
    });
  } else {
    try {
      localStorage.setItem(HISTORY_KEY, encryptedHistory);
    } catch {
      // Ignore error
    }
  }

  return updated;
}

export async function clearHistory(): Promise<void> {
  if (isChromeStorageAvailable()) {
    await new Promise<void>((resolve) => {
      chrome.storage.local.remove([HISTORY_KEY], () => resolve());
    });
  } else {
    try {
      localStorage.removeItem(HISTORY_KEY);
    } catch {
      // Ignore error
    }
  }
}

export async function clearAllLocalData(): Promise<void> {
  if (isChromeStorageAvailable()) {
    await new Promise<void>((resolve) => {
      chrome.storage.local.clear(() => resolve());
    });
  } else {
    try {
      localStorage.clear();
    } catch {
      // Ignore error
    }
  }
}

// Watch settings updates
export function onSettingsChanged(callback: (settings: UserSettings) => void): () => void {
  if (isChromeStorageAvailable()) {
    const listener = async (changes: { [key: string]: chrome.storage.StorageChange }, areaName: string) => {
      if (areaName === 'local' && changes[SETTINGS_KEY]) {
        try {
          const decoded = await decryptJson<Partial<UserSettings>>(changes[SETTINGS_KEY].newValue);
          callback(mergeSettings(decoded));
        } catch {
          callback(DEFAULT_SETTINGS);
        }
      }
    };
    chrome.storage.onChanged.addListener(listener);
    return () => chrome.storage.onChanged.removeListener(listener);
  }

  const storageHandler = async (e: StorageEvent) => {
    if (e.key === SETTINGS_KEY && e.newValue) {
      try {
        const decoded = await decryptJson<Partial<UserSettings>>(e.newValue);
        callback(mergeSettings(decoded));
      } catch {
        // Ignore
      }
    }
  };
  window.addEventListener('storage', storageHandler);
  return () => window.removeEventListener('storage', storageHandler);
}
