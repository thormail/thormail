import { useServerData } from '../services.ts';
import { type Adapter, nameOf } from './adapter.ts';

export const useAdapters = () => useServerData<Adapter[]>('/api/workspace/config', { topics: ['adapters', 'packages'] });

/** The name of an adapter for the user. One that was removed only has its identifier. */
export function useAdapterName(): (identifier: string) => string {
    const { data = [] } = useAdapters();
    return identifier => {
        const adapter = data.find(item => item.identifier === identifier);
        return adapter ? nameOf(adapter) : identifier;
    };
}
