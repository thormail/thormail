import { type SubmitEvent, useState } from 'react';

/** Sends a form once at a time and keeps the error of the last try. The values have the name of the button, if it has one. */
export function useForm(send: (values: Record<string, string>) => Promise<void>) {
    const [error, setError] = useState<unknown>();
    const [isBusy, setIsBusy] = useState(false);

    const onSubmit = async (event: SubmitEvent<HTMLFormElement>) => {
        event.preventDefault();
        const values = Object.fromEntries([...new FormData(event.currentTarget, event.nativeEvent.submitter)].map(([name, value]) => [name, String(value)]));
        setIsBusy(true);
        setError(undefined);
        try {
            await send(values);
        } catch (reason) {
            setError(reason);
        } finally {
            setIsBusy(false);
        }
    };
    return { error, isBusy, onSubmit };
}
