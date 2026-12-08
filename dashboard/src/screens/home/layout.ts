export const COLUMNS = ['left', 'right'] as const;
export type Column = typeof COLUMNS[number];

/** The widgets of each column in order. The ones that are in no column are hidden. */
export type Layout = Record<Column, WidgetId[]>;

const DEFAULT_LAYOUT = {
    left: ['delivery-trend', 'health-pulse', 'failure-reasons', 'queue-overview', 'recent-activity', 'quick-actions'],
    right: ['workers-network', 'hourly-activity', 'provider-performance', 'growth-comparison', 'capacity-analytics', 'worker-logs']
} as const;

export type WidgetId = typeof DEFAULT_LAYOUT[Column][number];
const WIDGET_IDS: readonly WidgetId[] = [...DEFAULT_LAYOUT.left, ...DEFAULT_LAYOUT.right];

/** The browsers of the users already have their order with this name. */
const STORAGE_KEY = 'thormail:dashboard_layout';

interface SavedWidget {
    id: string;
    column: string;
    order: number;
    visible: boolean;
}

const homeColumn = (id: WidgetId): Column => DEFAULT_LAYOUT.left.some(other => other === id) ? 'left' : 'right';

export const defaultLayout = (): Layout => ({ left: [...DEFAULT_LAYOUT.left], right: [...DEFAULT_LAYOUT.right] });

/** @param text What was saved. A widget that is newer goes at the end of its column, and an unknown one is ignored. */
export function parseLayout(text: string | null): Layout {
    let saved: SavedWidget[];
    try {
        const value: unknown = JSON.parse(text ?? '');
        if (!Array.isArray(value)) return defaultLayout();
        saved = value.filter((item): item is SavedWidget => typeof item === 'object' && item !== null);
    } catch {
        return defaultLayout();
    }
    const placeOf = (id: WidgetId) => saved.find(item => item.id === id);
    const layout: Layout = { left: [], right: [] };
    for (const column of COLUMNS) {
        layout[column] = WIDGET_IDS
            .filter(id => {
                const place = placeOf(id);
                return place ? place.visible && (place.column === 'left' ? 'left' : 'right') === column : homeColumn(id) === column;
            })
            .sort((a, b) => (placeOf(a)?.order ?? Infinity) - (placeOf(b)?.order ?? Infinity) || 0);
    }
    return layout;
}

export function formatLayout(layout: Layout): string {
    return JSON.stringify(WIDGET_IDS.map((id): SavedWidget => {
        const column = COLUMNS.find(name => layout[name].includes(id));
        return { id, column: column ?? homeColumn(id), order: column ? layout[column].indexOf(id) : 0, visible: column !== undefined };
    }));
}

export const hiddenWidgets = (layout: Layout): WidgetId[] => WIDGET_IDS.filter(id => !COLUMNS.some(column => layout[column].includes(id)));

export function hideWidget({ left, right }: Layout, id: WidgetId): Layout {
    return { left: left.filter(other => other !== id), right: right.filter(other => other !== id) };
}

/** @param index Its place among the other widgets of the column. Without it, the last one. */
export function placeWidget(layout: Layout, id: WidgetId, column: Column, index = Infinity): Layout {
    const rest = hideWidget(layout, id);
    return { ...rest, [column]: rest[column].toSpliced(Math.max(0, Math.min(index, rest[column].length)), 0, id) };
}

export const showWidget = (layout: Layout, id: WidgetId): Layout => placeWidget(layout, id, homeColumn(id));

export const readLayout = (): Layout => parseLayout(localStorage.getItem(STORAGE_KEY));
export const saveLayout = (layout: Layout): void => localStorage.setItem(STORAGE_KEY, formatLayout(layout));
