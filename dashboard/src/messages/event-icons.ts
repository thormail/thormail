import { Ban, Check, CircleAlert, Clock, Cpu, Inbox, type LucideIcon, MailOpen, MousePointerClick, Play, Send, Shuffle, ThumbsDown, Trash2, Undo2, Webhook, X } from 'lucide-react';

/** One that this dashboard does not know uses the icon of a notice. */
const EVENT_ICONS: Record<string, LucideIcon> = {
    queued: Inbox, scheduled: Clock, received: Cpu, processing_start: Play, attempt: Send, attempt_single: Send, success: Check, delivered: Check,
    opened: MailOpen, clicked: MousePointerClick, failover: Shuffle, rescheduled: Clock, failed_final: X, failed: X, failed_single: X, internal_error: X,
    bounced: Undo2, rejected: Undo2, complained: ThumbsDown, suppressed: Ban, discarded: Trash2,
    webhook_accepted: Check, webhook_soft_reject: Undo2, webhook_hard_reject: Undo2, webhook_complained: ThumbsDown,
    webhook_opened: MailOpen, webhook_clicked: MousePointerClick, webhook_event: Webhook, status_webhook_failed: Webhook
};

export const iconOfEvent = (status: string): LucideIcon => EVENT_ICONS[status] ?? CircleAlert;
