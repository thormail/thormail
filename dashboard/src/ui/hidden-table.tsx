import { usePreferences } from '../preferences.tsx';

/** The numbers of a chart for the people who do not see it. A table does not get smaller than its content, so the box hides it. */
export function HiddenTable({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
    const { number } = usePreferences();
    return (
        <div className="only-readers">
            <table>
                <thead><tr>{head.map(text => <th key={text}>{text}</th>)}</tr></thead>
                <tbody>{rows.map(([first, ...values]) => <tr key={first}><th>{first}</th>{values.map((value, index) => <td key={head[index + 1]}>{typeof value === 'number' ? number(value, { isExact: true }) : value}</td>)}</tr>)}</tbody>
            </table>
        </div>
    );
}
