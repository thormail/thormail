import type { Pool } from 'pg';
import { HttpError } from '../http/errors.ts';
import type { WeightedAdapter } from './rules.ts';

/** A routing rule, with the names that the API uses. */
export interface RuleSettings {
    name: string;
    is_active: boolean;
    /** The highest is evaluated first. */
    priority: number;
    field_path: string;
    match_type: string;
    match_value: string;
    adapters: WeightedAdapter[];
}

interface SavedRule extends RuleSettings {
    id: string;
    created_at: Date;
    updated_at: Date;
}

const COLUMNS = 'id, name, is_active, priority, field_path, match_type, match_value, adapters, created_at, updated_at';

/** The routing rules that the users write. The database tells every process when one changes. */
export class RuleStore {
    readonly #pool: Pool;

    constructor(pool: Pool) {
        this.#pool = pool;
    }

    async list(workspaceId: string): Promise<SavedRule[]> {
        const { rows } = await this.#pool.query<SavedRule>(
            `SELECT ${COLUMNS} FROM adapter_routing_rules WHERE workspace_id = $1 ORDER BY priority DESC, created_at`, [workspaceId]
        );
        return rows;
    }

    async find(workspaceId: string, id: string): Promise<SavedRule> {
        const { rows: [rule] } = await this.#pool.query<SavedRule>(
            `SELECT ${COLUMNS} FROM adapter_routing_rules WHERE workspace_id = $1 AND id = $2`, [workspaceId, id]
        );
        if (!rule) throw new HttpError(404, 'Rule not found');
        return rule;
    }

    async create(workspaceId: string, rule: RuleSettings): Promise<SavedRule> {
        await this.#assertAdapters(workspaceId, rule.adapters);
        const { rows } = await this.#pool.query<SavedRule>(`
            INSERT INTO adapter_routing_rules (workspace_id, name, is_active, priority, field_path, match_type, match_value, adapters)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
            RETURNING ${COLUMNS}
        `, this.#values(workspaceId, rule));
        return rows[0]!;
    }

    async replace(workspaceId: string, { id, adapters }: SavedRule, rule: RuleSettings): Promise<SavedRule> {
        // A rule can keep an adapter that was deleted later, so it can still be turned off.
        const known = new Set(adapters.map(({ adapter }) => adapter));
        await this.#assertAdapters(workspaceId, rule.adapters.filter(({ adapter }) => !known.has(adapter)));
        const { rows: [saved] } = await this.#pool.query<SavedRule>(`
            UPDATE adapter_routing_rules
            SET name = $2, is_active = $3, priority = $4, field_path = $5, match_type = $6, match_value = $7, adapters = $8, updated_at = NOW()
            WHERE workspace_id = $1 AND id = $9
            RETURNING ${COLUMNS}
        `, [...this.#values(workspaceId, rule), id]);
        if (!saved) throw new HttpError(404, 'Rule not found');
        return saved;
    }

    /** Saves the order of all the rules in one step, so no message is ever read with half of it. Two changes at the same time wait for each other. */
    async reorder(workspaceId: string, ids: string[]): Promise<void> {
        const { rowCount } = await this.#pool.query(`
            WITH own AS (
                SELECT id FROM adapter_routing_rules WHERE workspace_id = $1 ORDER BY id FOR UPDATE
            )
            UPDATE adapter_routing_rules AS rule
            SET priority = cardinality($2::uuid[]) + 1 - array_position($2::uuid[], rule.id), updated_at = NOW()
            WHERE workspace_id = $1
              AND (SELECT COUNT(*) = cardinality($2::uuid[]) AND COALESCE(bool_and(id = ANY($2::uuid[])), TRUE) FROM own)
        `, [workspaceId, ids]);
        if (rowCount !== ids.length) throw new HttpError(409, 'The rules are not the same any more');
    }

    async delete(workspaceId: string, id: string): Promise<void> {
        const { rowCount } = await this.#pool.query('DELETE FROM adapter_routing_rules WHERE workspace_id = $1 AND id = $2', [workspaceId, id]);
        if (!rowCount) throw new HttpError(404, 'Rule not found');
    }

    #values(workspaceId: string, rule: RuleSettings): unknown[] {
        return [
            workspaceId, rule.name, rule.is_active, rule.priority, rule.field_path, rule.match_type, rule.match_value, JSON.stringify(rule.adapters)
        ];
    }

    async #assertAdapters(workspaceId: string, adapters: WeightedAdapter[]): Promise<void> {
        const { rows: [missing] } = await this.#pool.query<{ identifier: string }>(`
            SELECT identifier FROM unnest($2::text[]) AS wanted(identifier)
            WHERE NOT EXISTS (
                SELECT 1 FROM email_providers_config AS saved WHERE saved.workspace_id = $1 AND saved.identifier = wanted.identifier
            )
        `, [workspaceId, adapters.map(({ adapter }) => adapter)]);
        if (missing) throw new HttpError(400, `Adapter '${missing.identifier}' not found in workspace`);
    }
}
