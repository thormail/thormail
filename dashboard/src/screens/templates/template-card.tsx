import { Briefcase, Copy, Globe, Trash2 } from 'lucide-react';
import { useMemo } from 'react';
import { Link } from 'react-router';
import { isHtml, toSafePage } from '../../messages/safe-html.ts';
import { usePreferences } from '../../preferences.tsx';
import { createExample, fillTemplate, type Template } from '../../templates/template.ts';
import { Badge } from '../../ui/badge.tsx';
import { Button } from '../../ui/button.tsx';
import styles from './templates.module.css';

interface TemplateCardProps {
    template: Template;
    onCopy?: (() => void) | undefined;
    /** Without it, the user cannot delete it. */
    onDelete: (() => void) | undefined;
}

/** A small picture of the message, because a person remembers it better than its name. */
export function TemplateCard({ template, onCopy, onDelete }: TemplateCardProps) {
    const { t } = usePreferences();
    const { id, name, is_active: isActive, scope } = template;
    const ScopeIcon = scope === 'global' ? Globe : Briefcase;
    const { subject, content } = useMemo(() => fillTemplate(template, createExample(template) ?? '') ?? { subject: template.subject, content: template.content_html }, [template]);
    return (
        <li className={styles.card} data-active={isActive}>
            <div className={styles.picture} aria-hidden>
                {content && isHtml(content)
                    ? <iframe title={name} tabIndex={-1} loading="lazy" sandbox="" referrerPolicy="no-referrer" srcDoc={toSafePage(content, { withImages: false })} />
                    : <p>{content}</p>}
            </div>
            <div className={styles.about}>
                <div><Link to={`/templates/${id}`}>{name}</Link><p>{subject || t('home.no_subject')}</p></div>
                <footer>
                    <small>ID {id}</small><span className={styles.scope} title={t(`template_scope.${scope}_help`)}><ScopeIcon size={14} aria-hidden />{t(`template_scope.${scope}`)}</span>{!isActive && <Badge>{t('template.off')}</Badge>}
                    {onCopy && <Button variant="quiet" onClick={onCopy} aria-label={t('template.copy')} title={t('template.copy')}><Copy size={18} /></Button>}
                    {onDelete && <Button variant="quiet" onClick={onDelete} aria-label={t('template.delete')} title={t('template.delete')}><Trash2 size={18} /></Button>}
                </footer>
            </div>
        </li>
    );
}
