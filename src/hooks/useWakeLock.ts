import { useCallback, useEffect, useRef, useState } from 'react';

interface WakeLockSentinelLike {
  released: boolean;
  release: () => Promise<void>;
  addEventListener?: (type: string, listener: () => void) => void;
}

export function useWakeLock() {
  const isSupported = typeof navigator !== 'undefined' && 'wakeLock' in navigator;
  const [wantsLock, setWantsLock] = useState(false);
  const [isActive, setIsActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sentinelRef = useRef<WakeLockSentinelLike | null>(null);

  const acquire = useCallback(async () => {
    if (!isSupported) return;
    try {
      const nav = navigator as Navigator & {
        wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
      };
      const sentinel = await nav.wakeLock?.request('screen');
      if (sentinel) {
        sentinelRef.current = sentinel;
        setIsActive(true);
        setError(null);
        sentinel.addEventListener?.('release', () => {
          setIsActive(false);
        });
      }
    } catch (err) {
      setIsActive(false);
      setError(err instanceof Error ? err.message : 'Wake Lock unavailable');
    }
  }, [isSupported]);

  const release = useCallback(async () => {
    try {
      await sentinelRef.current?.release();
    } catch {
      // Ignore release errors when already unlocked
    } finally {
      sentinelRef.current = null;
      setIsActive(false);
    }
  }, []);

  const toggleWakeLock = useCallback(() => {
    setWantsLock((prev) => {
      const next = !prev;
      if (next) {
        void acquire();
      } else {
        void release();
      }
      return next;
    });
  }, [acquire, release]);

  useEffect(() => {
    if (!wantsLock) return;
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible' && wantsLock) {
        void acquire();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [wantsLock, acquire]);

  useEffect(() => {
    return () => {
      void release();
    };
  }, [release]);

  return {
    isSupported,
    isActive,
    wantsLock,
    error,
    toggleWakeLock,
  };
}
