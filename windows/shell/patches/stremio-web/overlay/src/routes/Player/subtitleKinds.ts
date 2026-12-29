// MyStremio: what kind of subtitles a track holds, and the kinds wanted for each audio language
// (Settings > MyStremio). webOS has the same rules in webos/src/logic.js (subtitleKind).

type SubtitleKind = 'full' | 'sdh' | 'signs' | 'forced' | 'commentary';
type SubtitleFlags = { forced?: boolean, hearing?: boolean };
type SubtitleOrders = Record<string, string[]>;

// The order that serves without a wish.
const SUBTITLE_KINDS: SubtitleKind[] = ['full', 'sdh', 'signs', 'forced', 'commentary'];

const ORDER_KEY = 'stremio-custom-subs-order';

const decode = (text: string) => {
    try {
        return decodeURIComponent(text);
    } catch {
        return text;
    }
};

// A name says more than a flag (full anime tracks are often marked forced); a track that says nothing counts as full.
const getSubtitleKind = (label?: string | null, flags?: SubtitleFlags): SubtitleKind => {
    const isUrl = /^[a-z]+:\/\//i.test(label ?? '');
    const name = isUrl ? decode((label ?? '').split(/[?#]/)[0].split('/').pop() ?? '') : label ?? '';
    const text = name.toLowerCase().replace(/[._-]+/g, ' ').replace(/\bno[nt] forced\b/g, '');

    if (!isUrl && /comment/.test(text)) return 'commentary';
    if (/\b(sdh|cc|hoh)\b|[[(]hi[\])]|closed ?caption|hearing|\bdeaf\b|hörgesch|gehörlos|malentendant|sourds|sordos|non udenti/.test(text)) return 'sdh';
    if (!isUrl && /\b(?!hindi)[a-z]{3,} hi$/.test(text)) return 'sdh'; // "English HI", not Hindi's code
    // Before full: "Foreign Dialogue".
    if (!isUrl && /\b(foreign|non english) (parts?|dialogues?|languages?|only)\b|fremdsprach/.test(text)) return 'forced';
    // Not from a file name: a title may well have "Song" in it.
    if (!isUrl && /\b(full|complete|dialogues?|vollständig|komplett|complets?|completos?)\b/.test(text)) return 'full';
    if (!isUrl && /\bsigns?\b|\bsongs?\b|\bs ?& ?s\b|karaoke|schilder/.test(text)) return 'signs';
    if (/\bforced\b|forcé|forzad|forzat|forçad|erzwungen/.test(text)) return 'forced';
    return flags?.hearing ? 'sdh' : flags?.forced ? 'forced' : 'full';
};

// { audio language: kinds, best first }; 'off' at the end means: else no subtitles.
const readSubtitleOrders = (): SubtitleOrders => {
    try {
        const orders = JSON.parse(localStorage.getItem(ORDER_KEY) || '{}');
        return orders && typeof orders === 'object' && !Array.isArray(orders) ? orders : {};
    } catch {
        return {};
    }
};

export type { SubtitleKind, SubtitleFlags, SubtitleOrders };
export { SUBTITLE_KINDS, ORDER_KEY, getSubtitleKind, readSubtitleOrders };
