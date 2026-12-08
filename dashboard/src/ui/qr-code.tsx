import { encode } from 'uqr';
import styles from './qr-code.module.css';

/** A QR code drawn as SVG, dark on white in both themes, because phones read it best that way. */
export function QrCode({ text, label }: { text: string; label: string }) {
    const { data, size } = encode(text, { border: 2 });
    const path = data.flatMap((row, y) => row.flatMap((isDark, x) => isDark ? [`M${x} ${y}h1v1h-1z`] : [])).join('');
    return (
        <svg className={styles.qr} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} shapeRendering="crispEdges">
            <rect width={size} height={size} />
            <path d={path} />
        </svg>
    );
}
