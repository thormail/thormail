const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Makes a text safe inside HTML. */
export const escapeHtml = (text: string) => text.replace(/[&<>"']/g, character => ENTITIES[character]!);
