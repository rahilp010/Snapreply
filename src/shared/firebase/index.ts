// src/shared/firebase/index.ts
import { DEFAULT_FIREBASE_CONFIG, FirebaseConfig } from './config';
import { DAILY_TRIAL_LIMIT, DailyTrialStatus } from '../storage';

const FIREBASE_CONFIG_KEY = 'snapreply_firebase_config';
const FIREBASE_SESSION_KEY = 'snapreply_firebase_session';

export interface FirebaseUserSession {
  uid: string;
  email: string;
  idToken: string;
  refreshToken: string;
  expiresAt: number;
}

const isChromeStorage = () =>
  typeof chrome !== 'undefined' && Boolean(chrome?.storage?.local);

async function storageGet<T>(key: string): Promise<T | null> {
  if (isChromeStorage()) {
    return new Promise((resolve) => {
      chrome.storage.local.get([key], (res) => {
        resolve((res?.[key] as T) ?? null);
      });
    });
  }
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

async function storageSet<T>(key: string, value: T): Promise<void> {
  if (isChromeStorage()) {
    await new Promise<void>((resolve) => {
      chrome.storage.local.set({ [key]: value }, () => resolve());
    });
    return;
  }
  try {
    localStorage.setItem(key, JSON.stringify(value));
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

export async function getFirebaseConfig(): Promise<FirebaseConfig> {
  if (DEFAULT_FIREBASE_CONFIG.apiKey && DEFAULT_FIREBASE_CONFIG.projectId) {
    return DEFAULT_FIREBASE_CONFIG;
  }
  const stored = await storageGet<FirebaseConfig>(FIREBASE_CONFIG_KEY);
  return {
    apiKey: stored?.apiKey?.trim() || DEFAULT_FIREBASE_CONFIG.apiKey.trim(),
    projectId: stored?.projectId?.trim() || DEFAULT_FIREBASE_CONFIG.projectId.trim(),
  };
}

export async function saveFirebaseConfig(config: FirebaseConfig): Promise<void> {
  await storageSet(FIREBASE_CONFIG_KEY, {
    apiKey: config.apiKey.trim(),
    projectId: config.projectId.trim(),
  });
}

export async function isFirebaseConfigured(): Promise<boolean> {
  const cfg = await getFirebaseConfig();
  return Boolean(cfg.apiKey && cfg.projectId);
}

export async function getAuthSession(): Promise<FirebaseUserSession | null> {
  return storageGet<FirebaseUserSession>(FIREBASE_SESSION_KEY);
}

export async function signOutFirebase(): Promise<void> {
  await storageRemove(FIREBASE_SESSION_KEY);
}

function mapFirebaseAuthError(code?: string): string {
  switch (code) {
    case 'EMAIL_NOT_FOUND':
    case 'INVALID_LOGIN_CREDENTIALS':
      return 'Invalid email or password.';
    case 'INVALID_PASSWORD':
      return 'Incorrect password.';
    case 'EMAIL_EXISTS':
      return 'An account with this email already exists.';
    case 'WEAK_PASSWORD : Password should be at least 6 characters':
    case 'WEAK_PASSWORD':
      return 'Password must be at least 6 characters.';
    case 'INVALID_EMAIL':
      return 'Please enter a valid email address.';
    case 'TOO_MANY_ATTEMPTS_TRY_LATER':
      return 'Too many attempts. Please try again later.';
    default:
      return code || 'Authentication failed. Please try again.';
  }
}

export async function signInWithFirebase(
  email: string,
  password: string
): Promise<FirebaseUserSession> {
  const cfg = await getFirebaseConfig();
  if (!cfg.apiKey || !cfg.projectId) {
    throw new Error('Firebase is not configured. Add Firebase API Key & Project ID in Settings.');
  }

  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(cfg.apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email.trim(), password, returnSecureToken: true }),
    }
  );

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(mapFirebaseAuthError(data?.error?.message));
  }

  const expiresInSec = Number(data.expiresIn || 3600);
  const session: FirebaseUserSession = {
    uid: data.localId,
    email: data.email,
    idToken: data.idToken,
    refreshToken: data.refreshToken,
    expiresAt: Date.now() + expiresInSec * 1000,
  };
  await storageSet(FIREBASE_SESSION_KEY, session);
  return session;
}

