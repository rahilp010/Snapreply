// src/shared/supabase/index.ts
import { SUPABASE_ENV_CONFIG, SupabaseConfig } from './config';
import { DAILY_TRIAL_LIMIT, DailyTrialStatus } from '../storage';
import { encryptJson, decryptJson } from '../crypto';

const SUPABASE_SESSION_KEY = 'snapreply_supabase_session';

export interface SupabaseUserSession {
  uid: string;
  email: string;
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}

const isChromeStorage = () =>
  typeof chrome !== 'undefined' && Boolean(chrome?.storage?.local);

async function storageGet<T>(key: string): Promise<T | null> {
  if (isChromeStorage()) {
    return new Promise((resolve) => {
      chrome.storage.local.get([key], async (res) => {
        try {
          resolve(await decryptJson<T>(res?.[key]));
        } catch {
          resolve(null);
        }
      });
    });
  }
  try {
    const raw = localStorage.getItem(key);
    return raw ? await decryptJson<T>(raw) : null;
  } catch {
    return null;
  }
}

async function storageSet<T>(key: string, value: T): Promise<void> {
  const encrypted = await encryptJson(value);
  if (isChromeStorage()) {
    await new Promise<void>((resolve) => {
      chrome.storage.local.set({ [key]: encrypted }, () => resolve());
    });
    return;
  }
  try {
    localStorage.setItem(key, encrypted);
  } catch {
    // Ignore storage error
  }
}

async function storageRemove(key: string): Promise<void> {
  if (isChromeStorage()) {
    await new Promise<void>((resolve) => {
      chrome.storage.local.remove([key], () => resolve());
    });
    return;
  }
  try {
    localStorage.removeItem(key);
  } catch {
    // Ignore storage error
  }
}

function getTodayDateString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export async function getSupabaseConfig(): Promise<SupabaseConfig> {
  return SUPABASE_ENV_CONFIG;
}

export async function isSupabaseConfigured(): Promise<boolean> {
  return Boolean(SUPABASE_ENV_CONFIG.url && SUPABASE_ENV_CONFIG.anonKey);
}

export async function getAuthSession(): Promise<SupabaseUserSession | null> {
  return storageGet<SupabaseUserSession>(SUPABASE_SESSION_KEY);
}

export async function signOutSupabase(): Promise<void> {
  await storageRemove(SUPABASE_SESSION_KEY);
}

