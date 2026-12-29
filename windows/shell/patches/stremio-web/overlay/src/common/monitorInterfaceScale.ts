// MyStremio: in the desktop shell the interface size belongs to the monitor, not the account.
// The shell keeps one value per monitor (custom_api/storage.rs, uiScaleByMonitor), mirrors the
// active monitor's value into localStorage and fires an event whenever it changes.

import { useEffect, useState } from 'react';
import { INTERFACE_SCALES } from './CONSTANTS';

const STORAGE_KEY = 'stremio-custom-ui-scale-percent';
const CHANGED_EVENT = 'stremio-custom-ui-scale-changed';

// The shell also knows 300 and 400 (Windows DPI seeds); show the closest step we offer.
const snap = (value: number) => INTERFACE_SCALES.reduce((best: number, option: number) => (
    Math.abs(option - value) < Math.abs(best - value) ? option : best
), 100);

const readMonitorScale = () => {
    try {
        const value = Number(localStorage.getItem(STORAGE_KEY));
        return value > 0 ? snap(value) : 100;
    } catch (_) {
        return 100;
    }
};

const setMonitorScale = (percent: number) => {
    try {
        localStorage.setItem(STORAGE_KEY, String(percent));
    } catch (_) { /* the shell syncs it back */ }
    document.dispatchEvent(new CustomEvent(CHANGED_EVENT, { detail: { percent } }));
    (window as any).StremioCustomAPI?.invoke?.('set-ui-scale', { percent })?.catch?.(() => undefined);
};

const useMonitorScale = () => {
    const [scale, setScale] = useState(readMonitorScale);

    useEffect(() => {
        const onChange = () => setScale(readMonitorScale());
        document.addEventListener(CHANGED_EVENT, onChange);
        window.addEventListener('storage', onChange);
        return () => {
            document.removeEventListener(CHANGED_EVENT, onChange);
            window.removeEventListener('storage', onChange);
        };
    }, []);

    return scale;
};

export { readMonitorScale, setMonitorScale, useMonitorScale };
