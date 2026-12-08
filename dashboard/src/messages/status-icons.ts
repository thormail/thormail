import { Ban, Check, Clock, type LucideIcon, Send, Trash2, Undo2, X } from 'lucide-react';

/** One that this dashboard does not know has no icon. */
export const STATUS_ICONS: Partial<Record<string, LucideIcon>> = {
    success: Check, pending: Clock, scheduled: Clock, retrying: Clock, processing: Send, failed: X, bounced: Undo2, suppressed: Ban, discarded: Trash2
};
