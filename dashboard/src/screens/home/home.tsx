import { useState } from 'react';
import { Columns } from '../../ui/columns.tsx';
import { Hero } from './hero.tsx';
import styles from './home.module.css';
import { LayoutEditor } from './layout-editor.tsx';
import { COLUMNS, type Layout, readLayout, saveLayout } from './layout.ts';
import { WidgetCard } from './widget-card.tsx';
import { WIDGETS } from './widgets.ts';

export function Home() {
    const [layout, setLayout] = useState(readLayout);
    const [isEditing, setIsEditing] = useState(false);
    const change = (next: Layout) => {
        saveLayout(next);
        setLayout(next);
    };
    return (
        <div className={styles.home}>
            <Hero isEditing={isEditing} onEdit={() => setIsEditing(!isEditing)} />
            {isEditing ? <LayoutEditor layout={layout} onChange={change} /> : (
                <Columns>
                    {COLUMNS.map(column => <div key={column} className={styles.column}>{layout[column].map(id => <WidgetCard key={id} widget={WIDGETS[id]} />)}</div>)}
                </Columns>
            )}
        </div>
    );
}
