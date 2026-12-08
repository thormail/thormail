import type { Permission } from '@thormail/shared/permissions';
import type { TextKey } from '../i18n/en.ts';
import { useSession } from '../services.ts';
import type { RoleName, User } from './session-store.ts';

export interface Access {
    can: (permission: Permission) => boolean;
    isOwner: boolean;
}

export const accessOf = (user: Pick<User, 'permissions' | 'isOwner'> | undefined): Access => ({
    can: permission => user?.permissions.includes(permission) ?? false,
    isOwner: user?.isOwner ?? false
});

/** What the user can do in the current workspace. It only hides what the server refuses anyway. */
export const useAccess = (): Access => accessOf(useSession()?.user);

/** The name of a role in the language of the user. */
export const nameOfRole = (t: (key: TextKey) => string, { preset, name }: RoleName): string => name ?? (preset ? t(`roles.${preset}`) : '');
