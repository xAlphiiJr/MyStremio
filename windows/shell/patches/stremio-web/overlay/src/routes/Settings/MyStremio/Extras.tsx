// MyStremio: preload buffer, stream cache, library CSV export/import and Discord Rich Presence.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useToast } from 'stremio/common';
import { useMsT } from 'stremio/common/mystremioI18n';
import { MultiselectMenu, Toggle } from 'stremio/components';
import { Group, Row, RowButton } from '../components';
import { persist, readBool, writeBool } from './bridge';
import styles from './MyStremio.less';

const PRELOAD_KEY = 'stremio-custom-preload-secs';
const PRELOAD_OPTIONS = [
    { value: '10', label: '10 seconds' },
    { value: '60', label: '1 minute' },
    { value: '120', label: '2 minutes' },
    { value: '240', label: '4 minutes' },
    { value: 'full', label: 'Entire stream' },
];
// The player caps the buffer at 600 s (custom_playback_api.js, custom_seek_buffer.js).
const PRELOAD_MIN = 10;
const PRELOAD_MAX = 600;
const isPreset = (value: string) => PRELOAD_OPTIONS.some((option) => option.value === value);

const DISCORD = {
    enabled: 'stremio-custom-discord-rp-enabled',
    showPaused: 'stremio-custom-discord-rp-show-paused',
    showMenu: 'stremio-custom-discord-rp-show-menu',
};

// Shared with custom_library_folders.js, which does the CSV work.
const CSV_SCOPE_KEY = 'stremio-custom-library-csv-scope';
const CSV_SCOPE_OPTIONS = [
    { value: 'both', label: 'Movies and series' },
    { value: 'movie', label: 'Movies only' },
    { value: 'series', label: 'Series only' },
];
const libraryCsv = () => (window as any).StremioCustomLibraryFolders;