export async function signInWithSupabase(
  email: string,
  password: string
): Promise<SupabaseUserSession> {
  const cfg = await getSupabaseConfig();
  if (!cfg.url || !cfg.anonKey) {
    throw new Error('Supabase is not configured. Add Supabase URL & Anon Key in Settings.');
  }

  const res = await fetch(`${cfg.url}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: cfg.anonKey,
    },
    body: JSON.stringify({ email: email.trim(), password }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error_description || data?.msg || data?.message || 'Sign in failed.');
  }

  const expiresInSec = Number(data.expires_in || 3600);
  const session: SupabaseUserSession = {
    uid: data.user?.id,
    email: data.user?.email || email.trim(),
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: Date.now() + expiresInSec * 1000,
  };
  await storageSet(SUPABASE_SESSION_KEY, session);
  return session;
}

export async function signUpWithSupabase(
  email: string,
  password: string
): Promise<SupabaseUserSession> {
  const cfg = await getSupabaseConfig();
  if (!cfg.url || !cfg.anonKey) {
    throw new Error('Supabase is not configured. Add Supabase URL & Anon Key in Settings.');
  }

  const res = await fetch(`${cfg.url}/auth/v1/signup`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: cfg.anonKey,
    },
    body: JSON.stringify({ email: email.trim(), password }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error_description || data?.msg || data?.message || 'Sign up failed.');
  }

  if (!data.access_token) {
    throw new Error('Account created! Please confirm your email, then sign in.');
  }

  const expiresInSec = Number(data.expires_in || 3600);
  const session: SupabaseUserSession = {
    uid: data.user?.id,
    email: data.user?.email || email.trim(),
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: Date.now() + expiresInSec * 1000,
  };
  await storageSet(SUPABASE_SESSION_KEY, session);
  return session;
}

async function getValidAccessToken(
  session: SupabaseUserSession,
  cfg: SupabaseConfig
): Promise<SupabaseUserSession> {
  if (Date.now() < session.expiresAt - 60_000) {
    return session;
  }

  const res = await fetch(`${cfg.url}/auth/v1/token?grant_type=refresh_token`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: cfg.anonKey,
    },
    body: JSON.stringify({ refresh_token: session.refreshToken }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    await signOutSupabase();
    throw new Error('Session expired. Please sign in again to continue using Snapy AI.');
  }

  const updated: SupabaseUserSession = {
    uid: data.user?.id || session.uid,
    email: data.user?.email || session.email,
    accessToken: data.access_token,
    refreshToken: data.refresh_token || session.refreshToken,
    expiresAt: Date.now() + Number(data.expires_in || 3600) * 1000,
  };
  await storageSet(SUPABASE_SESSION_KEY, updated);
  return updated;
}

/**
 * Reads the logged-in user's daily Snapy AI trial count from Supabase (`snapreply_trials` table).
 */
export async function getSupabaseDailyTrialStatus(): Promise<DailyTrialStatus | null> {
  const cfg = await getSupabaseConfig();
  if (!cfg.url || !cfg.anonKey) return null;

  const rawSession = await getAuthSession();
  if (!rawSession) return null;

  const session = await getValidAccessToken(rawSession, cfg);
  const today = getTodayDateString();

  const res = await fetch(
    `${cfg.url}/rest/v1/snapreply_trials?user_id=eq.${encodeURIComponent(session.uid)}&select=trial_date,count`,
    {
      headers: {
        apikey: cfg.anonKey,
        Authorization: `Bearer ${session.accessToken}`,
      },
    }
  );

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.message || 'Failed to read Snapy AI trial quota from Supabase.');
  }

  const rows = (await res.json()) as Array<{ trial_date?: string; count?: number }>;
  const row = rows?.[0];
  const count = row && row.trial_date === today ? Number(row.count || 0) : 0;

  return {
    date: today,
    count,
    remaining: Math.max(0, DAILY_TRIAL_LIMIT - count),
    limit: DAILY_TRIAL_LIMIT,
    isBlocked: count >= DAILY_TRIAL_LIMIT,
  };
}

/**
 * Increments the logged-in user's daily Snapy AI trial count in Supabase (`snapreply_trials` table).
 */
export async function incrementSupabaseDailyTrialCount(): Promise<DailyTrialStatus> {
  const cfg = await getSupabaseConfig();
  if (!cfg.url || !cfg.anonKey) {
    throw new Error('Supabase is not configured.');
  }

  const rawSession = await getAuthSession();
  if (!rawSession) {
    throw new Error('Please sign in to use Snapy AI.');
  }

  const session = await getValidAccessToken(rawSession, cfg);
  const current = await getSupabaseDailyTrialStatus();
  const today = getTodayDateString();
  const nextCount = (current?.count || 0) + 1;

  const res = await fetch(`${cfg.url}/rest/v1/snapreply_trials?on_conflict=user_id`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: cfg.anonKey,
      Authorization: `Bearer ${session.accessToken}`,
      Prefer: 'resolution=merge-duplicates,return=representation',
    },
    body: JSON.stringify({
      user_id: session.uid,
      email: session.email,
      trial_date: today,
      count: nextCount,
    }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.message || 'Failed to update Snapy AI trial quota in Supabase.');
  }

  return {
    date: today,
    count: nextCount,
    remaining: Math.max(0, DAILY_TRIAL_LIMIT - nextCount),
    limit: DAILY_TRIAL_LIMIT,
    isBlocked: nextCount >= DAILY_TRIAL_LIMIT,
  };
}
