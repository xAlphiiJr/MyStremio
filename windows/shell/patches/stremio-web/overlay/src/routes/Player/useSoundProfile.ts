// MyStremio: tells the app's player which sound profile belongs to the title.

import { useEffect, useRef } from 'react';
import { usePlatform } from 'stremio/common';
import { AudioProfile, profileFor, useAudioProfile } from 'stremio/common/audioProfile';

const SLIDER_DELAY = 150;

const useSoundProfile = (title: string | null) => {
    const { shell } = usePlatform();
    const supported = shell.capabilities.audioProfiles;
    const state = useAudioProfile();
    const { gains } = state;
    const profile = profileFor(state, title);
    const sent = useRef<AudioProfile | null>(null);

    useEffect(() => {
        if (!supported) return;
        const send = () => shell.send('mpv-set-audio-profile', [profile, gains]);
        if (sent.current !== profile) {
            sent.current = profile;
            send();
            return;
        }
        // A moving slider: every change makes mpv build its filters again.
        const timer = setTimeout(send, SLIDER_DELAY);
        return () => clearTimeout(timer);
    }, [supported, profile, gains]);
};

export default useSoundProfile;
