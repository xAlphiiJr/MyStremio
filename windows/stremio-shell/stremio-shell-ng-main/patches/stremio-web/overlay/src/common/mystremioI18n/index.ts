// MyStremio's own UI strings in the Stremio interface language.
// The English text is the key and the fallback; locales/<code>.json maps it per language.

import i18n from 'i18next';
import { useTranslation } from 'react-i18next';
import interfaceLanguages from 'stremio/common/interfaceLanguages.json';

type Vars = Record<string, unknown>;

const context = (require as any).context('./locales', false, /\.json$/);
const catalogs: Record<string, Record<string, string>> = Object.fromEntries(
    context.keys().map((file: string) => [file.replace(/^\.\/|\.json$/g, ''), context(file)])
);

// Stremio stores either code of a language ('de-DE' or 'deu'); catalogs are named by the first one.
export const msLanguage = (): string => {
    const language = (i18n.language || 'en-US').toLowerCase();
    return interfaceLanguages.find(({ codes }) => codes.some((code) => code.toLowerCase() === language))?.codes[0] || 'en-US';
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
