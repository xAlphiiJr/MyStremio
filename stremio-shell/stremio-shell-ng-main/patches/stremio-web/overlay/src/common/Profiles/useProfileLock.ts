import { useCallback, useEffect, useRef, useState } from 'react';
import { useCore } from 'stremio/core';
import { type LockState, readLock, writeLock } from './api';

const ACTIVITY_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'focusin', 'click'];
const PLAYBACK_STARTED = ['PlayerPlaying', 'TraktPlaying'];
const PLAYBACK_STOPPED = ['TraktPaused', 'PlayerEnded', 'PlayerStopped'];

const isUnlocked = ({ timeout, lastActivity }: LockState) => {
    if (timeout === null) return true;
    if (!timeout || !lastActivity) return false;
    return Date.now() - Date.parse(lastActivity) < timeout;
};

// The profile picker comes back after `timeout` ms without input (0: only on app start, null: never).
// Playback counts as activity, so a film never ends on a lock screen.
const useProfileLock = (enabled: boolean, authKey: string | null) => {
    const core = useCore();
    const [timeout, setTimeoutState] = useState(() => readLock().timeout);
    const [locked, setLocked] = useState(() => !isUnlocked(readLock()));
    const lastActivity = useRef(Date.parse(readLock().lastActivity ?? '') || Date.now());
    const previousAuthKey = useRef(authKey);

    const persist = useCallback((time: number | null) => {
        writeLock({ ...readLock(), lastActivity: time === null ? null : new Date(time).toISOString() });
    }, []);

    const lock = useCallback(() => {
        persist(null);
        setLocked(true);
    }, [persist]);

    const unlock = useCallback(() => {
        lastActivity.current = Date.now();
        persist(lastActivity.current);
        setLocked(false);
    }, [persist]);

    const setLockTimeout = useCallback((value: number | null) => {
        writeLock({ ...readLock(), timeout: value });
        setTimeoutState(value);
    }, []);

    // Signing out locks; signing in or switching profile unlocks.
    useEffect(() => {
        const previous = previousAuthKey.current;
        previousAuthKey.current = authKey;
        if (authKey === null) {
            lock();
        } else if (previous !== authKey) {
            unlock();
        }
    }, [authKey, lock, unlock]);

    const activeTimeout = enabled && !locked ? timeout : 0;
    useEffect(() => {
        if (!activeTimeout) return;

        let hiddenAt = document.hidden ? Date.now() : Infinity;
        let playing = false;
        let timer = 0;

        const save = () => persist(lastActivity.current);
        const check = () => {
            if (playing) return;
            const remaining = activeTimeout - (Date.now() - lastActivity.current);
            if (remaining <= 0) {
                lock();
            } else {
                timer = window.setTimeout(check, remaining);
            }
        };
        const onActivity = () => {
            lastActivity.current = Date.now();
        };
        const onCoreEvent = (name: string) => {
            if (PLAYBACK_STARTED.includes(name)) {
                playing = true;
                onActivity();
            } else if (PLAYBACK_STOPPED.includes(name) && playing) {
                playing = false;
                onActivity();
                window.clearTimeout(timer);
                check();
            }
        };
        const onVisibilityChange = () => {
            if (document.hidden) {
                hiddenAt = Date.now();
                save();
                return;
            }
            // Background timers are throttled, so time spent hidden is checked on return.
            lastActivity.current = Math.min(lastActivity.current, hiddenAt);
            window.clearTimeout(timer);
            check();
        };

        ACTIVITY_EVENTS.forEach((name) => window.addEventListener(name, onActivity, { capture: true, passive: true }));
        document.addEventListener('visibilitychange', onVisibilityChange);
        window.addEventListener('pagehide', save);
        core.on('event', onCoreEvent);
        check();
        return () => {
            window.clearTimeout(timer);
            ACTIVITY_EVENTS.forEach((name) => window.removeEventListener(name, onActivity, { capture: true }));
            document.removeEventListener('visibilitychange', onVisibilityChange);
            window.removeEventListener('pagehide', save);
            core.off('event', onCoreEvent);
        };
    }, [core, activeTimeout, lock, persist]);

    return { locked, unlock, lockTimeout: timeout, setLockTimeout };
};

export { isUnlocked };

export default useProfileLock;
