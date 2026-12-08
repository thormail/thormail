import { createExampleData, renderTemplate } from '@thormail/shared/templates';
import type { Access } from '../session/access.ts';
import { findByText } from '../format.ts';

export const MAX_NAME_LENGTH = 255;

/** A global template is for every workspace. Another one, only for the current workspace. */
export type TemplateScope = 'global' | 'workspace';

/** The content of many messages. */
export interface Template {
    id: number;
    name: string;
    subject: string | null;
    content_html: string | null;
    folder: string | null;
    is_active: boolean;
    scope: TemplateScope;
    updated_at: string;
}

/** A global template is for every workspace, so only an installation admin changes one. The others need the permission of their role. */
export const canChange = ({ scope }: Pick<Template, 'scope'>, { can, isOwner }: Access, action: 'edit' | 'delete' = 'edit'): boolean =>
    scope === 'global' ? isOwner : can(`templates.${action}`);

/** What the user edits. */
export type TemplateDraft = Omit<Template, 'id' | 'updated_at'>;

export const foldersOf = (templates: Template[]): string[] =>
    [...new Set(templates.flatMap(({ folder }) => folder ? [folder] : []))].sort((a, b) => a.localeCompare(b));

/** Without a scope, the templates of both. */
export const findTemplates = (templates: Template[], search: string, scope?: TemplateScope): Template[] =>
    findByText(scope ? templates.filter(template => template.scope === scope) : templates, search, ({ id, name, subject, folder }) => [id, name, subject, folder].join(' '));

/** Empty when the template has no variables, and undefined when it has a mistake. */
export function createExample({ subject, content_html: content }: Pick<Template, 'subject' | 'content_html'>): string | undefined {
    try {
        const data = createExampleData(`${subject ?? ''}${content ?? ''}`);
        return Object.keys(data).length > 0 ? JSON.stringify(data, null, 2) : '';
    } catch {
        return undefined;
    }
}

/** The message as it is sent. The example is a text because the user can change it. @returns Undefined when one of them has a mistake. */
export function fillTemplate({ subject, content_html: content }: Pick<Template, 'subject' | 'content_html'>, example: string): { subject: string; content: string } | undefined {
    try {
        const data: unknown = JSON.parse(example || '{}');
        if (typeof data !== 'object' || data === null || Array.isArray(data)) return undefined;
        const fill = (text: string | null) => renderTemplate(text ?? '', data as Record<string, unknown>);
        return { subject: fill(subject), content: fill(content) };
    } catch {
        return undefined;
    }
}

/** A new template is never an empty page. The styles are inside of the tags, because many mail programs only read them there. */
export const STARTER = `<!doctype html>
<html>
<body style="margin: 0; background: #f4f4f5; font-family: Arial, sans-serif; color: #18181b">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
    <tr>
      <td align="center" style="padding: 32px 16px">
        <table role="presentation" width="100%" style="max-width: 520px; background: #ffffff; border-radius: 12px">
          <tr>
            <td style="padding: 32px">
              <h1 style="margin: 0 0 16px; font-size: 24px">Hello {{name}}</h1>
              <p style="margin: 0 0 24px; line-height: 1.6">Write your message here.</p>
              <a href="{{link}}" style="display: inline-block; padding: 12px 24px; border-radius: 8px; background: #18181b; color: #ffffff; text-decoration: none">Open</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
`;
