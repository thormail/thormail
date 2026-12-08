import type { ReactNode } from 'react';
import { Dot } from '../../../ui/dot.tsx';
import styles from './message-list.module.css';

interface MessageLineProps {
    title: string;
    text: string;
    status: string;
    color: string;
    time: string;
    /** Without it, there is nothing more to see. */
    onOpen?: () => void;
}

/** One message, or one thing that happened to it. */
export function MessageLine({ title, text, status, color, time, onOpen }: MessageLineProps) {
    const Line = onOpen ? 'button' : 'div';
    return (
        <li>
            <Line className={styles.line} {...onOpen && { type: 'button', onClick: onOpen }}>
                <span><strong>{title}</strong>{text}</span>
                <span><b><Dot color={color} />{status}</b>{time}</span>
            </Line>
        </li>
    );
}

export const MessageList = ({ children }: { children: ReactNode }) => <ul className={styles.list}>{children}</ul>;
