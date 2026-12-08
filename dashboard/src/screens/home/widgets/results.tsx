import { describeStatus } from '../../../messages/status.ts';
import { usePreferences } from '../../../preferences.tsx';
import { Meter } from '../../../ui/meter.tsx';

interface ResultCounts {
    completed: number;
    pending: number;
    processing: number;
    failed: number;
    bounced: number;
    suppressed: number;
    discarded: number;
    total: number;
}

const GROUPS = [
    ['completed', 'success'], ['pending', 'pending'], ['processing', 'processing'], ['failed', 'failed'],
    ['bounced', 'bounced'], ['suppressed', 'suppressed'], ['discarded', 'discarded']
] as const;

export function Results({ data }: { data: ResultCounts }) {
    const { t, number } = usePreferences();
    if (data.total === 0) return <p>{t('results.empty')}</p>;
    return (
        <>
            <p>{t('results.text', { sent: number(data.completed), total: number(data.total) })}</p>
            <ul>
                {GROUPS.map(([field, status]) => {
                    const { text, color } = describeStatus(status);
                    return text && <Meter key={field} label={t(text)} value={number(data[field])} part={data[field] / data.total} color={color} />;
                })}
            </ul>
        </>
    );
}
