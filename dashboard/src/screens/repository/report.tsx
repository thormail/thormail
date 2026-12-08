import { CircleCheck, CircleX, Info, ShieldAlert, ShieldCheck, TriangleAlert } from 'lucide-react';
import { type Check, rateScore, type Report } from '../../adapters/package.ts';
import { en, type TextKey } from '../../i18n/en.ts';
import { usePreferences } from '../../preferences.tsx';
import { Disclosure } from '../../ui/disclosure.tsx';
import { StatusPanel } from '../../ui/status-panel.tsx';
import styles from './repository.module.css';

const LEVEL_COLORS = { good: 'var(--good)', warning: 'var(--warning)', bad: 'var(--bad)' };
const CHECKS = {
    fail: { Icon: CircleX, color: 'var(--bad)' }, warn: { Icon: TriangleAlert, color: 'var(--warning)' },
    info: { Icon: Info, color: 'var(--info)' }, pass: { Icon: CircleCheck, color: 'var(--good)' }
};
const ORDER = Object.keys(CHECKS);

/** What the server found in the code, with the problems first. */
export function ReportView({ report: { finalScore: score, auditLog } }: { report: Report }) {
    const { t } = usePreferences();
    const level = rateScore(score);
    const titleOf = ({ name }: Check) => {
        const key = `check.${name.toLowerCase().replaceAll(' ', '_')}`;
        return Object.hasOwn(en, key) ? t(key as TextKey) : name;
    };
    const checks = auditLog.toSorted((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status));
    return (
        <>
            <StatusPanel Icon={level === 'good' ? ShieldCheck : ShieldAlert} color={LEVEL_COLORS[level]} title={t(`score.${level}`)} text={t(`score.${level}_text`)}
                value={<><b>{score}</b>{t('score.of')}</>} />
            <ul className={styles.checks}>
                {checks.map(check => {
                    const { Icon, color } = CHECKS[check.status];
                    return (
                        <li key={check.name}>
                            <Disclosure title={<><Icon size={18} color={color} aria-label={t(`check_status.${check.status}`)} />{titleOf(check)}</>}><p>{check.details}</p></Disclosure>
                        </li>
                    );
                })}
            </ul>
            <p className={styles.soft}>{t('package.review_limits')}</p>
        </>
    );
}
