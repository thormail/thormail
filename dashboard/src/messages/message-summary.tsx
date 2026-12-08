import { CircleHelp } from 'lucide-react';
import { useAdapterName } from '../adapters/use-adapters.ts';
import { formatElapsed, LATER_DATE } from '../format.ts';
import { usePreferences } from '../preferences.tsx';
import { StatusPanel } from '../ui/status-panel.tsx';
import { useNow } from '../ui/use-now.ts';
import { findReason } from './failure-reason.ts';
import type { MessageEvent } from './message.ts';
import type { Run } from './run.ts';
import { STATUS_ICONS } from './status-icons.ts';
import { describeStatus } from './status.ts';

/** How long it took, or is taking. */
function Duration({ run: { startedAt, finishedAt } }: { run: Run }) {
    const { t, time } = usePreferences();
    const now = useNow(finishedAt === undefined);
    if (finishedAt === undefined && startedAt > now) {
        return <>{t('message.scheduled')}<b data-text>{time(new Date(startedAt).toISOString(), LATER_DATE)}</b></>;
    }
    const elapsed = finishedAt === undefined ? Math.floor((now - startedAt) / 1000) * 1000 : finishedAt - startedAt;
    return <>{t(finishedAt === undefined ? 'message.taking' : 'message.took')}<b>{formatElapsed(elapsed)}</b></>;
}

interface MessageSummaryProps {
    status: string;
    /** The status as the user sees it. */
    state: string;
    adapter: string | null;
    run: Run | undefined;
    events: MessageEvent[];
}

/** The answer at a glance: what happened with the message, and how long it took. */
export function MessageSummary({ status, state, adapter, run, events }: MessageSummaryProps) {
    const { t } = usePreferences();
    const adapterName = useAdapterName();
    const { text, help, color } = describeStatus(state);
    const error = status === 'failed' ? events.findLast(event => event.error)?.error : undefined;
    const reason = error ? findReason(error) : undefined;
    const explanation = reason ? `${t(`problems.${reason}`)}. ${t(`problems.${reason}_help`)}` : help && t(help);
    return (
        <StatusPanel Icon={STATUS_ICONS[state] ?? CircleHelp} color={color} title={text ? t(text) : status} isActive={state === 'processing'}
            text={state === 'success' && adapter ? t('message.with', { name: adapterName(adapter) }) : explanation} value={run && <Duration run={run} />} />
    );
}
