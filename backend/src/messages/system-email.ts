import type { Logger } from '@thormail/shared/logger';
import type { Pool } from 'pg';
import type { MessageService } from './message-service.ts';

/** Sends the emails of ThorMail itself through the workspace chosen in the settings. */
export class SystemEmail {
    readonly #pool: Pool;
    readonly #messages: MessageService;
    readonly #logger: Logger;

    constructor({ pool, messages, logger }: { pool: Pool; messages: MessageService; logger: Logger }) {
        this.#pool = pool;
        this.#messages = messages;
        this.#logger = logger;
    }

    /** The template of the settings receives the content in the `message` variable. */
    async send({ to, subject, html }: { to: string; subject: string; html: string }): Promise<void> {
        const { rows } = await this.#pool.query<{ key: string; value: unknown }>(
            "SELECT key, value FROM app_settings WHERE key IN ('transactional_workspace_id', 'transactional_email_template_id')"
        );
        const setting = (key: string) => rows.find(row => row.key === key)?.value;
        const workspaceId = setting('transactional_workspace_id');
        const templateId = setting('transactional_email_template_id');
        if (typeof workspaceId !== 'string' || !workspaceId) {
            this.#logger.warn('System email not sent: choose a workspace for them in the settings', { subject });
            return;
        }
        await this.#messages.accept({ workspaceId, isPrivate: true }, templateId
            ? { to, subject, templateId, data: { message: html } }
            : { to, subject, body: html });
    }
}
