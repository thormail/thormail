import { ArrowDown, ArrowLeftRight, ArrowUp, EyeOff, Plus } from 'lucide-react';
import { type DragEvent, useState } from 'react';
import { usePreferences } from '../../preferences.tsx';
import { Button } from '../../ui/button.tsx';
import { Card } from '../../ui/card.tsx';
import { Columns } from '../../ui/columns.tsx';
import styles from './layout-editor.module.css';
import { type Column, COLUMNS, defaultLayout, hiddenWidgets, hideWidget, type Layout, placeWidget, showWidget, type WidgetId } from './layout.ts';
import { WIDGETS } from './widgets.ts';

interface LayoutEditorProps {
    layout: Layout;
    onChange: (layout: Layout) => void;
}

/** Each widget is only its title here, so all of them fit on the screen. They move with the mouse or with the buttons. */
export function LayoutEditor({ layout, onChange }: LayoutEditorProps) {
    const { t } = usePreferences();
    const [draggedId, setDraggedId] = useState<WidgetId>();
    const [target, setTarget] = useState<string>();
    const hidden = hiddenWidgets(layout);

    const dropZone = (column: Column, index: number) => ({
        'data-target': target === `${column}:${index}`,
        onDragOver: (event: DragEvent) => {
            if (!draggedId) return;
            event.preventDefault();
            event.stopPropagation();
            setTarget(`${column}:${index}`);
        },
        onDrop: (event: DragEvent) => {
            event.preventDefault();
            event.stopPropagation();
            if (!draggedId) return;
            // Without the widget that moves, the ones after it are one place before.
            const from = layout[column].indexOf(draggedId);
            onChange(placeWidget(layout, draggedId, column, from >= 0 && from < index ? index - 1 : index));
        }
    });

    return (
        <div className={styles.editor}>
            <div className={styles.help}>
                <p>{t('layout.help')}</p>
                <Button onClick={() => onChange(defaultLayout())}>{t('layout.reset')}</Button>
            </div>
            {hidden.length > 0 && (
                <div className={styles.hidden}>
                    <h2>{t('layout.hidden')}</h2>
                    {hidden.map(id => <Button key={id} onClick={() => onChange(showWidget(layout, id))}><Plus size={16} aria-hidden />{t(WIDGETS[id].title)}</Button>)}
                </div>
            )}
            <div className={styles.columns}>
                <Columns>
                    {COLUMNS.map(column => (
                        <ul key={column} aria-label={t(`layout.${column}`)} {...dropZone(column, layout[column].length)}>
                            {layout[column].map((id, index) => {
                                const { Icon, title } = WIDGETS[id];
                                const actions = [
                                    { text: 'layout.up', Icon: ArrowUp, isDisabled: index === 0, run: () => placeWidget(layout, id, column, index - 1) },
                                    { text: 'layout.down', Icon: ArrowDown, isDisabled: index === layout[column].length - 1, run: () => placeWidget(layout, id, column, index + 1) },
                                    { text: 'layout.other', Icon: ArrowLeftRight, isDisabled: false, run: () => placeWidget(layout, id, column === 'left' ? 'right' : 'left', index) },
                                    { text: 'layout.hide', Icon: EyeOff, isDisabled: false, run: () => hideWidget(layout, id) }
                                ] as const;
                                return (
                                    <li key={id} draggable data-dragged={draggedId === id} {...dropZone(column, index)}
                                        onDragStart={event => {
                                            event.dataTransfer.effectAllowed = 'move';
                                            event.dataTransfer.setData('text/plain', id); // Firefox needs it to start.
                                            setDraggedId(id);
                                        }}
                                        onDragEnd={() => {
                                            setDraggedId(undefined);
                                            setTarget(undefined);
                                        }}>
                                        <Card Icon={Icon} title={t(title)} aside={
                                            <div className={styles.actions}>
                                                {actions.map(({ text, Icon: ActionIcon, isDisabled, run }) => (
                                                    <Button key={text} variant="quiet" disabled={isDisabled} title={t(text)} aria-label={`${t(text)}: ${t(title)}`} onClick={() => onChange(run())}><ActionIcon size={18} /></Button>
                                                ))}
                                            </div>
                                        } />
                                    </li>
                                );
                            })}
                        </ul>
                    ))}
                </Columns>
            </div>
        </div>
    );
}
