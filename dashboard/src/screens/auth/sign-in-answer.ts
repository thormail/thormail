import type { Session } from '../../session/session-store.ts';

/** What the server answers to a password: a session, or a ticket for the second step. */
export type SignInAnswer = Session | { twoStep: true; ticket: string };

export const isSecondStep = (answer: SignInAnswer): answer is { twoStep: true; ticket: string } => 'ticket' in answer;
