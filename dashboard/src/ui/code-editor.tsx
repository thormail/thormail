import { useMemo } from 'react';
import styles from './code-editor.module.css';
import { highlightHtml } from './highlight-html.ts';

/** Colouring a longer text would make writing slow. */
const MAX_COLOURED_LENGTH = 60_000;

interface CodeEditorProps {
    label: string;
    value: string;
    onChange: (value: string) => void;
}

/** A normal text field, so the keyboard, undo and search of the browser work. The same text with colours is behind it. */
export function CodeEditor({ label, value, onChange }: CodeEditorProps) {
    const tokens = useMemo(() => value.length <= MAX_COLOURED_LENGTH ? highlightHtml(value) : undefined, [value]);
    return (
        <div className={styles.editor}>
            <div className={styles.page}>
                {/* The last line needs something in it to have height. */}
                <pre aria-hidden>{tokens?.map(({ kind, text }, index) => <span key={index} data-kind={kind}>{text}</span>) ?? value}{'\n'}</pre>
                <textarea aria-label={label} value={value} onChange={event => onChange(event.target.value)} spellCheck={false} autoCapitalize="off" autoComplete="off" />
            </div>
        </div>
    );
}
