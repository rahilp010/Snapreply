// src/shared/supabase/config.ts

export interface SupabaseConfig {
  url: string;
  anonKey: string;
}

const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env || {};

/**
 * Confidential Supabase project configuration loaded strictly from `.env` at build time:
 * - VITE_SUPABASE_URL
 * - VITE_SUPABASE_ANON_KEY
 */
export const SUPABASE_ENV_CONFIG: SupabaseConfig = {
  url: (metaEnv.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, ''),
  anonKey: (metaEnv.VITE_SUPABASE_ANON_KEY || '').trim(),
};
