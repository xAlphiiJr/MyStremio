// MyStremio: switches the sound profile for the title that plays; the default is in Settings > Player.

import React from 'react';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import { useMsT } from 'stremio/common/mystremioI18n';
import { pickProfile, profileFor, useAudioProfile } from 'stremio/common/audioProfile';
import useAudioProfiles from 'stremio/common/useAudioProfiles';
import { Button } from 'stremio/components';
import Equalizer from 'stremio/components/Equalizer';
import styles from './AudioMenu.less';

type Props = {
    title: string | null,
    open: boolean,
    setOpen: (open: boolean) => void,
};

const showActive = (element: HTMLElement | null) => element?.querySelector('.selected')?.scrollIntoView({ block: 'nearest' });

const SoundMenu = ({ title, open, setOpen }: Props) => {
    const msT = useMsT();
    const profiles = useAudioProfiles();
    const active = profileFor(useAudioProfile(), title);
    const current = profiles.find(({ value }) => value === active) ?? profiles[0];

    if (!current) return null;

    return (
        <div className={classNames(styles['container'], styles['sound'])}>
            <div className={styles['header']}>
                {msT('Sound profile')}
            </div>
            {
                open &&
                    <div ref={showActive} className={classNames(styles['list'], styles['options'])}>
                        {
                            profiles.map(({ value, label, description }) => (
                                <Button
                                    key={value}
                                    title={label}
                                    className={classNames(styles['option'], { 'selected': active === value })}
                                    aria-pressed={active === value}
                                    onClick={() => {
                                        pickProfile(title, value);
                                        setOpen(false);
                                    }}
                                >
                                    <div className={styles['info']}>
                                        <div className={styles['lang']}>{label}</div>
                                        <div className={styles['label']}>{description}</div>
                                    </div>
                                    {
                                        active === value &&
                                            <div className={styles['icon']} />
                                    }
                                </Button>
                            ))
                        }
                    </div>
            }
            {
                active === 'equalizer' && !open &&
                    <div className={styles['equalizer']}>
                        <Equalizer />
                    </div>
            }
            <div className={classNames(styles['list'], styles['pill'])}>
                <Button className={styles['option']} title={current.label} aria-expanded={open} onClick={() => setOpen(!open)}>
                    <div className={styles['info']}>
                        <div className={styles['lang']}>{current.label}</div>
                        <div className={styles['label']}>{current.description}</div>
                    </div>
                    <Icon name={'caret-down'} className={classNames(styles['caret'], { [styles['open']]: open })} />
                </Button>
            </div>
        </div>
    );
};

export default SoundMenu;
