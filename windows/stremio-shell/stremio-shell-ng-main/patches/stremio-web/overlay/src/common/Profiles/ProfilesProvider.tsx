import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useCore } from 'stremio/core';
// Leaf modules, not the 'stremio/common' barrel: the barrel pulls in components that import
// this file, and the import cycle leaves the barrel empty here (black screen on start).
import useProfile from 'stremio/common/useProfile';
import useToast from 'stremio/common/Toast/useToast';
import { msT } from 'stremio/common/mystremioI18n';
import { type StoredProfiles, type UserProfile, fetchStored, logout, readSettings, readStored, toProfiles, writeSettings, writeStored } from './api';
import useProfileLock from './useProfileLock';
import ProfilePicker from './ProfilePicker';

type ProfilesContextValue = {
    profiles: UserProfile[],
    currentProfile: UserProfile | null,
    // The account can have more than one profile.
    available: boolean,
    maxProfiles: number,
    // Admin session key; only the admin profile may manage profiles.
    masterKey: string | null,
    lockTimeout: number | null,
    setLockTimeout: (value: number | null) => void,
    refresh: () => Promise<void>,
    openPicker: () => void,
};

const ProfilesContext = createContext<ProfilesContextValue>({
    profiles: [],
    currentProfile: null,
    available: false,
    maxProfiles: 1,
    masterKey: null,
    lockTimeout: 0,
    setLockTimeout: () => undefined,
    refresh: () => Promise.resolve(),
    openPicker: () => undefined,
});

const useProfiles = () => useContext(ProfilesContext);

type Props = {
    children: React.ReactNode,
};

// Owns the profile list and the "Who's watching?" gate in front of the routes.
const ProfilesProvider = ({ children }: Props) => {
    const core = useCore();
    const profile = useProfile();
    const toast = useToast();
    const authKey: string | null = profile.auth?.key ?? null;
    const userId: string | null = profile.auth?.user?._id ?? null;

    const [stored, setStored] = useState<StoredProfiles | null>(readStored);
    const [pickerOpen, setPickerOpen] = useState(false);
    const [failures, setFailures] = useState(0);
    const authKeyRef = useRef(authKey);
    const settingsRef = useRef(profile.settings);
    settingsRef.current = profile.settings;
    // Set while the core is switching: target profile and the settings to fall back to.
    const switchRef = useRef<{ profileId: string, settings: object } | null>(null);

    const refresh = useCallback(async () => {
        if (authKey === null) return;
        try {
            const next = await fetchStored(authKey);
            if (authKeyRef.current !== authKey) return;
            writeStored(next);
            setStored(next);
        } catch (error) {
            // Offline: the cached list stays usable.
            console.error('Profiles', error);
        }
    }, [authKey]);

    useEffect(() => {
        const previous = authKeyRef.current;
        authKeyRef.current = authKey;
        if (authKey !== null) {
            refresh();
            return;
        }

        // Logging out signs every profile out on this device, including the admin session kept for switching.
        const { masterKey } = readStored() ?? {};
        if (masterKey && masterKey !== previous) {
            logout(masterKey).catch((error) => console.error('Profiles', error));
        }
        writeStored(null);
        setStored(null);
        setPickerOpen(false);
    }, [authKey, refresh]);

    const profiles = useMemo(() => {
        const known = stored !== null && userId !== null && (userId === stored.masterId || userId in stored.profiles);
        return known ? toProfiles(stored, userId) : [];
    }, [stored, userId]);
    const currentProfile = useMemo(() => profiles.find(({ selected }) => selected) ?? null, [profiles]);
    const maxProfiles = stored?.max ?? 1;
    const available = profiles.length > 0 && (maxProfiles > 1 || profiles.length > 1);

    const lockEnabled = available && (profiles.length > 1 || currentProfile?.hasPin === true);
    const { locked, unlock, lockTimeout, setLockTimeout } = useProfileLock(lockEnabled, authKey);
    const gateActive = lockEnabled && locked;

    const closePicker = useCallback(() => setPickerOpen(false), []);
    const openPicker = useCallback(() => setPickerOpen(true), []);

    const onSelect = useCallback((target: UserProfile, pin?: string) => {
        if (target.selected && !target.hasPin) {
            unlock();
            closePicker();
            return;
        }
        if (stored === null || userId === null || switchRef.current !== null) return;

        writeSettings(userId, settingsRef.current);
        switchRef.current = { profileId: target._id, settings: settingsRef.current };
        core.transport.dispatch({
            action: 'Ctx',
            args: {
                action: 'Authenticate',
                args: {
                    type: 'AuthenticateProfile',
                    authKey: stored.masterKey,
                    profileId: target._id,
                    ...(pin ? { pin } : {}),
                },
            },
        });
    }, [core.transport, stored, userId, unlock, closePicker]);

    useEffect(() => {
        const onCoreEvent = (name: string) => {
            if (name !== 'UserAuthenticated' || switchRef.current === null) return;

            const { profileId, settings } = switchRef.current;
            switchRef.current = null;
            core.transport.dispatch({
                action: 'Ctx',
                args: {
                    action: 'UpdateSettings',
                    args: readSettings(profileId) ?? settings,
                },
            });
            unlock();
            closePicker();
            window.location.replace('#/');
        };
        const onCoreError = (source: { event: string }, error: { message: string }) => {
            if (source.event !== 'UserAuthenticated' || switchRef.current === null) return;

            switchRef.current = null;
            setFailures((count) => count + 1);
            toast.show({
                type: 'error',
                title: msT('Could not switch profile: {error}', { error: error.message }),
                timeout: 4000,
            });
        };
        core.on('event', onCoreEvent);
        core.on('error', onCoreError);
        return () => {
            core.off('event', onCoreEvent);
            core.off('error', onCoreError);
        };
    }, [core, toast, unlock, closePicker]);

    const onLogout = useCallback(() => {
        core.transport.dispatch({
            action: 'Ctx',
            args: {
                action: 'Logout',
            },
        });
        // The routes are unmounted while locked, so their own logout redirect does not run.
        window.location.replace('#/intro');
    }, [core.transport]);

    const value = useMemo(() => ({
        profiles,
        currentProfile,
        available,
        maxProfiles,
        masterKey: stored !== null && userId === stored.masterId ? stored.masterKey : null,
        lockTimeout,
        setLockTimeout,
        refresh,
        openPicker,
    }), [profiles, currentProfile, available, maxProfiles, stored, userId, lockTimeout, setLockTimeout, refresh, openPicker]);

    return (
        <ProfilesContext.Provider value={value}>
            {gateActive ? null : children}
            {
                (gateActive || (pickerOpen && available)) &&
                    <ProfilePicker
                        profiles={profiles}
                        failures={failures}
                        onSelect={onSelect}
                        onLogout={onLogout}
                        onClose={gateActive ? undefined : closePicker}
                    />
            }
        </ProfilesContext.Provider>
    );
};

export { useProfiles };

export default ProfilesProvider;
