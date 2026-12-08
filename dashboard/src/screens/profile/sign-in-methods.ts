/** How the user can sign in, as the server tells it. Without `passkeys`, this installation has none. */
export interface SignInMethods {
    twoStep: { isOn: boolean; recoveryCodesLeft: number };
    passkeys?: { id: string; name: string; createdAt: string; lastUsedAt: string | null }[];
}