export async function signUpWithFirebase(
  email: string,
  password: string
): Promise<FirebaseUserSession> {
  const cfg = await getFirebaseConfig();
  if (!cfg.apiKey || !cfg.projectId) {
    throw new Error('Firebase is not configured. Add Firebase API Key & Project ID in Settings.');
  }

  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${encodeURIComponent(cfg.apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email.trim(), password, returnSecureToken: true }),
    }
  );

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(mapFirebaseAuthError(data?.error?.message));
  }

  const expiresInSec = Number(data.expiresIn || 3600);
  const session: FirebaseUserSession = {
    uid: data.localId,
    email: data.email,
    idToken: data.idToken,
    refreshToken: data.refreshToken,
    expiresAt: Date.now() + expiresInSec * 1000,
  };
  await storageSet(FIREBASE_SESSION_KEY, session);
  return session;
}

async function getValidIdToken(session: FirebaseUserSession, apiKey: string): Promise<FirebaseUserSession> {
  if (Date.now() < session.expiresAt - 60_000) {
    return session;
  }

  const res = await fetch(
    `https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(session.refreshToken)}`,
    }
  );

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.id_token) {
    await signOutFirebase();
    throw new Error('Session expired. Please sign in again to continue using Snapy AI.');
  }

  const updated: FirebaseUserSession = {
    uid: data.user_id || session.uid,
    email: session.email,
    idToken: data.id_token,
    refreshToken: data.refresh_token || session.refreshToken,
    expiresAt: Date.now() + Number(data.expires_in || 3600) * 1000,
  };
  await storageSet(FIREBASE_SESSION_KEY, updated);
  return updated;
}

/**
 * Reads the logged-in user's daily Snapy AI trial count from Cloud Firestore.
 */
export async function getFirebaseDailyTrialStatus(): Promise<DailyTrialStatus | null> {
  const cfg = await getFirebaseConfig();
  if (!cfg.apiKey || !cfg.projectId) return null;

  const rawSession = await getAuthSession();
  if (!rawSession) return null;

  const session = await getValidIdToken(rawSession, cfg.apiKey);
  const today = getTodayDateString();
  const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/(default)/documents/snapreply_trials/${encodeURIComponent(session.uid)}`;

  const res = await fetch(docUrl, {
    headers: { Authorization: `Bearer ${session.idToken}` },
  });

  if (res.status === 404) {
    return {
      date: today,
      count: 0,
      remaining: DAILY_TRIAL_LIMIT,
      limit: DAILY_TRIAL_LIMIT,
      isBlocked: false,
    };
  }

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.error?.message || 'Failed to read Snapy AI trial quota from Firebase.');
  }

  const doc = await res.json();
  const storedDate = doc?.fields?.date?.stringValue || '';
  const storedCount = Number(doc?.fields?.count?.integerValue || 0);
  const count = storedDate === today ? storedCount : 0;

  return {
    date: today,
    count,
    remaining: Math.max(0, DAILY_TRIAL_LIMIT - count),
    limit: DAILY_TRIAL_LIMIT,
    isBlocked: count >= DAILY_TRIAL_LIMIT,
  };
}

/**
 * Increments the logged-in user's daily Snapy AI trial count in Cloud Firestore.
 */
export async function incrementFirebaseDailyTrialCount(): Promise<DailyTrialStatus> {
  const cfg = await getFirebaseConfig();
  if (!cfg.apiKey || !cfg.projectId) {
    throw new Error('Firebase is not configured.');
  }

  const rawSession = await getAuthSession();
  if (!rawSession) {
    throw new Error('Please sign in to use Snapy AI.');
  }

  const session = await getValidIdToken(rawSession, cfg.apiKey);
  const current = await getFirebaseDailyTrialStatus();
  const today = getTodayDateString();
  const nextCount = (current?.count || 0) + 1;

  const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/(default)/documents/snapreply_trials/${encodeURIComponent(session.uid)}?updateMask.fieldPaths=date&updateMask.fieldPaths=count&updateMask.fieldPaths=email`;

  const res = await fetch(docUrl, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.idToken}`,
    },
    body: JSON.stringify({
      fields: {
        date: { stringValue: today },
        count: { integerValue: String(nextCount) },
        email: { stringValue: session.email },
      },
    }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.error?.message || 'Failed to update Snapy AI trial quota in Firebase.');
  }

  return {
    date: today,
    count: nextCount,
    remaining: Math.max(0, DAILY_TRIAL_LIMIT - nextCount),
    limit: DAILY_TRIAL_LIMIT,
    isBlocked: nextCount >= DAILY_TRIAL_LIMIT,
  };
}
