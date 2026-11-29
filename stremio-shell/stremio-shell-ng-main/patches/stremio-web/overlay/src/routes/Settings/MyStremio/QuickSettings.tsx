// MyStremio: quick language buttons, favorite languages, Quick Play filters, autoskip and reload.

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import classNames from 'classnames';
import { useCore } from 'stremio/core';
import { Button } from 'stremio/components';
import { Group, Row, RowButton } from '../components';
import { getCustom } from './bridge';
import ChecklistMenu from './ChecklistMenu';
import {
    CHANGED_EVENT, LANGUAGE_KEYS, MAX_FAVORITES, NONE_VALUE,
    getLanguageOptions, normalizeLanguageCode, notifyChanged, readJsonList, writeJsonList,
} from './languagePrefs';
import styles from './MyStremio.less';

const AUTOSKIP = [
    { id: 'intro', label: 'Intros', storageKey: 'stremio-custom-autoskip-intro' },
    { id: 'credits', label: 'Credits', storageKey: 'stremio-custom-autoskip-credits' },
    { id: 'recap', label: 'Recaps', storageKey: 'stremio-custom-autoskip-recap' },
    { id: 'preview', label: 'Previews', storageKey: 'stremio-custom-autoskip-preview' },
];

type Kind = 'subs' | 'audio';

const KIND = {
    subs: { fav: LANGUAGE_KEYS.favSubs, active: LANGUAGE_KEYS.activeSubs, setting: 'subtitlesLanguage', allowNone: true },
    audio: { fav: LANGUAGE_KEYS.favAudio, active: LANGUAGE_KEYS.activeAudio, setting: 'audioLanguage', allowNone: false },
};

const readActive = (key: string) => normalizeLanguageCode(localStorage.getItem(key)) ?? '';

const readAutoskip = (): Record<string, boolean> => {
    const prefs = getCustom()?.helpers.getAutoskipPreferences?.() ?? {};
    return Object.fromEntries(AUTOSKIP.map(({ id, storageKey }) => [
        id,
        typeof prefs[id] === 'boolean' ? prefs[id] : localStorage.getItem(storageKey) === 'true',
    ]));
};

const quickPlay = () => (window as any).StremioCustomQuickPlay;

type PillsProps = {
    items: { id: string, label: string }[],
    isActive: (id: string) => boolean,
    onToggle: (id: string) => void,
};

const Pills = ({ items, isActive, onToggle }: PillsProps) => (
    <div className={styles['pills']}>
        {
            items.map(({ id, label }) => (
                <Button
                    key={id}
                    className={classNames(styles['pill'], { [styles['active']]: isActive(id) })}
                    title={label}
                    aria-pressed={isActive(id)}
                    tabIndex={0}
                    onClick={() => onToggle(id)}
                >
                    {label}
                </Button>
            ))
        }
    </div>
);

type Props = {
    profile: Profile,
};

