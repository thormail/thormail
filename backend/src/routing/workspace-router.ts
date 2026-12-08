import type { Logger } from '@thormail/shared/logger';
import type { Pool } from 'pg';
import { TtlCache } from '../lib/ttl-cache.ts';
import { chooseAdapter, createMatcher, type Rule, type WeightedAdapter } from './rules.ts';

interface RuleRow {
    id: string;
    field_path: string;
    match_type: string;
    match_value: string;
    adapters: WeightedAdapter[];
}

interface WorkspaceRouting {
    rules: Rule[];
    /** Configured adapters, with true for the active ones. */
    adapters: Map<string, boolean>;
}

/** The routing rules and the adapters of each workspace. Call refresh() when they change. */
export class WorkspaceRouter {
    readonly #pool: Pool;
    readonly #logger: Logger;
    readonly #workspaces = new TtlCache<WorkspaceRouting>({ load: workspaceId => this.#load(workspaceId) });

    constructor({ pool, logger }: { pool: Pool; logger: Logger }) {
        this.#pool = pool;
        this.#logger = logger;
    }

    async hasAdapter(workspaceId: string, adapter: string): Promise<boolean> {
        return (await this.#workspaces.get(workspaceId))?.adapters.has(adapter) ?? false;
    }

    /** Returns the adapter that the rules choose, or undefined to let the worker choose any. */
    async route(workspaceId: string, message: object): Promise<string | undefined> {
        const routing = await this.#workspaces.get(workspaceId);
        if (!routing) return undefined;
        return chooseAdapter({ rules: routing.rules, message, isActive: adapter => routing.adapters.get(adapter) === true });
    }

    refresh(workspaceId: string): void {
        this.#workspaces.delete(workspaceId);
    }

    async #load(workspaceId: string): Promise<WorkspaceRouting> {
        const [rules, adapters] = await Promise.all([
            this.#pool.query<RuleRow>(`
                SELECT id, field_path, match_type, match_value, adapters
                FROM adapter_routing_rules
                WHERE workspace_id = $1 AND is_active
                ORDER BY priority DESC, created_at
            `, [workspaceId]),
            this.#pool.query<{ identifier: string; is_active: boolean }>(
                'SELECT identifier, is_active FROM email_providers_config WHERE workspace_id = $1', [workspaceId]
            )
        ]);
        return {
            rules: rules.rows.flatMap(row => this.#toRule(row)),
            adapters: new Map(adapters.rows.map(row => [row.identifier, row.is_active]))
        };
    }

    #toRule(row: RuleRow): Rule[] {
        try {
            return [{ fieldPath: row.field_path, matches: createMatcher(row.match_type, row.match_value), adapters: row.adapters }];
        } catch (error) {
            this.#logger.warn('Routing rule ignored because it is not valid', { error, ruleId: row.id });
            return [];
        }
    }
}
