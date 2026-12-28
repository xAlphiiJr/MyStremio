// MyStremio: Settings > Content. Order and show/hide catalogs per page (Board, Discover, Search) and stream addons.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import { useProfile, useTranslate } from 'stremio/common';
import { Image, SegmentedControl, Toggle } from 'stremio/components';
import { catalogKey, importLegacyBoardHides, Section, SHOWS_ON, sortByOrder, updateSection, useContentPrefs } from 'stremio/common/mystremioContent';
import { useMsT } from 'stremio/common/mystremioI18n';
import attachReorder from 'stremio/common/mystremioReorder';
import { Group } from '../components';
import styles from './Content.less';

type Entry = { key: string, label: string, logo?: string };

const TABS: { value: Section, label: string }[] = [
    { value: 'board', label: 'Board' },
    { value: 'discover', label: 'Discover' },
    { value: 'search', label: 'Search' },
    { value: 'streams', label: 'Streams' },
];

const EMPTY: Record<Section, string> = {
    board: 'None of your addons has catalogs for the Board',
    discover: 'None of your addons has catalogs for Discover',
    search: 'None of your addons supports search',
    streams: 'None of your addons provides streams',
};

const hasStreams = (addon: any) => (addon.manifest.resources ?? [])
    .some((resource: any) => (typeof resource === 'string' ? resource : resource?.name) === 'stream');

const move = (keys: string[], from: number, to: number) => {
    const next = keys.slice();
    next.splice(to, 0, ...next.splice(from, 1));
    return next;
};

const GRIP = (
    <svg className={styles['grip']} viewBox={'0 0 10 16'} aria-hidden={'true'}>
        {[3, 8, 13].map((y) => [2.5, 7.5].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r={1.5} />))}
    </svg>
);

const Content = () => {
    const msT = useMsT();
    const t = useTranslate();
    const profile = useProfile();
    const prefs = useContentPrefs();
    const [tab, setTab] = useState<Section>('board');
    const listRef = useRef<HTMLUListElement>(null);

    useEffect(() => importLegacyBoardHides(profile.addons), [profile.addons]);

    const entries = useMemo((): Entry[] => {
        const addons: any[] = profile.addons;
        if (tab === 'streams') {
            return addons.filter(hasStreams).map((addon) => ({
                key: addon.transportUrl,
                label: addon.manifest.name,
                logo: addon.manifest.logo,
            }));
        }
        return addons.flatMap((addon) => (addon.manifest.catalogs ?? []).filter(SHOWS_ON[tab]).map((catalog: any) => ({
            key: catalogKey(addon.transportUrl, catalog.type, catalog.id),
            label: `${addon.manifest.name} - ${t.catalogTitle({ addon, id: catalog.id, name: catalog.name || catalog.id, type: catalog.type })}`,
            logo: addon.manifest.logo,
        })));
    }, [tab, profile.addons, t]);

    const list = useMemo(() => sortByOrder(entries, ({ key }) => key, prefs[tab].order).map(({ item }) => item), [entries, prefs, tab]);
    const hidden = prefs[tab].hidden;

    const onMove = useRef((_from: number, _to: number) => {});
    onMove.current = (from, to) => updateSection(tab, { order: move(list.map(({ key }) => key), from, to) });

    const empty = list.length === 0;
    useEffect(() => {
        if (listRef.current) return attachReorder(listRef.current, (from, to) => onMove.current(from, to));
    }, [tab, empty]);

    const onSelectTab = useCallback((value: string) => {
        setTab(value as Section);
    }, []);

    const toggle = useCallback((key: string) => {
        updateSection(tab, { hidden: hidden.includes(key) ? hidden.filter((item) => item !== key) : [...hidden, key] });
    }, [tab, hidden]);

    return (
        <Group
            title={msT('Organize content')}
            description={msT('Rearrange catalogs with drag and drop. Hide or show any of them on each page they are available.')}
            padded
        >
            <SegmentedControl options={TABS.map(({ value, label }) => ({ value, label: msT(label) }))} value={tab} ariaLabel={msT('Page')} stretch onSelect={onSelectTab} />
            {
                empty ?
                    <div className={styles['empty']}>{msT(EMPTY[tab])}</div>
                    :
                    <ul key={tab} ref={listRef} className={styles['list']} role={'list'}>
                        {list.map((entry, index) => {
                            const shown = !hidden.includes(entry.key);
                            return (
                                <li
                                    key={entry.key}
                                    data-key={entry.key}
                                    className={classNames(styles['item'], { [styles['off']]: !shown })}
                                >
                                    <div
                                        className={styles['handle']}
                                        data-handle
                                        role={'button'}
                                        tabIndex={0}
                                        title={msT('Drag to reorder, or press Enter and use the arrow keys')}
                                        aria-label={msT('Move {name}, position {position} of {count}', { name: entry.label, position: index + 1, count: list.length })}
                                    >
                                        {GRIP}
                                    </div>
                                    <Image
                                        className={styles['logo']}
                                        src={entry.logo}
                                        alt={''}
                                        draggable={false}
                                        renderFallback={() => <Icon className={classNames(styles['logo'], styles['fallback'])} name={'addons-outline'} />}
                                    />
                                    <div className={styles['label']} title={entry.label}>{entry.label}</div>
                                    <Toggle className={styles['toggle']} checked={shown} onClick={() => toggle(entry.key)}>
                                        <span className={styles['sr-only']}>{shown ? msT('Hide {name}', { name: entry.label }) : msT('Show {name}', { name: entry.label })}</span>
                                    </Toggle>
                                </li>
                            );
                        })}
                    </ul>
            }
        </Group>
    );
};

export default Content;