const Extras = () => {
    const msT = useMsT();
    const toast = useToast();
    const [preload, setPreload] = useState(() => localStorage.getItem(PRELOAD_KEY) || '10');
    const [customPreload, setCustomPreload] = useState(() => !isPreset(preload));
    const [preloadDraft, setPreloadDraft] = useState(() => String(Number(preload) || PRELOAD_MAX));
    const customInputRef = useRef<HTMLInputElement>(null);
    const [customPicked, setCustomPicked] = useState(0);
    const [csvScope, setCsvScope] = useState(() => localStorage.getItem(CSV_SCOPE_KEY) || 'both');
    const [discord, setDiscord] = useState(() => ({
        enabled: readBool(DISCORD.enabled, false),
        showPaused: readBool(DISCORD.showPaused, true),
        showMenu: readBool(DISCORD.showMenu, true),
    }));

    const savePreload = useCallback((value: string) => {
        setPreload(value);
        localStorage.setItem(PRELOAD_KEY, value);
        (window as any).StremioCustomPlayback?.applyPreloadSettings?.();
        document.dispatchEvent(new CustomEvent('stremio-custom-preload-changed'));
        persist();
    }, []);

    const onPreloadSelect = useCallback((value: string) => {
        setCustomPreload(value === 'custom');
        if (value === 'custom') setCustomPicked((count) => count + 1);
        if (value !== 'custom') savePreload(value);
    }, [savePreload]);

    const commitCustomPreload = useCallback(() => {
        const typed = Math.round(Number(preloadDraft));
        const secs = Number.isFinite(typed) && preloadDraft.trim() ? Math.min(PRELOAD_MAX, Math.max(PRELOAD_MIN, typed)) : Number(preload) || PRELOAD_MAX;
        setPreloadDraft(String(secs));
        if (String(secs) !== preload) savePreload(String(secs));
    }, [preloadDraft, preload, savePreload]);

    // Picking Custom jumps straight into the seconds field (after the dropdown hands focus back).
    useEffect(() => {
        if (customPicked === 0) return;
        const timer = setTimeout(() => {
            customInputRef.current?.focus();
            customInputRef.current?.select();
        }, 50);
        return () => clearTimeout(timer);
    }, [customPicked]);

    const preloadOptions = [...PRELOAD_OPTIONS.map(({ value, label }) => ({ value, label: msT(label) })), { value: 'custom', label: customPreload && !isPreset(preload) ? msT('Custom ({seconds} seconds)', { seconds: preload }) : msT('Custom') }];

    const clearStreamCache = useCallback(async () => {
        await (window as any).StremioCustomStreamCache?.clearStreamCache?.();
        toast.show({ type: 'success', title: msT('Stream cache cleared'), timeout: 2500 });
    }, [toast]);

    const onCsvScopeSelect = useCallback((value: string) => {
        setCsvScope(value);
        localStorage.setItem(CSV_SCOPE_KEY, value);
    }, []);

    const setDiscordOption = useCallback((option: keyof typeof DISCORD, value: boolean) => {
        setDiscord((prev) => ({ ...prev, [option]: value }));
        writeBool(DISCORD[option], value);
        if (option === 'enabled') {
            const presence = (window as any).StremioCustomDiscordPresence;
            value ? presence?.startPolling?.() : presence?.clearPresence?.();
        }
    }, []);

    return (
        <React.Fragment>
            <Group title={msT('Preload')}>
                <Row rowId={'msPreload'} label={msT('Buffer ahead')} description={msT('How much of a stream to load before you reach it')} control={'wide'}>
                    <MultiselectMenu className={'multiselect'} portal={true} options={preloadOptions} value={customPreload ? 'custom' : preload} onSelect={onPreloadSelect} />
                </Row>
                {
                    customPreload &&
                        <Row rowId={'msPreloadCustom'} label={msT('Custom duration')} description={msT('{min} to {max} seconds', { min: PRELOAD_MIN, max: PRELOAD_MAX })}>
                            <input
                                ref={customInputRef}
                                className={styles['seconds-input']}
                                type={'number'}
                                inputMode={'numeric'}
                                min={PRELOAD_MIN}
                                max={PRELOAD_MAX}
                                step={1}
                                aria-label={msT('Custom buffer duration in seconds')}
                                value={preloadDraft}
                                onChange={(event) => setPreloadDraft(event.target.value)}
                                onBlur={commitCustomPreload}
                                onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }}
                            />
                        </Row>
                }
                <Row rowId={'msStreamCache'} label={msT('Stream cache')} description={msT('Remembered stream lists for titles you opened before')}>
                    <RowButton label={msT('Clear')} onClick={clearStreamCache} />
                </Row>
            </Group>
            <Group title={msT('Library')}>
                <Row rowId={'msLibraryCsv'} label={msT('Library titles')} description={msT('Export or import the titles in your library as a CSV file')} stackOnPhone={true}>
                    <RowButton label={msT('Export')} icon={'download'} onClick={() => libraryCsv()?.exportLibraryCsv()} />
                    <RowButton label={msT('Import')} icon={'local-import'} onClick={() => libraryCsv()?.importLibraryCsv()} />
                </Row>
                <Row rowId={'msLibraryCsvScope'} label={msT('Include')} description={msT('Which titles the library export and import cover')} control={'wide'}>
                    <MultiselectMenu className={'multiselect'} portal={true} options={CSV_SCOPE_OPTIONS.map(({ value, label }) => ({ value, label: msT(label) }))} value={csvScope} onSelect={onCsvScopeSelect} />
                </Row>
                <Row rowId={'msCollectionsCsv'} label={msT('Collections')} description={msT('Export or import your library collections as a CSV file')} stackOnPhone={true}>
                    <RowButton label={msT('Export')} icon={'download'} onClick={() => libraryCsv()?.exportCollectionsCsv()} />
                    <RowButton label={msT('Import')} icon={'local-import'} onClick={() => libraryCsv()?.importCollectionsCsv()} />
                </Row>
            </Group>
            <Group title={msT('Discord Rich Presence')}>
                <Row rowId={'msDiscord'} label={msT('Show what you watch on Discord')}>
                    <Toggle aria-label={msT('Discord Rich Presence')} checked={discord.enabled} tabIndex={0} onClick={() => setDiscordOption('enabled', !discord.enabled)} />
                </Row>
                <Row rowId={'msDiscordPaused'} label={msT('Show paused state')}>
                    <Toggle aria-label={msT('Show paused state')} checked={discord.showPaused} disabled={!discord.enabled} tabIndex={0} onClick={() => setDiscordOption('showPaused', !discord.showPaused)} />
                </Row>
                <Row rowId={'msDiscordMenu'} label={msT('Show browsing state')}>
                    <Toggle aria-label={msT('Show browsing state')} checked={discord.showMenu} disabled={!discord.enabled} tabIndex={0} onClick={() => setDiscordOption('showMenu', !discord.showMenu)} />
                </Row>
            </Group>
        </React.Fragment>
    );
};

export default Extras;
