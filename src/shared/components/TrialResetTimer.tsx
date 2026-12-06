// src/shared/components/TrialResetTimer.tsx
import React, { useEffect, useState } from 'react';

function formatRemainingUntilMidnight(): string {
  const now = new Date();
  const midnight = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
    0,
    0,
    0,
    0
  );
  const diffSec = Math.max(0, Math.floor((midnight.getTime() - now.getTime()) / 1000));
  const hours = Math.floor(diffSec / 3600);
  const minutes = Math.floor((diffSec % 3600) / 60);
  const seconds = diffSec % 60;

  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

interface TrialResetTimerProps {
  onMidnightReset?: () => void;
  className?: string;
  prefix?: string;
}

/**
 * Live 1-second countdown until local midnight when daily Snapy AI credits reset.
 */
export const TrialResetTimer: React.FC<TrialResetTimerProps> = ({
  onMidnightReset,
  className = '',
  prefix = 'Credits back in',
}) => {
  const [timeLeft, setTimeLeft] = useState<string>(() => formatRemainingUntilMidnight());

  useEffect(() => {
    const interval = setInterval(() => {
      const next = formatRemainingUntilMidnight();
      setTimeLeft(next);
      if (next === '00:00:00' && onMidnightReset) {
        onMidnightReset();
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [onMidnightReset]);

  return (
    <span className={`font-mono tabular-nums ${className}`}>
      {prefix} {timeLeft}
    </span>
  );
};
