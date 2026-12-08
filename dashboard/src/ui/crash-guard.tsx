import { Component, type ReactNode } from 'react';
import { usePreferences } from '../preferences.tsx';
import { Button } from './button.tsx';
import { Notice } from './notice.tsx';

function CrashNotice() {
    const { t } = usePreferences();
    return <Notice action={<Button onClick={() => window.location.reload()}>{t('common.reload')}</Button>}>{t('errors.crash')}</Notice>;
}

/** If what is inside has a fault, the user sees a notice there and the rest still works. React writes the error in the console. */
export class CrashGuard extends Component<{ children: ReactNode }, { hasCrashed: boolean }> {
    override state = { hasCrashed: false };

    static getDerivedStateFromError() {
        return { hasCrashed: true };
    }

    override render() {
        return this.state.hasCrashed ? <CrashNotice /> : this.props.children;
    }
}
