import { en, type TextKey } from '../i18n/en.ts';

const COLORS: Record<string, string> = {
    success: 'var(--good)', pending: 'var(--info)', scheduled: 'var(--info)', retrying: 'var(--warning)', processing: 'var(--accent)', bounced: 'var(--warning)',
    failed: 'var(--bad)', discarded: 'var(--neutral)', suppressed: 'var(--neutral)'
};

/** The events of the history that are a problem, or that make the message wait. */
const EVENT_COLORS: Record<string, string> = {
    success: 'var(--good)', delivered: 'var(--good)', opened: 'var(--good)', clicked: 'var(--good)',
    failed_final: 'var(--bad)', failed: 'var(--bad)', failed_single: 'var(--bad)', internal_error: 'var(--bad)',
    webhook_accepted: 'var(--good)', webhook_opened: 'var(--good)', webhook_clicked: 'var(--good)',
    webhook_soft_reject: 'var(--warning)', webhook_hard_reject: 'var(--warning)', webhook_complained: 'var(--warning)', bounced: 'var(--warning)', rejected: 'var(--warning)', complained: 'var(--warning)',
    failover: 'var(--warning)', rescheduled: 'var(--warning)', quota_exceeded: 'var(--warning)',
    no_active_adapters: 'var(--warning)', provider_not_found: 'var(--warning)', provider_paused: 'var(--warning)', status_webhook_failed: 'var(--warning)'
};

const find = (key: string): TextKey | undefined => Object.hasOwn(en, key) ? key as TextKey : undefined;

/** A text is undefined when a newer backend sends a name that this dashboard does not know. */
export const describeStatus = (name: string) => ({ text: find(`status.${name}`), help: find(`status.${name}_help`), color: COLORS[name] ?? 'var(--neutral)' });
/** The technical data of a step. One that this dashboard does not know keeps its name. */
export const describeDetail = (name: string) => find(`detail.${name}`);
export const describeEvent = (name: string) => ({ text: find(`event.${name}`), color: EVENT_COLORS[name] ?? 'var(--info)' });
