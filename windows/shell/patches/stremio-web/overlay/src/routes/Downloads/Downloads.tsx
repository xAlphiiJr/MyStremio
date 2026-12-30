// MyStremio: the Downloads page. Films are one row, a series is one card that opens to its episodes.

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import { useRouteFocused } from 'stremio/common';
import { useMsT } from 'stremio/common/mystremioI18n';
import { Download, formatSize, getNoteText, getPercent, getPoster, isLoading, refreshDownloads, removeDownloads, retryDownload, useDownloads } from 'stremio/common/mystremioDownloads';
import { Button, MainNavBars } from 'stremio/components';
import styles from './Downloads.less';

type Group = {
    key: string,
    items: Download[],
    series: boolean,
};

const DELETE_CONFIRM_TIME = 3000;

const isEpisode = ({ season, episode }: Download) => season !== null && episode !== null;

// The title downloaded last comes first (the shell lists the newest first).
const getGroups = (items: Download[]): Group[] => {
    const groups: Group[] = [];
    items.forEach((item) => {
        const key = item.metaId || item.title;
        const group = groups.find((group) => group.key === key);
        if (group) group.items.push(item);
        else groups.push({ key, items: [item], series: false });
    });
    return groups.map(({ key, items }) => ({
        key,
        items: items.sort((a, b) => (a.season ?? 0) - (b.season ?? 0) || (a.episode ?? 0) - (b.episode ?? 0)),
        series: items.some((item) => item.type === 'series' || isEpisode(item)),
    }));
};

const useOnline = () => {
    const [online, setOnline] = useState(navigator.onLine);
    useEffect(() => {
        const update = () => setOnline(navigator.onLine);
        window.addEventListener('online', update);
        window.addEventListener('offline', update);
        return () => {
            window.removeEventListener('online', update);
            window.removeEventListener('offline', update);
        };
    }, []);
    return online;
};

const Poster = ({ items }: { items: Download[] }) => {
    const uid = items.find(({ poster }) => poster)?.uid;
    const [src, setSrc] = useState<string | null>(null);
    useEffect(() => {
        let current = true;
        if (uid) getPoster(uid).then((poster) => current && setSrc(poster)).catch(() => { /* stays empty */ });
        return () => {
            current = false;
        };
    }, [uid]);
    return (
        <div className={styles['poster']}>
            {src ? <img src={src} alt={''} /> : null}
        </div>
    );
};

// Gigabytes are gone with one click, so the first click only asks.
const DeleteButton = ({ uids, title, label }: { uids: string[], title: string, label?: string }) => {
    const msT = useMsT();
    const [sure, setSure] = useState(false);

    useEffect(() => {
        if (!sure) return;
        const timeout = setTimeout(() => setSure(false), DELETE_CONFIRM_TIME);
        return () => clearTimeout(timeout);
    }, [sure]);

    const onClick = useCallback(() => {
        if (sure) removeDownloads(uids);
        setSure(!sure);
    }, [sure, uids]);

    return (
        <Button className={classNames(sure || label ? styles['pill'] : styles['icon-button'], { [styles['danger']]: sure })} title={title} tabIndex={0} onClick={onClick}>
            {sure ? msT('Delete') : label ?? <Icon className={styles['icon']} name={'bin'} />}
        </Button>
    );
};

// One bar: how much is downloaded, and once it is, how much is watched.
const Bar = ({ item }: { item: Download }) => {
    const part = isLoading(item) ? (item.size > 0 ? item.bytes / item.size : 0) :
        item.state === 'done' && item.duration > 0 ? item.position / item.duration : 0;
    return part > 0 || isLoading(item) ?
        <div className={styles['bar']}>
            <div className={styles['value']} style={{ width: `${Math.min(1, part) * 100}%` }} />
        </div>
        :
        null;
};

const useStateText = () => {
    const msT = useMsT();
    return (item: Download) => {
        const { state, size, bytes, position, duration } = item;
        if (state === 'done') {
            const left = duration > 0 && position > 0 ? Math.ceil((duration - position) / 60) : 0;
            return formatSize(size) + (left > 0 ? ` · ${msT('{minutes} min left', { minutes: left })}` : '');
        }
        if (state === 'running') {
            return size > 0 ? `${getPercent(item)}% · ${msT('{done} of {total}', { done: formatSize(bytes), total: formatSize(size) })}` : formatSize(bytes);
        }
        return getNoteText(item) + (bytes > 0 ? ` · ${formatSize(bytes)}` : '');
    };
};

type RowProps = {
    item: Download,
    title: string,
    detail?: string,
    lead: React.ReactNode,
    deleteTitle: string,
};

