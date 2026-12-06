// src/shared/components/SnapyAuthCard.tsx
import React, { useState } from 'react';
import { LogIn, UserPlus, LogOut, RefreshCw, AlertCircle, Sparkles } from 'lucide-react';
import {
  SupabaseUserSession,
  signInWithSupabase,
  signUpWithSupabase,
  signOutSupabase,
} from '../supabase';
import { DailyTrialStatus } from '../storage';
import { TrialResetTimer } from './TrialResetTimer';

interface SnapyAuthCardProps {
  session: SupabaseUserSession | null;
  trialStatus: DailyTrialStatus | null;
  isBackendReady: boolean;
  compact?: boolean;
  onAuthChange: (session: SupabaseUserSession | null) => void;
  onOpenSettings?: () => void;
}

export const SnapyAuthCard: React.FC<SnapyAuthCardProps> = ({
  session,
  trialStatus,
  isBackendReady,
  compact = false,
  onAuthChange,
  onOpenSettings,
}) => {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) {
      setError('Please enter your email and password.');
      return;
    }

    setLoading(true);
    setError('');
    try {
      const nextSession =
        mode === 'signin'
          ? await signInWithSupabase(email, password)
          : await signUpWithSupabase(email, password);
      onAuthChange(nextSession);
      setPassword('');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const handleSignOut = async () => {
    await signOutSupabase();
    onAuthChange(null);
  };

  if (!isBackendReady) {
    return (
      <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 space-y-1.5 text-xs">
        <div className="font-semibold text-amber-200 flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-amber-300" />
          Snapy AI Trial Unavailable
        </div>
        <p className="text-[11px] text-white/65 leading-relaxed">
          Snapy AI free trial is not configured in this build. Please select a provider and add your own API key in Settings.
        </p>
        {onOpenSettings && (
          <button
            type="button"
            onClick={onOpenSettings}
            className="text-[11px] font-semibold px-3 py-1 rounded-full bg-white text-black hover:bg-white/90 cursor-pointer"
          >
            Open Settings
          </button>
        )}
      </div>
    );
  }

  if (session) {
    return (
      <div className="p-3 rounded-2xl bg-white/[0.04] border border-white/[0.1] flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-white truncate">{session.email}</div>
          <div className="text-[11px] text-white/55">
            {trialStatus ? (
              trialStatus.isBlocked ? (
                <span className="text-rose-300 flex items-center gap-1.5 flex-wrap">
                  <span>Snapy AI Trial: 0/{trialStatus.limit} left</span>
                  <span>•</span>
                  <TrialResetTimer className="text-amber-300" prefix="Resets in" />
                </span>
              ) : (
                `Snapy AI Trial: ${trialStatus.remaining}/${trialStatus.limit} left today`
              )
            ) : (
              'Snapy AI Trial: 5 messages/day'
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={handleSignOut}
          className="px-3 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.15] border border-white/12 text-[11px] font-medium text-white flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
        >
          <LogOut className="w-3 h-3" />
          <span>Sign Out</span>
        </button>
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      className={`rounded-2xl bg-white/[0.035] border border-white/[0.1] space-y-2.5 ${
        compact ? 'p-3' : 'p-4'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-white flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-purple-300" />
          {mode === 'signin' ? 'Sign in to Snapy AI' : 'Create Snapy AI Account'}
        </span>
        <button
          type="button"
          onClick={() => {
            setMode(mode === 'signin' ? 'signup' : 'signin');
            setError('');
          }}
          className="text-[10px] text-cyan-300 hover:text-cyan-200 underline cursor-pointer"
        >
          {mode === 'signin' ? 'Need an account?' : 'Have an account?'}
        </button>
      </div>

      <p className="text-[11px] text-white/55">
        Free trial includes 5 messages per day. Or add your own API key in Settings for unlimited use.
      </p>

      <div className="space-y-1.5">
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Email address"
          className="w-full text-xs px-3 py-2 rounded-xl border border-white/12 bg-black/75 text-white placeholder:text-white/35 focus:border-white/35 focus:outline-hidden"
        />
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Password (min 6 chars)"
          className="w-full text-xs px-3 py-2 rounded-xl border border-white/12 bg-black/75 text-white placeholder:text-white/35 focus:border-white/35 focus:outline-hidden"
        />
      </div>

      {error && (
        <div className="text-[11px] text-rose-300 flex items-center gap-1.5">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <button
        type="submit"
        disabled={loading}
        className="w-full h-8 rounded-full bg-white text-black font-semibold text-xs flex items-center justify-center gap-1.5 hover:bg-white/90 active:scale-[0.98] transition-all disabled:opacity-50 cursor-pointer"
      >
        {loading ? (
          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
        ) : mode === 'signin' ? (
          <LogIn className="w-3.5 h-3.5" />
        ) : (
          <UserPlus className="w-3.5 h-3.5" />
        )}
        <span>{mode === 'signin' ? 'Sign In & Start Free Trial' : 'Sign Up & Start Free Trial'}</span>
      </button>
    </form>
  );
};
