// MyStremio: access to the shell-injected StremioCustom runtime (custom_bootstrap.js).

import { useEffect, useState } from 'react';

type Custom = {
    api: any,
    helpers: any,
};

const getCustom = (): Custom | null => {
    const w = window as any;
    return w.StremioCustomAPI && w.StremioCustom ? { api: w.StremioCustomAPI, helpers: w.StremioCustom.helpers || {} } : null;
};

const persist = () => {
    try {
        getCustom()?.helpers.persistUserPreferences?.();
    } catch (_) { /* best effort */ }
};

const readBool = (key: string, fallback: boolean) => {
    try {
        const value = localStorage.getItem(key);
        return value === null ? fallback : value === 'true';
    } catch (_) {
        return fallback;
    }
};

const writeBool = (key: string, value: boolean) => {
    localStorage.setItem(key, value ? 'true' : 'false');
    persist();
};

// Resolves once the runtime is injected; `version` bumps on every bootstrap-ready so callers can reload.
const useCustom = () => {
    const [state, setState] = useState(() => ({ custom: getCustom(), version: 0 }));

    useEffect(() => {
        const onReady = () => setState(({ version }) => ({ custom: getCustom(), version: version + 1 }));
        document.addEventListener('stremio-custom-bootstrap-ready', onReady);
        const interval = setInterval(() => {
            if (getCustom()) {
                clearInterval(interval);
                setState((prev) => prev.custom ? prev : { custom: getCustom(), version: prev.version + 1 });
            }
        }, 300);
        return () => {
            clearInterval(interval);
            document.removeEventListener('stremio-custom-bootstrap-ready', onReady);
        };
    }, []);

    return state;
};

export { getCustom, persist, readBool, writeBool, useCustom };
