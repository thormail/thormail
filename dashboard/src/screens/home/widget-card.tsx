import { usePreferences } from '../../preferences.tsx';
import { useServerData } from '../../services.ts';
import { Card } from '../../ui/card.tsx';
import { CrashGuard } from '../../ui/crash-guard.tsx';
import { Loaded } from '../../ui/loaded.tsx';
import type { Source } from './sources.ts';
import type { Widget } from './widgets.ts';

function LoadedCard({ widget: { Icon, title, subtitle, parts: { View, Summary } }, source }: { widget: Widget; source: Source }) {
    const { t } = usePreferences();
    const content = useServerData<unknown>(...source);
    return (
        <Card Icon={Icon} title={t(title)} subtitle={t(subtitle)} aside={Summary && content.data !== undefined && <Summary data={content.data} />}>
            <Loaded content={content}>{data => <CrashGuard><View data={data} /></CrashGuard>}</Loaded>
        </Card>
    );
}

/** A widget with its data. If it fails, the rest of the screen still works. */
export function WidgetCard({ widget }: { widget: Widget }) {
    const { t } = usePreferences();
    if (widget.source) return <LoadedCard widget={widget} source={widget.source} />;
    const { Icon, title, subtitle, parts: { View } } = widget;
    return <Card Icon={Icon} title={t(title)} subtitle={t(subtitle)}><View data={undefined} /></Card>;
}
