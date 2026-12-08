import type { DayReport } from '@thormail/shared/reports';
import { DeliveryChart } from '../../../messages/delivery-chart.tsx';

export const DeliveryTrend = ({ data: { stats } }: { data: { stats: DayReport[] } }) => <DeliveryChart stats={stats} count={7} />;
