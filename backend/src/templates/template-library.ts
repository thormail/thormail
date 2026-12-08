import type { Pool } from 'pg';
import { HttpError } from '../http/errors.ts';

/** What the editor of the dashboard saves. */
export interface TemplateContent {
    name: string;
    subject: string | null;
    content_html: string | null;
    content_text: string | null;
    folder: string | null;
    is_active: boolean;
    editor_type: string;
    design_json: object;
    content_json: object;
}

/** A global template is for every workspace. */
export type TemplateScope = 'global' | 'workspace';

/** Who changes a template: only an owner changes the global ones. */
export interface Editor {
    workspaceId: string;
    canChangeGlobal: boolean;
}

interface SavedTemplate extends TemplateContent {
    id: number;
    scope: TemplateScope;
    created_at: Date;
    updated_at: Date;
}

const FIELDS = 'name, subject, content_html, content_text, folder, is_active, editor_type, design_json, content_json';
const COLUMNS = `id, ${FIELDS}, CASE WHEN workspace_id IS NULL THEN 'global' ELSE 'workspace' END AS scope, created_at, updated_at`;
/** $1 is the workspace of the user. */
const VISIBLE = '(workspace_id IS NULL OR workspace_id = $1)';
/** $1 is the workspace of the user, and $2 says if they can change the global templates. */
const CHANGEABLE = '(workspace_id = $1 OR (workspace_id IS NULL AND $2))';

/** The templates as the dashboard edits them: the global ones and the ones of the current workspace. */
export class TemplateLibrary {
    readonly #pool: Pool;

    constructor(pool: Pool) {
        this.#pool = pool;
    }

    async list(workspaceId: string): Promise<SavedTemplate[]> {
        const { rows } = await this.#pool.query<SavedTemplate>(`SELECT ${COLUMNS} FROM templates WHERE ${VISIBLE} ORDER BY folder, name`, [workspaceId]);
        return rows;
    }

    async find(workspaceId: string, id: number): Promise<SavedTemplate> {
        const { rows } = await this.#pool.query<SavedTemplate>(`SELECT ${COLUMNS} FROM templates WHERE ${VISIBLE} AND id = $2`, [workspaceId, id]);
        return this.#found(rows);
    }

    async create(workspaceId: string, scope: TemplateScope, content: TemplateContent): Promise<SavedTemplate> {
        const { rows } = await this.#pool.query<SavedTemplate>(`
            INSERT INTO templates (${FIELDS}, workspace_id)
            SELECT ${FIELDS}, $2 FROM jsonb_populate_record(NULL::templates, $1)
            RETURNING ${COLUMNS}
        `, [JSON.stringify(content), scope === 'global' ? null : workspaceId]);
        return this.#found(rows);
    }

    /**
     * The fields that are missing keep their value. A template of the workspace can become global, never the other way:
     * other workspaces can be using a global one.
     * @param from When the version that was edited was saved. A newer one is never replaced.
     */
    async update(user: Editor, id: number, changes: Partial<TemplateContent>, { from, toGlobal = false }: { from?: Date | undefined; toGlobal?: boolean } = {}): Promise<SavedTemplate> {
        const { rows } = await this.#pool.query<SavedTemplate>(`
            UPDATE templates AS template
            SET (${FIELDS}) = (SELECT ${FIELDS} FROM jsonb_populate_record(template, $4)), updated_at = NOW(),
                workspace_id = CASE WHEN $6 THEN NULL ELSE workspace_id END
            WHERE ${CHANGEABLE} AND id = $3 AND ($5::timestamptz IS NULL OR date_trunc('milliseconds', updated_at) = $5)
            RETURNING ${COLUMNS}
        `, [user.workspaceId, user.canChangeGlobal, id, JSON.stringify(changes), from ?? null, toGlobal]);
        if (rows.length === 0) await this.#explain(user, id, from ? new HttpError(409, 'templates.changed') : undefined);
        return this.#found(rows);
    }

    async delete(user: Editor, id: number): Promise<void> {
        const { rows } = await this.#pool.query(`DELETE FROM templates WHERE ${CHANGEABLE} AND id = $3 RETURNING id`, [user.workspaceId, user.canChangeGlobal, id]);
        if (rows.length === 0) await this.#explain(user, id);
    }

    /** Why a template was not changed: it does not exist for the user, only an owner changes it, or somebody saved it before. */
    async #explain({ workspaceId, canChangeGlobal }: Editor, id: number, otherwise?: HttpError): Promise<never> {
        const { scope } = await this.find(workspaceId, id);
        if (scope === 'global' && !canChangeGlobal) throw new HttpError(403, 'templates.owner_only');
        throw otherwise ?? new HttpError(404, 'Template not found');
    }

    #found<Row>([template]: Row[]): Row {
        if (!template) throw new HttpError(404, 'Template not found');
        return template;
    }
}
