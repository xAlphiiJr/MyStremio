// MyStremio: user profiles. The public core has no profiles model, so the account API is called
// directly here; only the switch itself goes through the core (Ctx.Authenticate / AuthenticateProfile).

const API_URL = 'https://api.strem.io/api/';
const STORAGE_KEY = 'mystremio_profiles';
const SETTINGS_KEY = 'mystremio_profile_settings';
const LOCK_KEY = 'mystremio_profile_lock';
const AVATAR_COUNT = 12;

type RemoteProfile = {
    name: string,
    hasPin?: boolean,
    canManageAddons?: boolean,
    avatar?: number,
    gravatar?: string,
};

type UserProfile = {
    _id: string,
    name: string,
    hasPin: boolean,
    canManageAddons: boolean,
    avatar?: number,
    gravatar?: string,
    isMaster: boolean,
    selected: boolean,
};

// What is remembered on this device: the admin session (needed to switch back) and the last known list,
// so the picker can show at startup before the network answers.
type StoredProfiles = {
    masterId: string,
    masterKey: string,
    max: number,
    profiles: Record<string, RemoteProfile>,
};

type ProfileFields = {
    name?: string,
    pin?: string,
    avatar?: number,
    gravatarHash?: string,
    canManageAddons?: boolean,
};

type LockState = {
    // null: never ask again, 0: ask on every start, otherwise milliseconds of inactivity
    timeout: number | null,
    lastActivity: string | null,
};

const request = async <T>(path: string, body: Record<string, unknown>): Promise<T> => {
    const response = await fetch(`${API_URL}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
    });
    const { result, error } = await response.json();
    if (error) {
        throw new Error(error.message ?? 'Request failed');
    }
    return result;
};

const readJson = <T>(key: string): T | null => {
    try {
        return JSON.parse(localStorage.getItem(key) ?? 'null');
    } catch (_e) {
        return null;
    }
};

const writeJson = (key: string, value: unknown) => {
    if (value === null) {
        localStorage.removeItem(key);
    } else {
        localStorage.setItem(key, JSON.stringify(value));
    }
};

const readStored = () => readJson<StoredProfiles>(STORAGE_KEY);
const writeStored = (stored: StoredProfiles | null) => writeJson(STORAGE_KEY, stored);

const readLock = (): LockState => ({ timeout: 0, lastActivity: null, ...readJson<LockState>(LOCK_KEY) });
const writeLock = (lock: LockState) => writeJson(LOCK_KEY, lock);

// The core resets settings to defaults whenever the signed-in user changes, so each profile's
// settings are kept here and put back after a switch.
const readSettings = (profileId: string) => readJson<Record<string, object>>(SETTINGS_KEY)?.[profileId] ?? null;
const writeSettings = (profileId: string, settings: object) => {
    writeJson(SETTINGS_KEY, { ...readJson<Record<string, object>>(SETTINGS_KEY), [profileId]: settings });
};

const toProfiles = (stored: StoredProfiles, currentId: string): UserProfile[] => {
    // Accounts that never used profiles have no entry for the admin yet.
    const entries: Record<string, RemoteProfile> = { [stored.masterId]: { name: 'Master Profile' }, ...stored.profiles };
    return Object.entries(entries)
        .map(([_id, profile]) => ({
            _id,
            name: profile.name,
            hasPin: profile.hasPin === true,
            canManageAddons: profile.canManageAddons !== false,
            avatar: profile.avatar,
            gravatar: profile.gravatar,
            isMaster: _id === stored.masterId,
            selected: _id === currentId,
        }))
        .sort((a, b) => Number(b.isMaster) - Number(a.isMaster));
};

type RemoteUser = {
    _id: string,
    parent_id?: string | null,
    features?: { profiles?: number },
    premiumPrefs?: { userProfiles?: Record<string, RemoteProfile> },
};

// Returns null when signed in as a member profile without the admin session on this device.
const fetchStored = async (authKey: string): Promise<StoredProfiles | null> => {
    const user = await request<RemoteUser>('getUser', { type: 'GetUser', authKey });
    const masterId = user.parent_id || user._id;
    const previous = readStored();
    const masterKey = user.parent_id ? (previous?.masterId === masterId ? previous.masterKey : null) : authKey;
    if (masterKey === null) {
        return null;
    }

    return {
        masterId,
        masterKey,
        max: user.features?.profiles ?? 1,
        profiles: user.premiumPrefs?.userProfiles ?? {},
    };
};

const createProfile = (authKey: string, fields: ProfileFields & { cloneAddons: boolean }) =>
    request('premiumPrefs/createProfile', { type: 'CreateProfile', authKey, ...fields });

// pin: '' removes the PIN
const updateProfile = (authKey: string, profileId: string, fields: ProfileFields) =>
    request('premiumPrefs/updateProfile', { type: 'UpdateProfile', authKey, profileId, ...fields });

const deleteProfile = (authKey: string, profileId: string) =>
    request('premiumPrefs/deleteProfile', { type: 'DeleteProfile', authKey, profileId });

type AddonDescriptor = {
    transportUrl: string,
    manifest: { id: string, name: string, logo?: string | null },
};

const getProfilesAddons = async (authKey: string) => {
    const { profiles } = await request<{ profiles: Record<string, { addons?: AddonDescriptor[] }> }>(
        'premiumPrefs/getProfilesAddons', { type: 'GetProfilesAddons', authKey }
    );
    return profiles;
};

const addProfileAddon = (authKey: string, profileId: string, addon: object) =>
    request('premiumPrefs/setProfileAddons', { type: 'SetProfileAddons', authKey, profileId, addAddon: addon });

const removeProfileAddon = (authKey: string, profileId: string, transportUrl: string) =>
    request('premiumPrefs/setProfileAddons', { type: 'SetProfileAddons', authKey, profileId, removeAddon: transportUrl });

const logout = (authKey: string) => request('logout', { type: 'Logout', authKey });

const getAvatarUrl = (profile?: Pick<UserProfile, 'avatar' | 'gravatar'> | null): string => {
    if (profile?.gravatar) {
        return profile.gravatar;
    }
    if (typeof profile?.avatar === 'number' && profile.avatar >= 0 && profile.avatar < AVATAR_COUNT) {
        return `https://www.stremio.com/images/avatars/avatar-${profile.avatar}.png`;
    }
    return require('/assets/images/default_avatar.png');
};

export type { UserProfile, StoredProfiles, ProfileFields, LockState, AddonDescriptor };

export {
    AVATAR_COUNT,
    readStored,
    writeStored,
    readLock,
    writeLock,
    readSettings,
    writeSettings,
    toProfiles,
    fetchStored,
    createProfile,
    updateProfile,
    deleteProfile,
    getProfilesAddons,
    addProfileAddon,
    removeProfileAddon,
    logout,
    getAvatarUrl,
};
