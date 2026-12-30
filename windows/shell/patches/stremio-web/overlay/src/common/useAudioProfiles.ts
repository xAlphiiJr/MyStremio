// MyStremio: the sound profiles this device can play, with their texts.

import { useMsT } from 'stremio/common/mystremioI18n';
import { usePlatform } from 'stremio/common/Platform';
import { AudioProfile, PROFILES } from './audioProfile';

const useAudioProfiles = () => {
    const msT = useMsT();
    const { shell, name } = usePlatform();

    const texts: Record<AudioProfile, [string, string]> = {
        original: [msT('Original'), msT('Sound as it is in the stream')],
        night: [msT('Night'), msT('Loud scenes quieter, voices louder')],
        voices: [msT('Clear voices'), msT('Voices louder than music and effects')],
        steady: [msT('Steady volume'), msT('Evens out quiet and loud parts')],
        equalizer: [msT('Equalizer'), msT('Your own sound')],
        direct: [msT('Direct'), msT('Untouched to your receiver, other apps stay silent')],
    };

    // Direct needs exclusive use of the sound device, which only Windows has.
    return PROFILES
        .filter((profile) => shell.capabilities.audioProfiles && (profile !== 'direct' || name === 'windows'))
        .map((value) => ({ value, label: texts[value][0], description: texts[value][1] }));
};

export default useAudioProfiles;
