import { BadgeCheck, CircleCheck, ExternalLink, ScanSearch, Trash2, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { AdapterLogo } from '../../adapters/adapter-logo.tsx';
import { type Package, packageState, rateScore, type Report, toWebAddress } from '../../adapters/package.ts';
import { usePreferences } from '../../preferences.tsx';
import { useServerData, useServices } from '../../services.ts';
import { Button } from '../../ui/button.tsx';
import { Confirm } from '../../ui/confirm.tsx';
import { Dialog } from '../../ui/dialog.tsx';
import { Disclosure } from '../../ui/disclosure.tsx';
import { type Fact, Facts } from '../../ui/facts.tsx';
import { Notice } from '../../ui/notice.tsx';
import { StatusPanel } from '../../ui/status-panel.tsx';
import { ReportView } from './report.tsx';
import { useAccess } from '../../session/access.ts';
import styles from './repository.module.css';

/** The server downloads the package and all its dependencies. */
const ANALYSIS_TIMEOUT_MS = 180_000;

/** The page of a product: what it does, who makes it, and the technical data for who wants it. */
function Product({ item: { name, title, channel, author, description, isVerified, installed, published } }: { item: Package }) {
    const { t, number, time } = usePreferences();
    const { data } = useServerData<{ module: { license?: string } }>(`/api/modules/details/${encodeURIComponent(name)}`, { topics: ['packages'] });
    const links = [['npm', toWebAddress(published?.links.npm)], [t('package.code'), toWebAddress(published?.links.repository)]] as const;
    const highlights: (Fact | false)[] = [
        [t('package.version'), installed?.version ?? published?.version ?? '–'],
        published?.date !== undefined && [t('package.published'), time(published.date, { month: 'short', year: 'numeric' })],
        published !== undefined && published.downloads > 0 && [t('package.downloads'), number(published.downloads)]
    ];
    const technical: (Fact | false | undefined)[] = [
        [t('package.name'), name], [t('package.author'), author],
        data?.module.license !== undefined && [t('package.license'), data.module.license],
        installed?.healthStatus?.security_score !== undefined && [t('package.score'), `${installed.healthStatus.security_score}/100`]
    ];
    const isFact = (fact: Fact | false | undefined) => Array.isArray(fact);
    return (
        <>
            <p className={styles.lead}>{t(`channel.${channel}_text`, { name: title })}</p>
            <div className={styles.highlights}><Facts isWide facts={highlights.filter(isFact)} /></div>
            {installed?.updateAvailable && <Notice tone="good">{t('package.versions', { from: installed.version, to: installed.latestVersion ?? '' })}</Notice>}
            {installed?.status === 'corrupted' && <Notice>{t('package.broken', { error: installed.healthStatus?.error ?? '' })}</Notice>}
            {isVerified
                ? <StatusPanel Icon={BadgeCheck} color="var(--good)" title={t('package.official')} text={t('package.verified')} />
                : <StatusPanel Icon={TriangleAlert} color="var(--warning)" title={t('package.community')} text={t('package.not_verified')} />}
            <Disclosure title={t('package.technical')}>
                <p className={styles.soft}>{description}</p>
                <Facts facts={technical.filter(isFact)} />
                <p className={styles.links}>{links.map(([text, href]) => href && <a key={text} href={href} target="_blank" rel="noreferrer">{text}<ExternalLink size={14} aria-hidden /></a>)}</p>
            </Disclosure>
        </>
    );
}

/** Nothing is installed without showing first what the server found in it. */
export function PackageDialog({ item, onClose }: { item: Package; onClose: () => void }) {
    const { t, tError } = usePreferences();
    const { api, queries } = useServices();
    const { isOwner } = useAccess();
    const [step, setStep] = useState<'details' | 'report' | 'done' | 'remove'>('details');
    const [report, setReport] = useState<Report>();
    const [isBusy, setIsBusy] = useState(false);
    const [error, setError] = useState<unknown>();
    const state = packageState(item);
    const action = t(({ available: 'package.install', update: 'package.update', installed: 'package.reinstall', broken: 'package.repair' } as const)[state]);

    const run = async (work: () => Promise<void>) => {
        setIsBusy(true);
        setError(undefined);
        try {
            await work();
        } catch (reason) {
            setError(reason);
        } finally {
            setIsBusy(false);
        }
    };
    const review = () => run(async () => {
        const { analysis } = await api.post<{ analysis: Report }>('/api/modules/analyze', { packageName: item.name }, { timeoutMs: ANALYSIS_TIMEOUT_MS });
        setReport(analysis);
        setStep('report');
    });
    const install = () => run(async () => {
        await api.post('/api/modules/install-final', { packageName: item.name, tempPath: report?.tempPath }, { timeoutMs: ANALYSIS_TIMEOUT_MS });
        queries.invalidate(['packages', 'adapters']);
        setStep('done');
    });

    if (step === 'remove') {
        return (
            <Confirm Icon={Trash2} title={t('package.remove')} text={t('package.remove_text', { name: item.title })} action={t('package.remove')} onClose={onClose} onConfirm={async () => {
                await api.delete(`/api/modules/uninstall/${encodeURIComponent(item.name)}`);
                queries.invalidate(['packages', 'adapters']);
            }} />
        );
    }
    const buttons = {
        details: (
            <>
                {/* An adapter runs with the credentials of every workspace, so only an installation admin installs one. */}
                {isOwner && item.installed && <Button variant="danger" disabled={isBusy} onClick={() => setStep('remove')}>{t('package.remove')}</Button>}
                {isOwner && <Button variant={state === 'installed' ? 'secondary' : 'primary'} isBusy={isBusy} onClick={() => void review()}>{isBusy ? t('package.reviewing') : action}</Button>}
            </>
        ),
        report: (
            <>
                <Button onClick={onClose}>{t('common.cancel')}</Button>
                <Button variant={report && rateScore(report.finalScore) === 'bad' ? 'danger' : 'primary'} isBusy={isBusy} onClick={() => void install()}>{isBusy ? t('package.installing') : action}</Button>
            </>
        ),
        done: <Link to="/adapters" className={styles.next}>{t('package.open_adapters')}</Link>
    }[step];
    return (
        <Dialog lead={<AdapterLogo name={item.title} channel={item.channel} isLarge />} title={item.title} text={step === 'report' ? t('package.review') : t(`channel.${item.channel}`)} onClose={onClose} actions={buttons}>
            <div className={styles.dialog}>
                {step === 'details' && (isBusy
                    ? <StatusPanel Icon={ScanSearch} color="var(--info)" title={t('package.reviewing')} text={t('package.reviewing_text')} isActive />
                    : <Product item={item} />)}
                {step === 'report' && report && <ReportView report={report} />}
                {step === 'done' && <StatusPanel Icon={CircleCheck} color="var(--good)" title={t('package.done', { name: item.title })} text={t('package.done_text')} />}
                {error !== undefined && <Notice>{tError(error)}</Notice>}
            </div>
        </Dialog>
    );
}
