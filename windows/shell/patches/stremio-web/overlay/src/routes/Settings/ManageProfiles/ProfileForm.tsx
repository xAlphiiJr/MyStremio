import React, { useCallback, useEffect, useMemo, useState } from 'react';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import { useToast } from 'stremio/common';
import { Button, MultiselectMenu, TextInput, Toggle } from 'stremio/components';
import { AVATAR_COUNT, PIN_LENGTH, PinCode, getAvatarUrl, useProfiles } from 'stremio/common/Profiles';
import type { AddonDescriptor, ProfileFields, UserProfile } from 'stremio/common/Profiles';
import { Group, Row, RowButton } from '../components';
import styles from './ManageProfiles.less';

const LOCK_TIMEOUTS = [0, 300000, 600000, 900000, 1800000, 3600000, 86400000, null];
const SAVE_DELAY = 600;

type Props = {
    // Missing in add mode.
    profile?: UserProfile,
    addons: AddonDescriptor[] | null,
    showLockTimeout: boolean,
    onCreate: (fields: ProfileFields & { cloneAddons: boolean }) => void,
    onUpdate: (profileId: string, fields: ProfileFields) => Promise<boolean>,
    onDelete: (profileId: string) => void,
    onRemoveAddon: (profileId: string, transportUrl: string) => void,
};

