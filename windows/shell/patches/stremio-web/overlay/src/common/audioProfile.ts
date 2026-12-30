// MyStremio: sound profiles. The default comes from Settings > Player, the player can switch it for one title.
// Kept per device, not per account: it depends on the speakers. The app builds the filters
// (audio_profile.rs on Windows, SoundEffects.kt on Android).

import { useSyncExternalStore } from 'react';

const PROFILE_KEY = 'mystremio-audio-profile';
const GAINS_KEY = 'mystremio-audio-equalizer';

const PROFILES = ['original', 'night', 'voices', 'steady', 'equalizer', 'direct'] as const;
type AudioProfile = typeof PROFILES[number];

// What each slider covers; audio_profile.rs and SoundEffects.kt have the same bands.
const BANDS = ['20\u2013100\u00a0Hz', '100\u2013400\u00a0Hz', '0.4\u20131.6\u00a0kHz', '1.6\u20136\u00a0kHz', '6\u201320\u00a0kHz'];
const MAX_GAIN = 12;
const FLAT = BANDS.map(() => 0);

type State = {
    saved: AudioProfile,
    gains: number[],
    // The profile picked in the player, for that title until the app closes.
    picked: { title: string | null, profile: AudioProfile } | null,
};

const isProfile = (value: unknown): value is AudioProfile => PROFILES.some((profile) => profile === value);

const read = (): State => {
    let saved: AudioProfile = 'original';
    let gains = FLAT;
    try {
        const profile = localStorage.getItem(PROFILE_KEY);
        if (isProfile(profile)) saved = profile;
        let stored = JSON.parse(localStorage.getItem(GAINS_KEY) || 'null');
        // The first version had ten bands: two of them make one of today's.
        if (Array.isArray(stored) && stored.length === 2 * BANDS.length) {
            const ten = stored;
            stored = BANDS.map((_, index) => Math.round((ten[2 * index] + ten[2 * index + 1]) / 2));
        }
        if (Array.isArray(stored) && stored.length === BANDS.length && stored.every((gain) => Number.isFinite(gain))) {
            gains = stored.map((gain) => Math.max(-MAX_GAIN, Math.min(MAX_GAIN, gain)));
        }
    } catch (_) { /* unreadable: the defaults */ }
    return { saved, gains, picked: null };
};

let state = read();
let listeners: (() => void)[] = [];

const subscribe = (listener: () => void) => {
    listeners = listeners.concat(listener);
    return () => {
        listeners = listeners.filter((entry) => entry !== listener);
    };
};

const update = (change: Partial<State>) => {
    state = { ...state, ...change };
    listeners.forEach((listener) => listener());
};

const saveProfile = (saved: AudioProfile) => {
    localStorage.setItem(PROFILE_KEY, saved);
    update({ saved, picked: null });
};

const saveGains = (gains: number[]) => {
    localStorage.setItem(GAINS_KEY, JSON.stringify(gains));
    update({ gains });
};

const pickProfile = (title: string | null, profile: AudioProfile) => update({ picked: { title, profile } });

const useAudioProfile = () => useSyncExternalStore(subscribe, () => state);

// What plays for this title.
const profileFor = ({ saved, picked }: State, title: string | null) => picked && picked.title === title ? picked.profile : saved;

export { AudioProfile, BANDS, FLAT, MAX_GAIN, PROFILES, pickProfile, profileFor, saveGains, saveProfile, useAudioProfile };
