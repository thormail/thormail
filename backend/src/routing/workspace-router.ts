import type { Logger } from '@thormail/shared/logger';
import type { Pool } from 'pg';
import { TtlCache } from '../lib/ttl-cache.ts';
import { SlowPatternError } from './patterns.ts';
import { chooseAdapter, createMatcher, type Matcher, type Rule, type WeightedAdapter } from './rules.ts';

/** With these slow patterns, the others of the workspace are not tried either until its rules load again. */
const MAX_SLOW_PATTERNS = 5;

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
        const slow = new Set<string>();
        return {
            rules: rules.rows.flatMap(row => this.#toRule(row, slow)),
            adapters: new Map(adapters.rows.map(row => [row.identifier, row.is_active]))
        };
    }

    #toRule(row: RuleRow, slow: Set<string>): Rule[] {
        try {
            const matches = createMatcher(row.match_type, row.match_value);
            return [{ fieldPath: row.field_path, matches: row.match_type === 'regex' ? this.#stopSlow(row.id, matches, slow) : matches, adapters: row.adapters }];
        } catch (error) {
            this.#logger.warn('Routing rule ignored because it is not valid', { error, ruleId: row.id });
            return [];
        }
    }

    /** A pattern that was too slow once fits no message until the rules load again, so each message does not wait for it. */
    #stopSlow(ruleId: string, matches: Matcher, slow: Set<string>): Matcher {
        return text => {
            if (slow.has(ruleId) || slow.size >= MAX_SLOW_PATTERNS) return false;
            try {
                return matches(text);
            } catch (error) {
                if (!(error instanceof SlowPatternError)) throw error;
                slow.add(ruleId);
                this.#logger.warn('Routing rule ignored for a moment because its pattern is too slow', { ruleId });
                return false;
            }
        };
    }
}
