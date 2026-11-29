// MyStremio: order and visibility of catalogs (Board, Discover, Search) and stream addons,
// edited on Settings > Content and applied by the routes that show them.

import { useCallback, useMemo, useSyncExternalStore } from 'react';

type Section = 'board' | 'discover' | 'search' | 'streams';
type SectionPrefs = { order: string[], hidden: string[] };
type ContentPrefs = Record<Section, SectionPrefs>;

type CatalogLike = {
    id: string,
    type: string,
    deepLinks: { discover: string },
};

const STORAGE_KEY = 'mystremio-content-v1';
const CHANGE_EVENT = 'mystremio-content-changed';
const SECTIONS: Section[] = ['board', 'discover', 'search', 'streams'];
// Marker the old addon manager wrote into manifests to hide a catalog from the board.
const LEGACY_HOME_HIDE = 'mystremio-home-hide';

type Extra = { name: string, isRequired?: boolean, options?: string[] | null };

// Manifests list extras either in full or as extraRequired/extraSupported names.
const extrasOf = (catalog: any): Extra[] => {
    if (Array.isArray(catalog.extra)) return catalog.extra;
    const requiredNames: string[] = catalog.extraRequired ?? [];
    const supportedNames: string[] = catalog.extraSupported ?? [];
    return [
        ...requiredNames.map((name) => ({ name, isRequired: true })),
        ...supportedNames.filter((name) => !requiredNames.includes(name)).map((name) => ({ name })),
    ];
};

const requiredOf = (catalog: any) => extrasOf(catalog).filter(({ isRequired }) => isRequired);

// The same rules the core uses to pick catalogs for each page.
const SHOWS_ON: Record<Exclude<Section, 'streams'>, (catalog: any) => boolean> = {
    board: (catalog) => requiredOf(catalog).length === 0 &&
        !extrasOf(catalog).some(({ name }) => name === 'lastVideosIds' || name === 'calendarVideosIds'),
    discover: (catalog) => requiredOf(catalog).every(({ options }) => Array.isArray(options) && options.length > 0),
    search: (catalog) => extrasOf(catalog).some(({ name }) => name === 'search') &&
        requiredOf(catalog).every(({ name }) => name === 'search'),
};

const strings = (value: unknown) => Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];

let cache: ContentPrefs | null = null;

const readPrefs = (): ContentPrefs => {
    if (cache) return cache;
    let stored: any = {};
    try {
        stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') || {};
    } catch (_) {
        stored = {};
    }
    cache = Object.fromEntries(SECTIONS.map((section) => [section, {
        order: strings(stored[section]?.order),
        hidden: strings(stored[section]?.hidden),
    }])) as ContentPrefs;
    return cache;
};

const writePrefs = (next: ContentPrefs) => {
    cache = next;
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch (_) {
        // Storage full or blocked: keep the in-memory state for this session.
    }
    window.dispatchEvent(new Event(CHANGE_EVENT));
};

const updateSection = (section: Section, patch: Partial<SectionPrefs>) => {
    const prefs = readPrefs();
    writePrefs({ ...prefs, [section]: { ...prefs[section], ...patch } });
};

const subscribe = (onChange: () => void) => {
    const onStorage = (event: StorageEvent) => {
        if (event.key === STORAGE_KEY) {
            cache = null;
            onChange();
        }
    };
    window.addEventListener(CHANGE_EVENT, onChange);
    window.addEventListener('storage', onStorage);
    return () => {
        window.removeEventListener(CHANGE_EVENT, onChange);
        window.removeEventListener('storage', onStorage);
    };
};

const useContentPrefs = () => useSyncExternalStore(subscribe, readPrefs);

const catalogKey = (transportUrl: string, type: string, id: string) => `${transportUrl}|${type}|${id}`;

// Board and Search catalogs only carry the addon id, the transport url lives in the discover deep link
// ("#/discover/<transportUrl>/<type>/<id>?...").
const catalogKeyOf = (catalog: CatalogLike) => {
    const [transportUrl = '', type = catalog.type, id = catalog.id] = catalog.deepLinks.discover.split('?')[0].split('/').slice(2).map(decodeURIComponent);
    return catalogKey(transportUrl, type, id);
};

