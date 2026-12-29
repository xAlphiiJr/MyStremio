// MyStremio: "OLED black" turns the page colour from dark grey into pure black. Kept per device, not per
// account: it depends on the screen. --ms-bg-rgb is read by the theme, the shell scripts and Android's mobile.css,
// --ms-page-background by the title page and the board's top bar (oled.patch).

import { useCallback, useState } from 'react';

const STORAGE_KEY = 'mystremio-oled-black';

const BLACK = {
    '--ms-bg-rgb': '0, 0, 0',
    '--ms-page-background': 'linear-gradient(#000, #000)',
    '--primary-background-color': '#000',
};

const readOledBlack = () => {
    try {
        return localStorage.getItem(STORAGE_KEY) === 'true';
    } catch (_) {
        return false;
    }
};

const applyOledBlack = (enabled: boolean) => {
    const { style } = document.documentElement;
    Object.entries(BLACK).forEach(([name, value]) => enabled ? style.setProperty(name, value) : style.removeProperty(name));
    // The app's own colours: title bar on Windows, the view behind the page on Android.
    (window as any).chrome?.webview?.postMessage?.(JSON.stringify({ id: 1, args: ['win-set-oled', { enabled }] }));
};

const useOledBlack = () => {
    const [checked, setChecked] = useState(readOledBlack);

    const onClick = useCallback(() => {
        const enabled = !readOledBlack();
        localStorage.setItem(STORAGE_KEY, String(enabled));
        applyOledBlack(enabled);
        setChecked(enabled);
    }, []);

    return { checked, onClick };
};

if (readOledBlack()) applyOledBlack(true);

export { useOledBlack };
