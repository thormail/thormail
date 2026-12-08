import { BadgeCheck, Download } from 'lucide-react';
import { type Package, packageState, type PackageState } from '../../adapters/package.ts';
import { ProductAction, ProductCard } from '../../adapters/product-card.tsx';
import { usePreferences } from '../../preferences.tsx';
import { Badge, type Tone } from '../../ui/badge.tsx';

const TONES: Record<Exclude<PackageState, 'available'>, Tone> = { installed: 'good', update: 'warning', broken: 'bad' };

/** One adapter of the repository. Its page has the rest. */
export function PackageCard({ item, onOpen }: { item: Package; onOpen: () => void }) {
    const { t } = usePreferences();
    const state = packageState(item);
    return (
        <ProductCard name={item.title} channel={item.channel} onOpen={onOpen}
            note={item.isVerified ? <><BadgeCheck size={16} color="var(--good)" aria-hidden />{t('package.official')}</> : t('package.community')}>
            {state === 'available' ? <ProductAction><Download size={16} aria-hidden />{t('package.install')}</ProductAction> : <Badge tone={TONES[state]}>{t(`package_state.${state}`)}</Badge>}
        </ProductCard>
    );
}