const QuickSettings = ({ profile }: Props) => {
    const core = useCore();
    const languages = useMemo(() => getLanguageOptions(true).map(({ code, label }) => ({ id: code, label })), []);
    const labelOf = useCallback((code: string) => languages.find(({ id }) => id === code)?.label ?? code, [languages]);

    const [favorites, setFavorites] = useState(() => ({ subs: readJsonList(KIND.subs.fav, true), audio: readJsonList(KIND.audio.fav, false) }));
    const [active, setActive] = useState(() => ({ subs: readActive(KIND.subs.active), audio: readActive(KIND.audio.active) }));
    const [autoskip, setAutoskip] = useState(readAutoskip);
    const [resolutions, setResolutions] = useState<string[]>(() => quickPlay()?.readIds('resolution') ?? ['1080p']);
    const [qualities, setQualities] = useState<string[]>(() => quickPlay()?.readIds('quality') ?? []);

    useEffect(() => {
        const reload = () => {
            setFavorites({ subs: readJsonList(KIND.subs.fav, true), audio: readJsonList(KIND.audio.fav, false) });
            setActive({ subs: readActive(KIND.subs.active), audio: readActive(KIND.audio.active) });
            setAutoskip(readAutoskip());
        };
        document.addEventListener(CHANGED_EVENT, reload);
        document.addEventListener('stremio-custom-autoskip-ready', reload);
        return () => {
            document.removeEventListener(CHANGED_EVENT, reload);
            document.removeEventListener('stremio-custom-autoskip-ready', reload);
        };
    }, []);

    const quickSelect = useCallback((kind: Kind, code: string) => {
        const { active: key, setting } = KIND[kind];
        const next = code === active[kind] ? '' : code;
        next ? localStorage.setItem(key, next) : localStorage.removeItem(key);
        setActive((prev) => ({ ...prev, [kind]: next }));
        core.transport.dispatch({
            action: 'Ctx',
            args: {
                action: 'UpdateSettings',
                args: { ...profile.settings, [setting]: next && next !== NONE_VALUE ? next : null },
            },
        });
        notifyChanged();
    }, [active, core, profile.settings]);

    const toggleFavorite = useCallback((kind: Kind, code: string, checked: boolean) => {
        const { fav, allowNone } = KIND[kind];
        const list = favorites[kind];
        if (checked && list.length >= MAX_FAVORITES) return;
        const next = checked ? [...list, code] : list.filter((entry) => entry !== code);
        setFavorites((prev) => ({ ...prev, [kind]: writeJsonList(fav, next, allowNone) }));
    }, [favorites]);

    const toggleQuickPlay = useCallback((kind: 'resolution' | 'quality', id: string, checked: boolean) => {
        const set = kind === 'resolution' ? setResolutions : setQualities;
        set((prev) => {
            const next = checked ? [...prev.filter((entry) => entry !== id), id] : prev.filter((entry) => entry !== id);
            quickPlay()?.writeIds(kind, next);
            return next;
        });
    }, []);

    const toggleAutoskip = useCallback((id: string) => {
        const entry = AUTOSKIP.find((item) => item.id === id);
        if (!entry) return;
        const next = !autoskip[id];
        setAutoskip((prev) => ({ ...prev, [id]: next }));
        localStorage.setItem(entry.storageKey, next ? 'true' : 'false');
        getCustom()?.helpers.setAutoskipEnabled?.(id, next);
    }, [autoskip]);

    const quickRow = (kind: Kind, rowId: string, label: string) => (
        <Row rowId={rowId} label={label} stackOnPhone={true}>
            {
                favorites[kind].length > 0 ?
                    <Pills
                        items={favorites[kind].map((code) => ({ id: code, label: labelOf(code) }))}
                        isActive={(code) => code === active[kind]}
                        onToggle={(code) => quickSelect(kind, code)}
                    />
                    :
                    <div className={styles['empty']}>Pick favorite languages below</div>
            }
        </Row>
    );

    const favoriteRow = (kind: Kind, rowId: string, label: string) => (
        <Row rowId={rowId} label={label} description={`Up to ${MAX_FAVORITES} languages`} control={'wide'}>
            <ChecklistMenu
                items={kind === 'subs' ? languages : languages.filter(({ id }) => id !== NONE_VALUE)}
                selected={favorites[kind]}
                emptyLabel={'None'}
                onToggle={(code, checked) => toggleFavorite(kind, code, checked)}
            />
        </Row>
    );

    return (
        <React.Fragment>
            <Group title={'Languages'} description={'Tap a favorite to make it the default for the next playback. Tap it again to clear it.'}>
                {quickRow('subs', 'msQuickSubs', 'Subtitles')}
                {quickRow('audio', 'msQuickAudio', 'Audio')}
                {favoriteRow('subs', 'msFavSubs', 'Favorite subtitle languages')}
                {favoriteRow('audio', 'msFavAudio', 'Favorite audio languages')}
            </Group>
            <Group title={'Quick Play'} description={'Watch Now picks the first stream that matches these filters'}>
                <Row rowId={'msQuickPlayRes'} label={'Resolution'} control={'wide'}>
                    <ChecklistMenu
                        items={quickPlay()?.RESOLUTIONS ?? []}
                        selected={resolutions}
                        emptyLabel={'Any'}
                        onToggle={(id, checked) => toggleQuickPlay('resolution', id, checked)}
                    />
                </Row>
                <Row rowId={'msQuickPlayQuality'} label={'Quality'} control={'wide'}>
                    <ChecklistMenu
                        items={quickPlay()?.QUALITIES ?? []}
                        selected={qualities}
                        emptyLabel={'Any'}
                        onToggle={(id, checked) => toggleQuickPlay('quality', id, checked)}
                    />
                </Row>
            </Group>
            <Group title={'Autoskip'}>
                <Row rowId={'msAutoskip'} label={'Skip automatically'} stackOnPhone={true}>
                    <Pills items={AUTOSKIP} isActive={(id) => autoskip[id]} onToggle={toggleAutoskip} />
                </Row>
            </Group>
            <Group>
                <Row rowId={'msReload'} label={'Reload MyStremio'} description={'Restarts the interface, for example after changing plugins'}>
                    <RowButton label={'Reload'} icon={'replay'} onClick={() => location.reload()} />
                </Row>
            </Group>
        </React.Fragment>
    );
};

export default QuickSettings;
