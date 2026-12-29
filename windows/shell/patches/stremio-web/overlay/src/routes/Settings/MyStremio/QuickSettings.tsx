// MyStremio: quick language buttons, favorite languages, Quick Play filters, autoskip and reload.

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import classNames from 'classnames';
import { useCore } from 'stremio/core';
import { useMsT } from 'stremio/common/mystremioI18n';
import { Button } from 'stremio/components';
import { Group, Row, RowButton } from '../components';
import { readSubtitleOrders } from 'stremio/routes/Player/subtitleKinds';
import { getCustom } from './bridge';
import ChecklistMenu from './ChecklistMenu';
import {
    CHANGED_EVENT, LANGUAGE_KEYS, MAX_FAVORITES, NONE_VALUE,
    getLanguageOptions, normalizeLanguageCode, notifyChanged, readJsonList, toggleSubtitleOrder, writeJsonList,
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
    const msT = useMsT();
    const core = useCore();
    const languages = useMemo(() => getLanguageOptions(true).map(({ code, label }) => ({ id: code, label })), []);
    const labelOf = useCallback((code: string) => languages.find(({ id }) => id === code)?.label ?? code, [languages]);

    const [favorites, setFavorites] = useState(() => ({ subs: readJsonList(KIND.subs.fav, true), audio: readJsonList(KIND.audio.fav, false) }));
    const [active, setActive] = useState(() => ({ subs: readActive(KIND.subs.active), audio: readActive(KIND.audio.active) }));
    const [subtitleOrders, setSubtitleOrders] = useState(readSubtitleOrders);
    const [autoskip, setAutoskip] = useState(readAutoskip);
    const [resolutions, setResolutions] = useState<string[]>(() => quickPlay()?.readIds('resolution') ?? ['1080p']);
    const [qualities, setQualities] = useState<string[]>(() => quickPlay()?.readIds('quality') ?? []);

    useEffect(() => {
        const reload = () => {
            setFavorites({ subs: readJsonList(KIND.subs.fav, true), audio: readJsonList(KIND.audio.fav, false) });
            setActive({ subs: readActive(KIND.subs.active), audio: readActive(KIND.audio.active) });
            setSubtitleOrders(readSubtitleOrders());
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

    const subtitleKinds = [
        { id: 'full', label: msT('Full') },
        { id: 'sdh', label: msT('CC / SDH') },
        { id: 'signs', label: msT('Signs and songs') },
        { id: 'forced', label: msT('Forced') },
        { id: 'off', label: msT('Off') },
    ];

    // No [...new Set()]: the build turns it into ES5, which gives an empty list.
    const orderLanguages = [
        normalizeLanguageCode(profile.settings.audioLanguage),
        ...favorites.audio,
        ...Object.keys(subtitleOrders),
    ].filter((code, index, all): code is string => !!code && all.indexOf(code) === index);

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
                    <div className={styles['empty']}>{msT('Pick favorite languages below')}</div>
            }
        </Row>
    );

    const favoriteRow = (kind: Kind, rowId: string, label: string) => (
        <Row rowId={rowId} label={label} description={msT('Up to {count} languages', { count: MAX_FAVORITES })} control={'wide'}>
            <ChecklistMenu
                items={kind === 'subs' ? languages : languages.filter(({ id }) => id !== NONE_VALUE)}
                selected={favorites[kind]}
                emptyLabel={msT('None')}
                onToggle={(code, checked) => toggleFavorite(kind, code, checked)}
            />
        </Row>
    );

    return (
        <React.Fragment>
            <Group title={msT('Languages')} description={msT('Tap a favorite to make it the default for the next playback. Tap it again to clear it.')}>
                {quickRow('subs', 'msQuickSubs', msT('Subtitles'))}
                {quickRow('audio', 'msQuickAudio', msT('Audio'))}
                {favoriteRow('subs', 'msFavSubs', msT('Favorite subtitle languages'))}
                {favoriteRow('audio', 'msFavAudio', msT('Favorite audio languages'))}
            </Group>
            <Group
                title={msT('Subtitle types by audio language')}
                description={msT('For subtitles in the language of the audio. Tick the types in the order you want them. With Off, no subtitles are shown when none of them exists.')}
            >
                {
                    orderLanguages.map((audio, index) => {
                        const order = subtitleOrders[audio] ?? [];
                        return (
                            <Row key={audio} rowId={index === 0 ? 'msSubsOrder' : `msSubsOrder-${audio}`} label={labelOf(audio)} control={'wide'}>
                                <ChecklistMenu
                                    items={subtitleKinds.map(({ id, label }) => ({ id, label: order.includes(id) ? `${order.indexOf(id) + 1}. ${label}` : label }))}
                                    selected={order}
                                    emptyLabel={msT('Automatic')}
                                    onToggle={(kind, checked) => setSubtitleOrders(toggleSubtitleOrder(audio, kind, checked))}
                                />
                            </Row>
                        );
                    })
                }
            </Group>
            <Group title={msT('Quick Play')} description={msT('Watch Now picks the first stream that matches these filters')}>
                <Row rowId={'msQuickPlayRes'} label={msT('Resolution')} control={'wide'}>
                    <ChecklistMenu
                        items={quickPlay()?.RESOLUTIONS ?? []}
                        selected={resolutions}
                        emptyLabel={msT('Any')}
                        onToggle={(id, checked) => toggleQuickPlay('resolution', id, checked)}
                    />
                </Row>
                <Row rowId={'msQuickPlayQuality'} label={msT('Quality')} control={'wide'}>
                    <ChecklistMenu
                        items={quickPlay()?.QUALITIES ?? []}
                        selected={qualities}
                        emptyLabel={msT('Any')}
                        onToggle={(id, checked) => toggleQuickPlay('quality', id, checked)}
                    />
                </Row>
            </Group>
            <Group title={msT('Autoskip')}>
                <Row rowId={'msAutoskip'} label={msT('Skip automatically')} stackOnPhone={true}>
                    <Pills items={AUTOSKIP.map(({ id, label }) => ({ id, label: msT(label) }))} isActive={(id) => autoskip[id]} onToggle={toggleAutoskip} />
                </Row>
            </Group>
            <Group>
                <Row rowId={'msReload'} label={msT('Reload MyStremio')} description={msT('Restarts the interface, for example after changing plugins')}>
                    <RowButton label={msT('Reload')} icon={'replay'} onClick={() => location.reload()} />
                </Row>
            </Group>
        </React.Fragment>
    );
};

export default QuickSettings;