// Saved order first, items the user never placed keep their addon order at the end.
const sortByOrder = <T>(items: T[], keyOf: (item: T) => string, order: string[]) => {
    const rank = new Map(order.map((key, index) => [key, index]));
    return items
        .map((item, index) => ({ item, index, key: keyOf(item) }))
        .sort((a, b) => (rank.get(a.key) ?? Infinity) - (rank.get(b.key) ?? Infinity) || a.index - b.index);
};

const arrange = <T>(items: T[], keyOf: (item: T) => string, { order, hidden }: SectionPrefs) => {
    return sortByOrder(items, keyOf, order).filter(({ key }) => !hidden.includes(key));
};

// Core indexes of the visible rows as contiguous LoadRange ranges.
const toRanges = (indexes: number[]) => indexes
    .slice()
    .sort((a, b) => a - b)
    .reduce<{ start: number, end: number }[]>((ranges, index) => {
        const last = ranges[ranges.length - 1];
        if (last && last.end + 1 === index) last.end = index;
        else ranges.push({ start: index, end: index });
        return ranges;
    }, []);

// The catalog Discover opens without one in the url: the first enabled one from Settings > Content,
// with the first option of each required extra like the core default.
const firstDiscoverRequest = (addons: Addon[], prefs: SectionPrefs) => {
    const catalogs = addons.flatMap((addon) => (addon.manifest.catalogs ?? [])
        .filter(SHOWS_ON.discover)
        .map((catalog) => ({ addon, catalog })));
    const first = arrange(catalogs, ({ addon, catalog }) => catalogKey(addon.transportUrl, catalog.type, catalog.id), prefs)[0];
    if (!first) return null;
    const { addon, catalog } = first.item;
    return {
        base: addon.transportUrl,
        path: {
            resource: 'catalog',
            type: catalog.type,
            id: catalog.id,
            extra: requiredOf(catalog).map(({ name, options }) => [name, options![0]]),
        },
    };
};

// One-time import of board catalogs hidden by the old addon manager.
const importLegacyBoardHides = (addons: Addon[]) => {
    try {
        if (localStorage.getItem(STORAGE_KEY) !== null) return;
    } catch (_) {
        return;
    }
    const hidden = addons.flatMap((addon) => (addon.manifest.catalogs ?? [])
        .filter((catalog: any) => Array.isArray(catalog.extra) && catalog.extra.some((extra: any) => extra?.name === LEGACY_HOME_HIDE))
        .map((catalog) => catalogKey(addon.transportUrl, catalog.type, catalog.id)));
    if (hidden.length > 0) updateSection('board', { hidden });
};

// Applies the Board/Search prefs to a CatalogsWithExtra model. The core loads rows by its own index,
// so the returned helpers translate view indexes back.
const useArrangedCatalogs = <M extends { catalogs: CatalogWithExtra[] | null }>(
    section: 'board' | 'search',
    model: M,
    loadRange: (range: { start: number, end: number }) => void,
) => {
    const prefs = useContentPrefs()[section];
    const rows = useMemo(() => arrange(model.catalogs ?? [], catalogKeyOf, prefs), [model.catalogs, prefs]);
    const arranged = useMemo(() => ({ ...model, catalogs: model.catalogs && rows.map(({ item }) => item) }), [model, rows]);
    const coreIndex = useCallback((viewIndex: number) => rows[viewIndex]?.index ?? -1, [rows]);
    const loadViewRange = useCallback(({ start, end }: { start: number, end: number }) => {
        toRanges(rows.slice(start, end + 1).map(({ index }) => index)).forEach(loadRange);
    }, [rows, loadRange]);
    return { model: arranged, loadRange: loadViewRange, coreIndex };
};

// Lets injected scripts (Quick Play) skip stream addons hidden on the Content page.
(window as any).__mystremioStreamAddonHidden = (transportUrl: string) => readPrefs().streams.hidden.includes(transportUrl);

export type { Section, SectionPrefs };

export {
    arrange,
    catalogKey,
    catalogKeyOf,
    firstDiscoverRequest,
    importLegacyBoardHides,
    SHOWS_ON,
    sortByOrder,
    toRanges,
    updateSection,
    useArrangedCatalogs,
    useContentPrefs,
};
