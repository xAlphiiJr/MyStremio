import React, { useCallback, useEffect, useState } from 'react';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import Icon from '@stremio/stremio-icons/react';
import { useToast } from 'stremio/common';
import { msT } from 'stremio/common/mystremioI18n';
import { Button } from 'stremio/components';
import { createProfile, deleteProfile, getAvatarUrl, getProfilesAddons, removeProfileAddon, updateProfile, useProfiles } from 'stremio/common/Profiles';
import type { AddonDescriptor, ProfileFields } from 'stremio/common/Profiles';
import ProfileForm from './ProfileForm';
import styles from './ManageProfiles.less';

const ADD = 'add';

const ManageProfiles = () => {
    const { t } = useTranslation();
    const toast = useToast();
    const { profiles, maxProfiles, masterKey, refresh } = useProfiles();
    const masterId = profiles.find(({ isMaster }) => isMaster)?._id ?? '';
    const [selection, setSelectedId] = useState<string | null>(null);
    const selectedId = selection ?? masterId;
    const [addons, setAddons] = useState<Record<string, { addons?: AddonDescriptor[] }>>({});

    const selected = profiles.find(({ _id }) => _id === selectedId);
    const canAdd = profiles.length < maxProfiles;

    const loadAddons = useCallback(async () => {
        if (masterKey === null) return;
        try {
            setAddons(await getProfilesAddons(masterKey));
        } catch (error) {
            console.error('Profiles', error);
        }
    }, [masterKey]);

    useEffect(() => {
        loadAddons();
    }, [loadAddons]);

    // Every change goes to the account first; the list is then read back from it.
    const run = useCallback(async (action: (authKey: string) => Promise<unknown>) => {
        if (masterKey === null) return false;
        try {
            await action(masterKey);
            await refresh();
            return true;
        } catch (error) {
            toast.show({
                type: 'error',
                title: msT('Could not save profile: {error}', { error: error instanceof Error ? error.message : error }),
                timeout: 4000,
            });
            return false;
        }
    }, [masterKey, refresh, toast]);

    const onCreate = useCallback(async (fields: ProfileFields & { cloneAddons: boolean }) => {
        if (await run((authKey) => createProfile(authKey, fields))) {
            setSelectedId(masterId);
            loadAddons();
        }
    }, [run, masterId, loadAddons]);

    const onUpdate = useCallback((profileId: string, fields: ProfileFields) => {
        return run((authKey) => updateProfile(authKey, profileId, fields));
    }, [run]);

    const onDelete = useCallback(async (profileId: string) => {
        if (await run((authKey) => deleteProfile(authKey, profileId))) {
            setSelectedId(masterId);
        }
    }, [run, masterId]);

    const onRemoveAddon = useCallback(async (profileId: string, transportUrl: string) => {
        if (await run((authKey) => removeProfileAddon(authKey, profileId, transportUrl))) {
            loadAddons();
        }
    }, [run, loadAddons]);

    const onSelect = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
        setSelectedId(event.currentTarget.dataset.profile ?? masterId);
    }, [masterId]);

    if (masterKey === null) {
        return null;
    }

    return (
        <React.Fragment>
            <nav className={styles['strip']} aria-label={t('USER_PROFILES_MANAGE_PROFILES', { defaultValue: 'Manage Profiles' })}>
                {
                    profiles.map((profile) => (
                        <Button
                            key={profile._id}
                            className={classNames(styles['card'], { [styles['selected']]: profile._id === selectedId })}
                            title={profile.name}
                            aria-current={profile._id === selectedId ? 'true' : undefined}
                            data-profile={profile._id}
                            onClick={onSelect}
                        >
                            <img className={styles['avatar']} src={getAvatarUrl(profile)} alt={''} />
                            <div className={styles['name']}>{profile.name}</div>
                            <div className={styles['role']}>{profile.isMaster ? t('USER_PROFILES_ADMIN', { defaultValue: 'Admin' }) : null}</div>
                        </Button>
                    ))
                }
                {
                    canAdd &&
                        <Button
                            className={classNames(styles['card'], { [styles['selected']]: selectedId === ADD })}
                            title={t('USER_PROFILES_ADD_PROFILE', { defaultValue: 'Add profile' })}
                            aria-current={selectedId === ADD ? 'true' : undefined}
                            data-profile={ADD}
                            onClick={onSelect}
                        >
                            <div className={styles['add']}>
                                <Icon className={styles['icon']} name={'add'} />
                            </div>
                            <div className={styles['name']}>{t('USER_PROFILES_ADD_PROFILE', { defaultValue: 'Add profile' })}</div>
                            <div className={styles['role']} />
                        </Button>
                }
            </nav>
            {
                !canAdd &&
                    <p className={styles['limit']}>
                        {t('SETTINGS_PROFILES_LIMIT', { count: maxProfiles, defaultValue: 'You have reached your limit of {{count}} profiles. Delete one to add another.' })}
                    </p>
            }
            {
                (selected || selectedId === ADD) &&
                    <ProfileForm
                        key={selectedId}
                        profile={selected}
                        addons={selected ? addons[selected._id]?.addons ?? null : null}
                        showLockTimeout={profiles.length > 1 || selected?.hasPin === true}
                        onCreate={onCreate}
                        onUpdate={onUpdate}
                        onDelete={onDelete}
                        onRemoveAddon={onRemoveAddon}
                    />
            }
        </React.Fragment>
    );
};

export default ManageProfiles;
