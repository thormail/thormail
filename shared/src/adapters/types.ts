/** Every adapter package starts with it, so the Repository can find them in npm. */
export const PACKAGE_PREFIX = 'thormail-adapter-';

/** The adapter interface. Its contract is in docs/contracts/adapters/adapter.md. */

export interface AdapterMetadata {
    name: string;
    description?: string;
    /** Type of message it sends. Without it, the adapter sends email. */
    type?: string;
    icon?: string;
    group?: string;
}

export interface AdapterField {
    name: string;
    label: string;
    type: string;
    required?: boolean;
    options?: unknown[];
    placeholder?: string;
    hint?: string;
    group?: string;
    defaultValue?: unknown;
}

export interface AdapterMessage {
    to: string;
    subject: string | undefined;
    body: string | undefined;
    data: Record<string, unknown>;
    idempotencyKey: string;
}

export interface SendResult {
    success: boolean;
    /** Message ID of the provider. */
    id?: string;
    error?: string;
    isTemporary?: boolean;
    /** Seconds to stop using the adapter. */
    pauseDuration?: number;
}

export interface WebhookResult {
    messageId?: string;
    status: string;
}

export interface Adapter {
    sendMail(message: AdapterMessage): Promise<SendResult>;
    validateConfig?(): Promise<{ success: boolean; message?: string; canValidate?: boolean }>;
    /** @param rawBody The bytes that the provider sent, to verify its signature. In Node.js it is a `Buffer`. */
    webhook?(event: unknown, headers: Record<string, unknown>, rawBody: Uint8Array): Promise<WebhookResult | WebhookResult[] | null>;
    healthCheck?(): Promise<string | null>;
}

export interface AdapterClass {
    new (config: Record<string, unknown>): Adapter;
    getMetadata(): AdapterMetadata;
    getConfigSchema(): AdapterField[];
}
