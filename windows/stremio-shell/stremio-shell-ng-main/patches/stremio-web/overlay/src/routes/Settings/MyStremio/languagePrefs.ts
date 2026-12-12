// MyStremio: favorite and quick-select languages (shared with the player scripts via localStorage).

import { languageNames } from 'stremio/common';
import { msT } from 'stremio/common/mystremioI18n';
import { persist } from './bridge';

const LANGUAGE_KEYS = {
    favAudio: 'stremio-custom-fav-audio',
    activeAudio: 'stremio-custom-active-audio',
    favSubs: 'stremio-custom-fav-subs',
    activeSubs: 'stremio-custom-active-subs',
};

const CHANGED_EVENT = 'stremio-custom-language-prefs-changed';
const NONE_VALUE = 'none';
const MAX_FAVORITES = 6;

const ISO_639_1: Record<string, string> = {
    de: 'ger', en: 'eng', ja: 'jpn', fr: 'fre', es: 'spa', it: 'ita', pt: 'por',
    ru: 'rus', ko: 'kor', zh: 'zho', ar: 'ara', nl: 'nld', pl: 'pol', tr: 'tur',
};

type LanguageOption = { code: string, label: string };

const getLanguageOptions = (withNone: boolean): LanguageOption[] => {
    const injected = (window as any).__stremioLanguageNames || {};
    const names: Record<string, string> = Object.keys(injected).length ? injected : languageNames;
    const options = Object.entries(names)
        .map(([code, label]) => ({ code, label: String(label || code) }))
        .sort((a, b) => a.label.localeCompare(b.label));
    return withNone ? [{ code: NONE_VALUE, label: msT('None') }, ...options] : options;
};

const normalizeLanguageCode = (value: unknown): string | null => {
    if (typeof value !== 'string') return null;
    const lower = value.trim().toLowerCase();
    if (!lower) return null;
    if (lower === NONE_VALUE) return NONE_VALUE;
    const code = ISO_639_1[lower] || lower;
    return getLanguageOptions(false).some((option) => option.code === code) ? code : null;
};

const sanitizeFavorites = (values: unknown[], allowNone: boolean) => {
    const result: string[] = [];
    for (const value of values) {
        const code = normalizeLanguageCode(value);
        if (code && (allowNone || code !== NONE_VALUE) && !result.includes(code)) result.push(code);
        if (result.length >= MAX_FAVORITES) break;
    }
    return result;
};

const readJsonList = (key: string, allowNone: boolean) => {
    try {
        const parsed = JSON.parse(localStorage.getItem(key) || '[]');
        return sanitizeFavorites(Array.isArray(parsed) ? parsed : [], allowNone);
    } catch (_) {
        return [];
    }
};

const notifyChanged = () => {
    document.dispatchEvent(new CustomEvent(CHANGED_EVENT));
    persist();
};

const writeJsonList = (key: string, values: string[], allowNone: boolean) => {
    const cleaned = sanitizeFavorites(values, allowNone);
    cleaned.length ? localStorage.setItem(key, JSON.stringify(cleaned)) : localStorage.removeItem(key);
    notifyChanged();
    return cleaned;
};

export {
    LANGUAGE_KEYS,
    CHANGED_EVENT,
    NONE_VALUE,
    MAX_FAVORITES,
    getLanguageOptions,
    normalizeLanguageCode,
    readJsonList,
    writeJsonList,
    notifyChanged,
};
