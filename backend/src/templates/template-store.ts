import type { Pool } from 'pg';
import { TtlCache } from '../lib/ttl-cache.ts';

export interface Template {
    subject: string | null;
    html: string | null;
}

/** The active templates, as a message needs them. Call refresh() when one changes. */
export class TemplateStore {
    readonly #templates: TtlCache<Template & { workspaceId: string | null }>;

    constructor(pool: Pool) {
        this.#templates = new TtlCache({
            load: async id => {
                const { rows } = await pool.query<Template & { workspaceId: string | null }>(
                    'SELECT subject, content_html AS html, workspace_id AS "workspaceId" FROM templates WHERE id = $1 AND is_active', [id]
                );
                return rows[0];
            }
        });
    }

    /** A workspace uses the global templates and its own. The ones of another workspace do not exist for it. */
    async find(workspaceId: string, id: unknown): Promise<Template | undefined> {
        const key = String(id);
        const template = /^[1-9]\d{0,8}$/.test(key) ? await this.#templates.get(key) : undefined;
        if (!template || (template.workspaceId !== null && template.workspaceId !== workspaceId)) return undefined;
        return { subject: template.subject, html: template.html };
    }

    refresh(id: unknown): void {
        this.#templates.delete(String(id));
    }
}
