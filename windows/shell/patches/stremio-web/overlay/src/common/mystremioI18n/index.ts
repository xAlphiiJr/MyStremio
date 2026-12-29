// MyStremio's own UI strings in the Stremio interface language.
// The English text is the key and the fallback; locales/<code>.json maps it per language.

import i18n from 'i18next';
import { useTranslation } from 'react-i18next';
import interfaceLanguages from 'stremio/common/interfaceLanguages.json';

type Vars = Record<string, unknown>;

// One local file per language, read when that language is chosen (all 50 used to load at every start).
// These contexts return the JSON itself, without a `.default`.
const context = (require as any).context('./locales', false, /\.json$/, 'lazy');
const stremioContext = (require as any).context('stremio-translations', false, /^\.\/[a-z]+-[A-Z]+\.json$/, 'lazy');
const catalogs: Record<string, Record<string, string>> = {};

// Stremio stores either code of a language ('de-DE' or 'deu'); catalogs are named by the first one.
const languageCode = (language?: string): string => {
    const wanted = (language || 'en-US').toLowerCase();
    return interfaceLanguages.find(({ codes }) => codes.some((code) => code.toLowerCase() === wanted))?.codes[0] || 'en-US';
};

export const msLanguage = (): string => languageCode(i18n.language);

const loadCatalog = async (code: string) => {
    const file = `./${code}.json`;
    if (catalogs[code] || !context.keys().includes(file)) return;
    catalogs[code] = await context(file);
};

const loadStremioTranslation = async (language: string) => {
    const file = stremioContext.keys().find((key: string) => key.toLowerCase() === `./${language.toLowerCase()}.json`);
    if (!file) return;
    const code = file.slice(2, -5);
    if (i18n.hasResourceBundle(code, 'translation')) return;
    i18n.addResourceBundle(code, 'translation', await stremioContext(file));
};

// Switches only once both files are there, so nothing shows English in between. A file that fails to load falls back to English.
let wantedLanguage = '';
export const changeInterfaceLanguage = async (language: string) => {
    wantedLanguage = language;
    await Promise.allSettled([loadStremioTranslation(language), loadCatalog(languageCode(language))]);
    if (wantedLanguage === language) await i18n.changeLanguage(language);
};

const fill = (text: string, vars?: Vars) => vars ? text.replace(/\{(\w+)\}/g, (match, key) => key in vars ? String(vars[key]) : match) : text;

export const msT = (text: string, vars?: Vars): string => fill(catalogs[msLanguage()]?.[text] || text, vars);

// Same as msT, but re-renders the calling component when the interface language changes.
export const useMsT = () => {
    useTranslation();
    return msT;
};

// Injected shell plugins (assets/custom_*.js, assets-bundle plugins) translate through this global.
(window as any).MyStremioI18n = {
    t: msT,
    language: msLanguage,
    onChange: (callback: () => void) => i18n.on('languageChanged', callback),
};
