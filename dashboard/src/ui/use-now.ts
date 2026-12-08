import { useEffect, useState } from 'react';

/** The current time. It only moves, once each second, while it is needed. */
export function useNow(isMoving: boolean): number {
    const [now, setNow] = useState(Date.now);
    useEffect(() => {
        if (!isMoving) return;
        const timer = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(timer);
    }, [isMoving]);
    return now;
}
