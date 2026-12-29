import { useTranslation } from 'react-i18next';
import { useProfiles } from './ProfilesProvider';

// Settings saved on the device are kept per profile once the account has several,
// so the page subtitle names the profile ("Saved for Kids on this device").
const useProfileScope = (scope?: string | null) => {
    const { t } = useTranslation();
    const { profiles, currentProfile } = useProfiles();
    if (!scope || profiles.length < 2 || currentProfile === null) {
        return scope;
    }

    const name = currentProfile.name;
    if (scope === t('SETTINGS_SCOPE_SAVED_ON_DEVICE')) {
        return t('SETTINGS_SCOPE_SAVED_FOR_ON_DEVICE', { name, defaultValue: 'Saved for {{name}} on this device' });
    }
    if (scope === t('SETTINGS_SCOPE_SAVED_IN_BROWSER')) {
        return t('SETTINGS_SCOPE_SAVED_FOR_IN_BROWSER', { name, defaultValue: 'Saved for {{name}} in this browser' });
    }
    return scope;
};

export default useProfileScope;
