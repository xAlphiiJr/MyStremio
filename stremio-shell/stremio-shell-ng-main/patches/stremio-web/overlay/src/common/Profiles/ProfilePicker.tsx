import React, { useCallback, useEffect, useState } from 'react';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import Icon from '@stremio/stremio-icons/react';
import { Button } from 'stremio/components';
import { type UserProfile, getAvatarUrl } from './api';
import PinCode, { PIN_LENGTH } from './PinCode';
import styles from './Profiles.less';

type Props = {
    profiles: UserProfile[],
    // Counts rejected switches, so a wrong PIN clears the field.
    failures: number,
    onSelect: (profile: UserProfile, pin?: string) => void,
    onLogout: () => void,
    // Missing while the app is locked: a profile has to be picked.
    onClose?: () => void,
};

const ProfilePicker = ({ profiles, failures, onSelect, onLogout, onClose }: Props) => {
    const { t } = useTranslation();
    const [pinProfile, setPinProfile] = useState<UserProfile | null>(null);
    const [pin, setPin] = useState('');

    const onProfileClick = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
        const profile = profiles.find(({ _id }) => _id === event.currentTarget.dataset.id);
        if (!profile) return;
        if (profile.hasPin) {
            setPin('');
            setPinProfile(profile);
        } else {
            onSelect(profile);
        }
    }, [profiles, onSelect]);

    const onPinChange = useCallback((value: string) => {
        setPin(value);
        if (value.length === PIN_LENGTH && pinProfile) {
            onSelect(pinProfile, value);
        }
    }, [pinProfile, onSelect]);

    const closePin = useCallback(() => {
        setPinProfile(null);
    }, []);

    useEffect(() => {
        setPin('');
    }, [failures]);

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            if (pinProfile) {
                closePin();
            } else {
                onClose?.();
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [pinProfile, closePin, onClose]);

    return (
        <div className={styles['picker']} role={'dialog'} aria-modal={true} aria-label={t('USER_PROFILES_SWITCH_PROFILE_TITLE', { defaultValue: 'Who\'s watching?' })}>
            {
                pinProfile ?
                    <div className={styles['pin-view']}>
                        <img className={styles['avatar']} src={getAvatarUrl(pinProfile)} alt={''} />
                        <div className={styles['name']}>{pinProfile.name}</div>
                        <h1 className={styles['pin-title']}>{t('USER_PROFILES_ENTER_PIN', { defaultValue: 'Enter 4-digit PIN' })}</h1>
                        <PinCode
                            key={failures}
                            label={t('USER_PROFILES_ENTER_PIN', { defaultValue: 'Enter 4-digit PIN' })}
                            value={pin}
                            autoFocus={true}
                            onChange={onPinChange}
                        />
                        <Button className={styles['action']} title={t('BACK', { defaultValue: 'Back' })} onClick={closePin}>
                            <Icon className={styles['icon']} name={'chevron-back'} />
                            <div className={styles['label']}>{t('BACK', { defaultValue: 'Back' })}</div>
                        </Button>
                    </div>
                    :
                    <React.Fragment>
                        <h1 className={styles['title']}>{t('USER_PROFILES_SWITCH_PROFILE_TITLE', { defaultValue: 'Who\'s watching?' })}</h1>
                        <div className={styles['profiles']}>
                            {
                                profiles.map((profile) => (
                                    <Button
                                        key={profile._id}
                                        className={classNames(styles['profile'], { [styles['selected']]: profile.selected })}
                                        title={profile.name}
                                        data-id={profile._id}
                                        onClick={onProfileClick}
                                    >
                                        <div className={styles['avatar-wrapper']}>
                                            <img className={styles['avatar']} src={getAvatarUrl(profile)} alt={''} />
                                            {
                                                profile.hasPin &&
                                                    <div className={styles['lock']}>
                                                        {/* the pinned stremio-icons has no lock glyph */}
                                                        <svg className={styles['icon']} viewBox={'0 0 24 24'} fill={'none'} stroke={'currentColor'} strokeWidth={2} strokeLinecap={'round'} strokeLinejoin={'round'} aria-hidden={true}>
                                                            <rect x={5} y={11} width={14} height={9} rx={2} />
                                                            <path d={'M8 11V8a4 4 0 0 1 8 0v3'} />
                                                        </svg>
                                                    </div>
                                            }
                                        </div>
                                        <div className={styles['name']}>{profile.name}</div>
                                        {
                                            profile.isMaster &&
                                                <div className={styles['role']}>{t('USER_PROFILES_ADMIN', { defaultValue: 'Admin' })}</div>
                                        }
                                    </Button>
                                ))
                            }
                        </div>
                        <div className={styles['actions']}>
                            {
                                onClose &&
                                    <Button className={styles['action']} title={t('BUTTON_CANCEL', { defaultValue: 'Cancel' })} onClick={onClose}>
                                        <Icon className={styles['icon']} name={'close'} />
                                        <div className={styles['label']}>{t('BUTTON_CANCEL', { defaultValue: 'Cancel' })}</div>
                                    </Button>
                            }
                            <Button className={styles['action']} title={t('LOG_OUT')} onClick={onLogout}>
                                <Icon className={styles['icon']} name={'exit'} />
                                <div className={styles['label']}>{t('LOG_OUT')}</div>
                            </Button>
                        </div>
                    </React.Fragment>
            }
        </div>
    );
};

export default ProfilePicker;
