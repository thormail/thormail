import { useState } from 'react';

/** The last value that was there, so a list does not disappear while the next page loads. */
export function useKept<Value>(value: Value | undefined): Value | undefined {
    const [kept, setKept] = useState(value);
    if (value !== undefined && value !== kept) setKept(value);
    return value ?? kept;
}
