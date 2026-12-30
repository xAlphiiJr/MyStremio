// MyStremio: downloads for watching without internet (Windows shell, custom_api/downloads.rs). Android has its own
// page (assets/android/downloads.js); there the shell capability "downloads" is missing and nothing here shows.

import { useSyncExternalStore } from 'react';
import { msT } from 'stremio/common/mystremioI18n';

export type Download = {
    uid: string,
    url: string,
    title: string,
    season: number | null,
    episode: number | null,
    episodeTitle: string,
    year: string,
    stream: string,
    route: string,
    type: string,
    metaId: string,
    added: number,
    size: number,
    bytes: number,
    position: number,
    duration: number,
    poster: boolean,
    state: 'queued' | 'running' | 'paused' | 'failed' | 'done',
    note: string | null,
    code: number | null,
};

type Downloads = {
    items: Download[],
    used: number,
    free: number,
};

// What the core knows about a stream beyond the web UI's own type.
type CoreStream = Stream & {
    behaviorHints?: {
        filename?: string | null,
        videoSize?: number | null,
        proxyHeaders?: { request?: Record<string, string> } | null,
    },
    subtitles?: { url: string, lang: string }[],
};

const POLL_INTERVAL = 1500;

const invoke = (method: string, params?: object): Promise<any> => {
    const api = (window as any).StremioCustomAPI;
    return api ? api.invoke(method, params) : Promise.reject(new Error('Shell not ready'));
};

export const isLoading = ({ state }: Download) => state !== 'done' && state !== 'failed';

let downloads: Downloads | null = null;
let timer: ReturnType<typeof setTimeout>;
const listeners = new Set<() => void>();

// Asks again by itself only while something downloads.
export const refreshDownloads = async () => {
    try {
        const first = downloads === null;
        downloads = await invoke('downloads-list') as Downloads;
        listeners.forEach((listener) => listener());
        // Started without internet: the catalogs stay empty, so open on what can be watched.
        if (first && !navigator.onLine && /^(#\/?)?$/.test(location.hash) && downloads.items.some(({ state }) => state === 'done')) {
            location.hash = '#/downloads';
        }
    } catch (error) {
        console.error('Downloads', error);
    }
    clearTimeout(timer);
    if (downloads?.items.some(isLoading)) timer = setTimeout(refreshDownloads, POLL_INTERVAL);
};

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    if (downloads === null) {
        if ((window as any).StremioCustomAPI) refreshDownloads();
        else document.addEventListener('stremio-custom-bootstrap-ready', refreshDownloads, { once: true });
    }
    return () => {
        listeners.delete(listener);
    };
};

const never = () => () => { /* empty */ };

// enabled = the shell has downloads; Android's does not answer (its page is its own), every question would time out.
export const useDownloads = (enabled = true) => useSyncExternalStore(enabled ? subscribe : never, () => downloads);

export const removeDownloads = async (uids: string[]) => {
    for (const uid of uids) await invoke('downloads-remove', { uid });
    await refreshDownloads();
};

export const retryDownload = async (uid: string) => {
    await invoke('downloads-retry', { uid });
    await refreshDownloads();
};

export const getPoster = (uid: string): Promise<string | null> => invoke('downloads-poster', { uid });

export const formatSize = (bytes: number) => bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : `${bytes > 0 ? Math.max(1, Math.round(bytes / 1024 ** 2)) : 0} MB`;

export const getPercent = ({ size, bytes }: Download) => size > 0 ? Math.min(99, Math.floor(bytes / size * 100)) : 0;

export const getVideoSize = (stream: Stream) => (stream as CoreStream).behaviorHints?.videoSize || 0;

// Why a stream cannot be downloaded: only one file behind a plain http(s) address can (Debrid, Usenet, direct links).
export const getBlockReason = ({ infoHash, url }: Stream): string | null => {
    if (infoHash || /^magnet:/i.test(url || '')) return msT('Torrents can\'t be downloaded');
    if (!/^https?:\/\//i.test(url || '')) return msT('This stream is not a video file');
    // The streaming server on this PC.
    if (/^https?:\/\/(127\.0\.0\.1|localhost):11470\//i.test(url || '')) return msT('Torrents can\'t be downloaded');
    if (/\.(m3u8|mpd)([?#]|$)/i.test(url || '')) return msT('Live streams can\'t be downloaded');
    return null;
};

export const getNoteText = ({ note, code }: Download): string => {
    switch (note) {
        case 'queued': return msT('Waiting to start');
        case 'lost': return msT('Connection lost, trying again');
        case 'refused': return msT('The server refused (HTTP {code}), the link may have expired', { code });
        case 'space': return msT('Not enough free space');
        case 'write': return msT('Could not write the file');
        case 'gone': return msT('The file is gone');
        case 'not-video': return msT('This stream is not a video file');
        case 'live': return msT('Live streams can\'t be downloaded');
        default: return msT('Download failed');
    }
};

// Starts the download of a stream on the open title page. `details` is the core's meta_details state.
export const startDownload = async (stream: Stream, details: any): Promise<{ type: 'success' | 'info' | 'error', title: string }> => {
    const { url, name, deepLinks, behaviorHints, subtitles } = stream as CoreStream;
    const content = details?.metaItem?.content;
    const meta = content?.type === 'Ready' ? content.content : null;
    // From the stream itself: the page may already have moved on to another episode.
    const videoId = decodeURIComponent((deepLinks?.player || '').split('/').pop() || '');
    const video = meta?.videos?.find(({ id }: Video) => id === videoId);
    const episode = typeof video?.season === 'number' && typeof video?.episode === 'number' ? video : null;
    const answer = await invoke('downloads-start', {
        url,
        headers: behaviorHints?.proxyHeaders?.request || {},
        title: meta?.name || behaviorHints?.filename || msT('Download'),
        season: episode?.season ?? null,
        episode: episode?.episode ?? null,
        episodeTitle: episode?.title || '',
        year: String(meta?.releaseInfo || ''),
        stream: (name || '').replace(/\s+/g, ' ').trim(),
        size: Math.round(behaviorHints?.videoSize || 0),
        filename: behaviorHints?.filename || '',
        poster: meta?.poster || '',
        route: deepLinks?.player || '',
        type: meta?.type || '',
        metaId: meta?.id || '',
        subtitles: (subtitles || []).map(({ url, lang }) => ({ url, lang })),
    }).catch(() => null);
    await refreshDownloads();
    switch (answer?.status) {
        case 'started': return { type: 'success', title: msT('Download started') };
        case 'exists': return { type: 'info', title: msT('Already in Downloads') };
        case 'space': return { type: 'error', title: msT('Not enough free space: {needed} needed, {free} free', { needed: formatSize(answer.needed), free: formatSize(answer.free) }) };
        default: return { type: 'error', title: msT('Could not start the download') };
    }
};