const ProfileForm = ({ profile, addons, showLockTimeout, onCreate, onUpdate, onDelete, onRemoveAddon }: Props) => {
    const { t } = useTranslation();
    const toast = useToast();
    const { lockTimeout, setLockTimeout } = useProfiles();
    const [name, setName] = useState(profile?.name ?? '');
    const [avatar, setAvatar] = useState(profile?.avatar);
    const [canManageAddons, setCanManageAddons] = useState(profile?.canManageAddons ?? true);
    const [cloneAddons, setCloneAddons] = useState(true);
    const [pin, setPin] = useState('');
    const [confirmPin, setConfirmPin] = useState('');
    const [pinEditing, setPinEditing] = useState(false);
    const [confirmingDelete, setConfirmingDelete] = useState(false);

    const addMode = profile === undefined;
    const member = profile !== undefined && !profile.isMaster;
    const pinComplete = pin.length === PIN_LENGTH && confirmPin.length === PIN_LENGTH;
    const pinPartial = (pin.length > 0 || confirmPin.length > 0) && !pinComplete;
    const pinTitle = profile?.hasPin ?
        t('USER_PROFILES_CHANGE_PIN', { defaultValue: 'Change the PIN' })
        :
        t('USER_PROFILES_SET_PIN', { defaultValue: 'Set a PIN' });

    // Name, avatar and the addons permission save themselves, like the other settings pages.
    useEffect(() => {
        if (profile === undefined) return;

        const fields: ProfileFields = {};
        if (name.trim().length > 0 && name.trim() !== profile.name) fields.name = name.trim();
        if (avatar !== undefined && avatar !== profile.avatar) {
            fields.avatar = avatar;
            // A Gravatar set in the official app would otherwise keep winning over the picked avatar.
            if (profile.gravatar) fields.gravatarHash = '';
        }
        if (canManageAddons !== profile.canManageAddons) fields.canManageAddons = canManageAddons;
        if (Object.keys(fields).length === 0) return;

        const timeout = setTimeout(() => onUpdate(profile._id, fields), SAVE_DELAY);
        return () => clearTimeout(timeout);
    }, [profile, name, avatar, canManageAddons, onUpdate]);

    const onNameChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
        setName(event.target.value);
    }, []);

    const onAvatarClick = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
        setAvatar(Number(event.currentTarget.dataset.avatar));
    }, []);

    const clearPin = useCallback(() => {
        setPin('');
        setConfirmPin('');
    }, []);

    const pinsMatch = useCallback(() => {
        if (pin === confirmPin) return true;

        toast.show({
            type: 'error',
            title: t('USER_PROFILES_PIN_MATCH_ERROR', { defaultValue: 'PINs do not match' }),
            timeout: 4000,
        });
        clearPin();
        return false;
    }, [pin, confirmPin, toast, t, clearPin]);

    const onSavePin = useCallback(async () => {
        if (profile === undefined || !pinsMatch()) return;
        if (await onUpdate(profile._id, { pin })) {
            clearPin();
            setPinEditing(false);
        }
    }, [profile, pin, pinsMatch, onUpdate, clearPin]);

    const onRemovePin = useCallback(() => {
        if (profile !== undefined) onUpdate(profile._id, { pin: '' });
    }, [profile, onUpdate]);

    const onCancelPin = useCallback(() => {
        clearPin();
        setPinEditing(false);
    }, [clearPin]);

    const onSubmit = useCallback(() => {
        if (!pinsMatch()) return;
        onCreate({
            name: name.trim(),
            cloneAddons,
            canManageAddons,
            ...(avatar !== undefined ? { avatar } : {}),
            ...(pin.length > 0 ? { pin } : {}),
        });
    }, [name, cloneAddons, canManageAddons, avatar, pin, pinsMatch, onCreate]);

    const onUninstall = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
        const { url } = event.currentTarget.dataset;
        if (profile !== undefined && url) onRemoveAddon(profile._id, url);
    }, [profile, onRemoveAddon]);

    const lockTimeoutSelect = useMemo(() => {
        const label = (value: number | null) => {
            if (value === null) return t('NEVER', { defaultValue: 'Never' });
            if (value === 0) return t('SETTINGS_PROFILE_LOCK_ON_RESTART', { defaultValue: 'On restart' });
            const hours = value / 3600000;
            return Number.isInteger(hours) ?
                `${hours} ${t(hours === 1 ? 'HOUR' : 'HOURS', { defaultValue: hours === 1 ? 'hour' : 'hours' })}`
                :
                `${value / 60000} ${t('MINUTES', { defaultValue: 'minutes' })}`;
        };
        return {
            options: LOCK_TIMEOUTS.map((value) => ({ value: `${value}`, label: label(value) })),
            value: `${lockTimeout}`,
            onSelect: (value: string) => setLockTimeout(value === 'null' ? null : parseInt(value, 10)),
        };
    }, [t, lockTimeout, setLockTimeout]);

    return (
        <React.Fragment>
            <Group
                rowId={'identity'}
                title={addMode ?
                    t('SETTINGS_GROUP_NEW_PROFILE', { defaultValue: 'New profile' })
                    :
                    t('SETTINGS_GROUP_NAME_AVATAR', { defaultValue: 'Name and avatar' })}
                padded={true}
            >
                <div className={styles['name-field']}>
                    <img className={styles['avatar']} src={getAvatarUrl({ avatar, gravatar: avatar === profile?.avatar ? profile?.gravatar : undefined })} alt={''} />
                    <label className={styles['field']}>
                        <div className={styles['label']}>{t('USER_PROFILES_PROFILE_NAME', { defaultValue: 'Profile name' })}</div>
                        <TextInput className={styles['input']} value={name} maxLength={40} onChange={onNameChange} />
                    </label>
                </div>
                <div className={styles['label']}>{t('USER_PROFILES_SELECT_AVATAR', { defaultValue: 'Select profile avatar' })}</div>
                <div className={styles['avatars']}>
                    {
                        Array.from({ length: AVATAR_COUNT }, (_, index) => (
                            <Button
                                key={index}
                                className={classNames(styles['avatar-option'], { [styles['selected']]: index === avatar })}
                                title={`${t('USER_PROFILES_AVATAR', { defaultValue: 'Avatar' })} ${index + 1}`}
                                role={'radio'}
                                aria-checked={index === avatar}
                                data-avatar={index}
                                onClick={onAvatarClick}
                            >
                                <img className={styles['image']} src={getAvatarUrl({ avatar: index })} alt={''} loading={'lazy'} />
                            </Button>
                        ))
                    }
                </div>
            </Group>
            <Group rowId={'pin'} title={t('SETTINGS_GROUP_SECURITY', { defaultValue: 'Security' })}>
                <Row
                    label={t('SETTINGS_PIN', { defaultValue: 'PIN' })}
                    description={
                        addMode ?
                            t('SETTINGS_PIN_OPTIONAL', { defaultValue: 'Optional. Lock the profile with 4-digit code' })
                            :
                            profile.hasPin ?
                                t('SETTINGS_PIN_LOCKED', { defaultValue: 'This profile is locked with a 4-digit code.' })
                                :
                                t('USER_PROFILES_SET_PIN_DESCRIPTION', { defaultValue: 'Lock the profile with 4-digit code' })
                    }
                    stackOnPhone={true}
                >
                    {
                        !addMode && !pinEditing &&
                            <div className={styles['buttons']}>
                                {
                                    profile.hasPin &&
                                        <RowButton label={t('USER_PROFILES_REMOVE_PIN', { defaultValue: 'Remove PIN' })} onClick={onRemovePin} />
                                }
                                <RowButton label={pinTitle} onClick={() => setPinEditing(true)} />
                            </div>
                    }
                </Row>
                {
                    (addMode || pinEditing) &&
                        <div className={styles['pin-fields']}>
                            <div className={styles['pin-field']}>
                                <div className={styles['label']}>{pinTitle}</div>
                                <PinCode label={pinTitle} value={pin} autoFocus={pinEditing} onChange={setPin} />
                            </div>
                            <div className={styles['pin-field']}>
                                <div className={styles['label']}>{t('USER_PROFILES_CONFIRM_PIN', { defaultValue: 'Repeat PIN' })}</div>
                                <PinCode label={t('USER_PROFILES_CONFIRM_PIN', { defaultValue: 'Repeat PIN' })} value={confirmPin} onChange={setConfirmPin} />
                            </div>
                            {
                                !addMode &&
                                    <div className={styles['buttons']}>
                                        <RowButton label={t('BUTTON_CANCEL', { defaultValue: 'Cancel' })} onClick={onCancelPin} />
                                        <RowButton variant={'primary'} label={t('USER_PROFILES_SAVE_PIN', { defaultValue: 'Save PIN' })} disabled={!pinComplete} onClick={onSavePin} />
                                    </div>
                            }
                        </div>
                }
                {
                    !addMode && showLockTimeout &&
                        <Row
                            rowId={'profileLock'}
                            label={t('SETTINGS_PROFILE_LOCK_TIMEOUT', { defaultValue: 'Ask for PIN again after' })}
                            description={t('SETTINGS_SCOPE_SHARED_ON_DEVICE', { defaultValue: 'Shared by all profiles on this device' })}
                            control={'wide'}
                        >
                            <MultiselectMenu className={'multiselect'} portal={true} {...lockTimeoutSelect} />
                        </Row>
                }
            </Group>
            {
                (addMode || member) &&
                    <Group rowId={'addons'} title={t('ADDONS')}>
                        {
                            addMode &&
                                <Row
                                    label={t('USER_PROFILES_CLONE_ADDONS', { defaultValue: 'Clone addons' })}
                                    description={t('USER_PROFILES_CLONE_ADDONS_DESCRIPTION', { defaultValue: 'Copy the addons from the Master account for easier setup, then customize them' })}
                                >
                                    <Toggle aria-label={t('USER_PROFILES_CLONE_ADDONS', { defaultValue: 'Clone addons' })} checked={cloneAddons} onClick={() => setCloneAddons(!cloneAddons)} />
                                </Row>
                        }
                        <Row label={t('USER_PROFILES_ALLOW_MANAGE_ADDONS', { defaultValue: 'Allow profile to manage addons' })}>
                            <Toggle aria-label={t('USER_PROFILES_ALLOW_MANAGE_ADDONS', { defaultValue: 'Allow profile to manage addons' })} checked={canManageAddons} onClick={() => setCanManageAddons(!canManageAddons)} />
                        </Row>
                        {
                            member && addons?.map(({ transportUrl, manifest }) => (
                                <Row key={transportUrl} className={styles['addon']} variant={'thin'} label={manifest.name}>
                                    <Button className={styles['uninstall']} title={`${t('ADDON_UNINSTALL')} ${manifest.name}`} data-url={transportUrl} onClick={onUninstall}>
                                        {t('ADDON_UNINSTALL')}
                                    </Button>
                                </Row>
                            ))
                        }
                    </Group>
            }
            {
                addMode &&
                    <div className={styles['submit']}>
                        <RowButton
                            variant={'primary'}
                            icon={'add'}
                            label={t('USER_PROFILES_ADD_PROFILE', { defaultValue: 'Add profile' })}
                            disabled={name.trim().length === 0 || pinPartial}
                            onClick={onSubmit}
                        />
                    </div>
            }
            {
                member &&
                    <div className={styles['delete']} data-row={'delete'}>
                        {
                            confirmingDelete ?
                                <React.Fragment>
                                    <p className={styles['message']} aria-live={'polite'}>
                                        {t('USER_PROFILES_DELETE_CONFIRMATION', { defaultValue: 'Are you sure you want to delete this profile?' })}
                                        {' '}
                                        {t('SETTINGS_PROFILE_DELETE_CONSEQUENCE', { name: profile.name, defaultValue: '{{name}}\'s addons and preferences are removed, and its library and history can no longer be reached.' })}
                                    </p>
                                    <div className={styles['buttons']}>
                                        <RowButton label={t('BUTTON_CANCEL', { defaultValue: 'Cancel' })} onClick={() => setConfirmingDelete(false)} />
                                        <RowButton variant={'danger'} icon={'bin'} label={t('USER_PROFILES_DELETE_PROFILE_BUTTON', { defaultValue: 'Delete profile' })} onClick={() => onDelete(profile._id)} />
                                    </div>
                                </React.Fragment>
                                :
                                <RowButton variant={'danger'} icon={'bin'} label={t('USER_PROFILES_DELETE_PROFILE_BUTTON', { defaultValue: 'Delete profile' })} onClick={() => setConfirmingDelete(true)} />
                        }
                    </div>
            }
        </React.Fragment>
    );
};

export default ProfileForm;
