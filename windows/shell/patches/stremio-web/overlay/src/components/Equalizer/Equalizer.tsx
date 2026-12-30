// MyStremio: the equalizer's sliders, used in Settings > Player and in the player's audio menu.

import React, { CSSProperties } from 'react';
import classNames from 'classnames';
import { BANDS, MAX_GAIN, saveGains, useAudioProfile } from 'stremio/common/audioProfile';
import styles from './Equalizer.less';

const Equalizer = ({ className }: { className?: string }) => {
    const { gains } = useAudioProfile();

    return (
        <div className={classNames(className, styles['equalizer'])}>
            {
                BANDS.map((range, index) => (
                    <label key={range} className={styles['band']}>
                        <span className={styles['gain']}>{gains[index] > 0 ? `+${gains[index]}` : gains[index]} dB</span>
                        <span className={styles['slot']}>
                            <input
                                className={styles['slider']}
                                style={{ '--level': (gains[index] + MAX_GAIN) / (2 * MAX_GAIN) } as CSSProperties}
                                type={'range'}
                                min={-MAX_GAIN}
                                max={MAX_GAIN}
                                step={1}
                                value={gains[index]}
                                aria-label={range}
                                aria-valuetext={`${gains[index]} dB`}
                                // A focused slider takes the keyboard: without this the player's shortcuts stay dead after a drag.
                                onPointerUp={({ currentTarget }) => currentTarget.blur()}
                                onKeyDown={({ key, currentTarget, nativeEvent }) => {
                                    if (key === 'Escape') currentTarget.blur();
                                    // Left and right move the slider, as on every other page; in the player the arrows would only move the focus.
                                    if (/^Arrow(Left|Right)$/.test(key)) Object.assign(nativeEvent, { spatialNavigationPrevented: true });
                                }}
                                onChange={({ target }) => saveGains(gains.map((gain, i) => i === index ? Number(target.value) : gain))}
                            />
                        </span>
                        <span className={styles['range']}>{range}</span>
                    </label>
                ))
            }
        </div>
    );
};

export default Equalizer;
