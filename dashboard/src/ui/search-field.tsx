import { Search } from 'lucide-react';
import styles from './search-field.module.css';

interface SearchFieldProps {
    label: string;
    value: string;
    onChange: (value: string) => void;
    autoFocus?: boolean;
}

/** Filters a list while the user writes. */
export const SearchField = ({ label, value, onChange, autoFocus = false }: SearchFieldProps) => (
    <div className={styles.search}>
        <Search size={18} aria-hidden />
        <input type="search" value={value} onChange={event => onChange(event.target.value)} placeholder={label} aria-label={label} autoFocus={autoFocus} />
    </div>
);
