import type { Permission } from '@thormail/shared/permissions';
import { SECTION_LIST, summarize } from '../../members/permissions.ts';
import { usePreferences } from '../../preferences.tsx';
import styles from './access-map.module.css';

type Level = 'change' | 'see' | 'none';

/** What a role does on each screen, in the order of the menu. */
function useAccessLevels(permissions: readonly Permission[]) {
    const reach = summarize(permissions);
    return SECTION_LIST.map(item => {
        const actions = reach.find(({ section }) => section === item.section)?.actions ?? [];
        const level: Level = actions.some(action => action !== 'view') ? 'change' : actions.length ? 'see' : 'none';
        return { ...item, level };
    });
}

/** What the colours of the compact map mean. */
export function AccessLegend() {
    const { t } = usePreferences();
    return (
        <ul className={styles.legend}>
            {(['change', 'see', 'none'] as const).map(level => <li key={level} data-level={level}><i aria-hidden />{t(`access.${level}`)}</li>)}
        </ul>
    );
}

/**
 * The screens that a role reaches, so nobody has to read a list of permissions.
 * Compact, it is a row of icons for a card. Wide, each screen has its name and what the role does there.
 */
export function AccessMap({ permissions, isCompact = false }: { permissions: readonly Permission[]; isCompact?: boolean }) {
    const { t } = usePreferences();
    const levels = useAccessLevels(permissions);
    if (isCompact) {
        return (
            <ul className={styles.compact} aria-label={t('access.title')}>
                {levels.map(({ section, Icon, text, level }) => (
                    <li key={section} data-level={level} title={`${t(text)}: ${t(`access.${level}`)}`}>
                        <Icon size={15} aria-hidden /><span className="only-readers">{t(text)}: {t(`access.${level}`)}</span>
                    </li>
                ))}
            </ul>
        );
    }
    return (
        <ul className={styles.map}>
            {levels.map(({ section, Icon, text, level }) => (
                <li key={section} data-level={level}>
                    <Icon size={18} aria-hidden />
                    <span><strong>{t(text)}</strong><small>{t(`access.${level}`)}</small></span>
                </li>
            ))}
        </ul>
    );
}
