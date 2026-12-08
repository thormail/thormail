import { CircleCheck } from 'lucide-react';
import { groupProblems, type Problem } from '../../../messages/failure-reason.ts';
import { usePreferences } from '../../../preferences.tsx';
import { Explanation, Popover } from '../../../ui/popover.tsx';
import styles from './problems.module.css';

export function Problems({ data: { stats: { failures, problems } } }: { data: { stats: { failures: number; problems: Problem[] } } }) {
    const { t, number, percent, time } = usePreferences();
    if (failures === 0) return <p className={styles.good}><CircleCheck size={20} aria-hidden />{t('problems.empty')}</p>;
    return (
        <ol className={styles.list}>
            {groupProblems(problems).map(({ reason, count, lastAt, messages }) => (
                <li key={reason}>
                    <Popover content={
                        <Explanation title={t(`problems.${reason}`)} facts={[[t('problems.part'), percent(count / failures * 100)], [t('problems.last'), time(lastAt, { timeStyle: 'short' })]]}>
                            {t('problems.answer')}
                            {messages.slice(0, 3).map(message => <code key={message}>{message}</code>)}
                        </Explanation>
                    }>
                        {anchor => (
                            <button type="button" {...anchor}>
                                <b>{number(count)}</b>
                                <span><strong>{t(`problems.${reason}`)}</strong>{t(`problems.${reason}_help`)}</span>
                            </button>
                        )}
                    </Popover>
                </li>
            ))}
        </ol>
    );
}
