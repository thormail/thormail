import { Folder, FolderPlus } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { usePreferences } from '../../preferences.tsx';
import { Field } from '../../ui/field.tsx';
import styles from './folder-field.module.css';

const MAX_LENGTH = 100;

interface FolderFieldProps {
    /** The ones that other templates use. A folder exists while a template is in it. */
    folders: string[];
    /** Empty means without a folder. */
    value: string;
    onChange: (folder: string) => void;
}

/** Where a template is kept: in a folder that exists, in a new one or in none. */
export function FolderField({ folders, value, onChange }: FolderFieldProps) {
    const { t } = usePreferences();
    const labelId = useId();
    const newButton = useRef<HTMLButtonElement>(null);
    const [isNew, setIsNew] = useState(false);
    // A new one goes at the end, so the others do not move while the user clicks on them.
    const options = ['', ...folders, ...value && !isNew && !folders.includes(value) ? [value] : []];
    const finish = () => {
        onChange(value.trim());
        setIsNew(false);
    };
    return (
        <div className={styles.folder} role="group" aria-labelledby={labelId}>
            <span id={labelId}>{t('template.folder')}</span>
            <div className={styles.options}>
                {options.map(folder => (
                    <button key={folder} type="button" aria-pressed={!isNew && folder === value} onClick={() => { setIsNew(false); onChange(folder); }}>
                        {folder && <Folder size={16} aria-hidden />}<span>{folder || t('template.no_folder')}</span>
                    </button>
                ))}
                {/* While the name is written, a click here must not take the focus away from it. */}
                <button ref={newButton} type="button" aria-pressed={isNew} onMouseDown={event => { if (isNew) event.preventDefault(); }}
                    onClick={() => { if (!isNew) { onChange(''); setIsNew(true); } }}>
                    <FolderPlus size={16} aria-hidden /><span>{t('template.new_folder')}</span>
                </button>
            </div>
            {isNew && (
                <Field label={t('template.new_folder_name')} value={value} maxLength={MAX_LENGTH} autoFocus onChange={event => onChange(event.target.value)} onBlur={finish}
                    onKeyDown={event => {
                        if (event.key !== 'Enter') return;
                        event.preventDefault();
                        // The field loses the focus, and that ends it.
                        newButton.current?.focus();
                    }} />
            )}
        </div>
    );
}
