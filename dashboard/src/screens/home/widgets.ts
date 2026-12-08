import { Activity, CalendarDays, Clock, Inbox, type LucideIcon, Network, Rocket, ScrollText, Send, Server, TrendingUp, TriangleAlert } from 'lucide-react';
import type { ComponentType } from 'react';
import type { TextKey } from '../../i18n/en.ts';
import type { WidgetId } from './layout.ts';
import { HEALTH_SOURCE, ofQueue, type Source, WORKERS_SOURCE } from './sources.ts';
import { AdapterResults } from './widgets/adapter-results.tsx';
import { DeliveryTrend } from './widgets/delivery-trend.tsx';
import { History, LiveBadge } from './widgets/history.tsx';
import { HourlyActivity } from './widgets/hourly-activity.tsx';
import { MonthActivity } from './widgets/month-activity.tsx';
import { Problems } from './widgets/problems.tsx';
import { RecentMessages } from './widgets/recent-messages.tsx';
import { Results } from './widgets/results.tsx';
import { HealthBadge, ServiceHealth } from './widgets/service-health.tsx';
import { Shortcuts } from './widgets/shortcuts.tsx';
import { WorkerCount, WorkerNetwork } from './widgets/worker-network.tsx';
import { Workload } from './widgets/workload.tsx';

interface Parts<Data> {
    View: ComponentType<{ data: Data }>;
    /** A short answer in the header. */
    Summary?: ComponentType<{ data: Data }>;
}

export interface Widget {
    Icon: LucideIcon;
    title: TextKey;
    /** Each widget answers one subtitle that anybody can ask. */
    subtitle: TextKey;
    /** Without a source, the view needs nothing from the server. */
    source?: Source;
    parts: Parts<unknown>;
}

/** Only the view knows the type of its data, so the list of widgets does not have it. */
const show = <Data>(parts: Parts<Data>) => parts as unknown as Parts<unknown>;

export const WIDGETS: Record<WidgetId, Widget> = {
    'delivery-trend': { Icon: TrendingUp, title: 'home.trend', subtitle: 'home.trend_subtitle', source: ofQueue('/api/stats/trends', { range: '7d' }), parts: show({ View: DeliveryTrend }) },
    'health-pulse': { Icon: Activity, title: 'health.title', subtitle: 'health.subtitle', source: HEALTH_SOURCE, parts: show({ View: ServiceHealth, Summary: HealthBadge }) },
    'failure-reasons': { Icon: TriangleAlert, title: 'problems.title', subtitle: 'problems.subtitle', source: ofQueue('/api/stats/problems'), parts: show({ View: Problems }) },
    'queue-overview': { Icon: Inbox, title: 'results.title', subtitle: 'results.subtitle', source: ofQueue('/api/queue/stats', { range: '30d' }), parts: show({ View: Results }) },
    'recent-activity': { Icon: Send, title: 'home.recent', subtitle: 'home.recent_subtitle', source: ofQueue('/api/stats/recent-activity', { limit: 10 }), parts: show({ View: RecentMessages }) },
    'quick-actions': { Icon: Rocket, title: 'shortcuts.title', subtitle: 'shortcuts.subtitle', parts: show({ View: Shortcuts }) },
    'workers-network': { Icon: Network, title: 'home.active_workers', subtitle: 'network.subtitle', source: WORKERS_SOURCE, parts: show({ View: WorkerNetwork, Summary: WorkerCount }) },
    'hourly-activity': { Icon: Clock, title: 'hours.title', subtitle: 'hours.subtitle', source: ofQueue('/api/stats/hours'), parts: show({ View: HourlyActivity }) },
    'provider-performance': { Icon: Server, title: 'adapters.title', subtitle: 'adapters.subtitle', source: ofQueue('/api/stats/providers/summary', { range: '7d' }), parts: show({ View: AdapterResults }) },
    'growth-comparison': { Icon: Inbox, title: 'workload.title', subtitle: 'workload.subtitle', source: ofQueue('/api/stats/workload'), parts: show({ View: Workload }) },
    'capacity-analytics': { Icon: CalendarDays, title: 'month.title', subtitle: 'month.subtitle', source: ofQueue('/api/stats/capacity'), parts: show({ View: MonthActivity }) },
    'worker-logs': { Icon: ScrollText, title: 'history.title', subtitle: 'history.subtitle', source: ofQueue('/api/stats/worker-logs', { limit: 50 }), parts: show({ View: History, Summary: LiveBadge }) }
};
