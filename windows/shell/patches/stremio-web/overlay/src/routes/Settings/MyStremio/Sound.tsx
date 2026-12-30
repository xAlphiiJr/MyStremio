// MyStremio: sound profile and equalizer, shown in Settings > Player > Audio.

import React from 'react';
import { usePlatform } from 'stremio/common';
import { BANDS, FLAT, saveGains, saveProfile, useAudioProfile } from 'stremio/common/audioProfile';
import useAudioProfiles from 'stremio/common/useAudioProfiles';
import { useMsT } from 'stremio/common/mystremioI18n';
import { MultiselectMenu } from 'stremio/components';
import Equalizer from 'stremio/components/Equalizer';
import { Row, RowButton } from '../components';
import styles from './MyStremio.less';

const CUSTOM = 'custom';

type Props = {
    passthrough: boolean,
};

const Sound = ({ passthrough }: Props) => {
    const msT = useMsT();
    const { shell } = usePlatform();
    const { saved, gains } = useAudioProfile();
    const profiles = useAudioProfiles();

    if (profiles.length === 0) return null;

    const presets = [
        { value: 'flat', label: msT('Flat'), gains: FLAT },
        { value: 'bass', label: msT('More bass'), gains: [7, 4, 0, 0, 0] },
        { value: 'less-bass', label: msT('Less bass'), gains: [-9, -5, 0, 0, 0] },
        { value: 'treble', label: msT('More treble'), gains: [0, 0, 0, 4, 7] },
        { value: 'small', label: msT('Small speakers'), gains: [-12, 4, 1, 3, 2] },
    ];
    const preset = presets.find((entry) => BANDS.every((_, index) => entry.gains[index] === gains[index]));
    const description = profiles.find(({ value }) => value === saved)?.description;
    const blocksPassthrough = passthrough && shell.capabilities.audioPassthrough && saved !== 'original' && saved !== 'direct';

    return (
        <React.Fragment>
            <Row
                rowId={'msSound'}
                label={msT('Sound profile')}
                description={blocksPassthrough ? `${description}. ${msT('Audio passthrough is paused meanwhile')}` : description}
                control={'wide'}
            >
                <MultiselectMenu className={'multiselect'} portal={true} options={profiles} value={saved} onSelect={saveProfile} />
            </Row>
            <Row rowId={'msEqualizer'} label={msT('Equalizer')} description={msT('For the sound profile of the same name')} control={'wide'}>
                <MultiselectMenu
                    className={'multiselect'}
                    portal={true}
                    options={preset ? presets : [...presets, { value: CUSTOM, label: msT('Custom') }]}
                    value={preset?.value ?? CUSTOM}
                    onSelect={(value: string) => {
                        const next = presets.find((entry) => entry.value === value);
                        if (next) saveGains(next.gains);
                    }}
                />
            </Row>
            <div className={styles['equalizer']}>
                <Equalizer />
                <RowButton label={msT('Reset all')} disabled={gains.every((gain) => gain === 0)} onClick={() => saveGains(FLAT)} />
            </div>
        </React.Fragment>
    );
};

export default Sound;