const Row = ({ item, title, detail, lead, deleteTitle }: RowProps) => {
    const msT = useMsT();
    const stateText = useStateText();
    const uids = useMemo(() => [item.uid], [item.uid]);
    const playable = item.state === 'done';

    const content = (
        <React.Fragment>
            {lead}
            <div className={styles['text']}>
                <div className={styles['title']}>{title}</div>
                {detail ? <div className={styles['meta']}>{detail}</div> : null}
                <div className={classNames(styles['meta'], { [styles['failed']]: item.state === 'failed' })}>{stateText(item)}</div>
                <Bar item={item} />
            </div>
            {playable ? <Icon className={styles['play']} name={'play'} /> : null}
        </React.Fragment>
    );

    return (
        <div className={styles['row']}>
            {
                playable ?
                    <Button className={classNames(styles['main'], styles['clickable'])} title={title} href={item.route}>{content}</Button>
                    :
                    <div className={styles['main']}>{content}</div>
            }
            {
                item.state === 'failed' ?
                    <Button className={styles['pill']} title={msT('Try again')} tabIndex={0} onClick={() => retryDownload(item.uid)}>{msT('Try again')}</Button>
                    :
                    null
            }
            <DeleteButton uids={uids} title={deleteTitle} />
        </div>
    );
};

const SeriesCard = ({ items }: { items: Download[] }) => {
    const msT = useMsT();
    const [open, setOpen] = useState(false);
    const count = items.length === 1 ? msT('{count} episode', { count: 1 }) : msT('{count} episodes', { count: items.length });
    const loading = items.filter(isLoading).length;
    const failed = items.filter(({ state }) => state === 'failed').length;
    const size = items.reduce((sum, item) => sum + (item.state === 'done' ? item.size : 0), 0);
    const status = loading > 0 ? msT('Downloading {count} of {total}', { count: loading, total: items.length }) :
        failed > 0 ? msT('{count} failed · open to try again', { count: failed }) : msT('Ready to watch');

    return (
        <React.Fragment>
            <div className={styles['row']}>
                <Button className={classNames(styles['main'], styles['clickable'])} title={items[0].title} tabIndex={0} aria-expanded={open} onClick={() => setOpen(!open)}>
                    <Poster items={items} />
                    <div className={styles['text']}>
                        <div className={styles['title']}>{items[0].title}</div>
                        <div className={styles['meta']}>{count + (size > 0 ? ` · ${formatSize(size)}` : '')}</div>
                        <div className={styles['meta']}>{status}</div>
                    </div>
                    <Icon className={classNames(styles['chevron'], { [styles['open']]: open })} name={'chevron-forward'} />
                </Button>
            </div>
            {
                open ?
                    <div className={styles['episodes']}>
                        {
                            items.map((item, index) => (
                                <React.Fragment key={item.uid}>
                                    {
                                        item.season !== null && item.season !== items[index - 1]?.season ?
                                            <div className={styles['season']}>{msT('Season {season}', { season: item.season })}</div>
                                            :
                                            null
                                    }
                                    <Row
                                        item={item}
                                        title={item.episodeTitle || (item.episode !== null ? msT('Episode {episode}', { episode: item.episode }) : item.title)}
                                        lead={<div className={styles['number']}>{item.episode ?? '·'}</div>}
                                        deleteTitle={msT('Delete episode')}
                                    />
                                </React.Fragment>
                            ))
                        }
                        {
                            items.length > 1 ?
                                <div className={styles['footer']}>
                                    <DeleteButton uids={items.map(({ uid }) => uid)} title={msT('Delete all episodes')} label={msT('Delete all {episodes}', { episodes: count })} />
                                </div>
                                :
                                null
                        }
                    </div>
                    :
                    null
            }
        </React.Fragment>
    );
};

const Downloads = () => {
    const msT = useMsT();
    const routeFocused = useRouteFocused();
    const online = useOnline();
    const downloads = useDownloads();
    const groups = useMemo(() => getGroups(downloads?.items ?? []), [downloads]);

    // Back from the player: the place where it was left has changed.
    useEffect(() => {
        if (routeFocused) refreshDownloads();
    }, [routeFocused]);

    return (
        <MainNavBars className={styles['downloads-container']} route={'downloads'}>
            <div className={styles['content']}>
                <div className={styles['page']}>
                    <h1 className={styles['heading']}>{msT('Downloads')}</h1>
                    {
                        !online ?
                            <div className={styles['offline']}>
                                <b>{msT('You\'re offline')}</b>
                                {groups.length > 0 ? <div className={styles['meta']}>{msT('Everything here plays without internet.')}</div> : null}
                            </div>
                            :
                            null
                    }
                    {
                        groups.map(({ key, items, series }) => (
                            <div key={key} className={styles['card']}>
                                {
                                    series ?
                                        <SeriesCard items={items} />
                                        :
                                        items.map((item) => (
                                            <Row
                                                key={item.uid}
                                                item={item}
                                                title={item.title}
                                                detail={[item.year, item.stream].filter(Boolean).join(' · ')}
                                                lead={<Poster items={items} />}
                                                deleteTitle={msT('Delete download')}
                                            />
                                        ))
                                }
                            </div>
                        ))
                    }
                    {
                        downloads !== null && groups.length === 0 ?
                            <div className={styles['empty']}>
                                <Icon className={styles['icon']} name={'download'} />
                                <b>{msT('No downloads yet')}</b>
                                <div className={styles['meta']}>{msT('On a movie or episode, right-click a stream and choose Download.')}</div>
                            </div>
                            :
                            null
                    }
                    {
                        downloads !== null && groups.length > 0 ?
                            <div className={styles['meta']}>{msT('{used} used · {free} free on this device', { used: formatSize(downloads.used), free: formatSize(downloads.free) })}</div>
                            :
                            null
                    }
                </div>
            </div>
        </MainNavBars>
    );
};

export default Downloads;
