import { findByText } from '../format.ts';

/** A person of the workspace. The account is the same in all of them, and the role is not. */
export interface Member {
    id: string;
    email: string;
    first_name: string | null;
    tagline: string | null;
    bio: string | null;
    status: 'active' | 'suspended';
    created_at: string;
    roleId: string;
    joined_at: string;
}

/** Not everybody writes their name. */
export const nameOfPerson = (firstName: string | null | undefined, email: string): string => firstName?.trim() || email.split('@')[0] || email;

export const findMembers = (members: Member[], search: string): Member[] => findByText(members, search, ({ first_name: name, email }) => `${name ?? ''} ${email}`);
