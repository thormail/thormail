const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 } as const;

export type LogLevel = keyof typeof LEVELS;
type LogFields = Record<string, unknown>;

export interface Logger {
    debug(message: string, fields?: LogFields): void;
    info(message: string, fields?: LogFields): void;
    warn(message: string, fields?: LogFields): void;
    error(message: string, fields?: LogFields): void;
}

const SECRET_NAME = /pass(word)?$|secret|token|authorization|cookie|credential|api_?key|encryption_?key/i;

function replaceUnsafe(key: string, value: unknown): unknown {
    if (key && SECRET_NAME.test(key)) return '[redacted]';
    if (typeof value === 'bigint') return value.toString();
    if (value instanceof Error) {
        return {
            name: value.name,
            message: value.message,
            stack: value.stack,
            ...('code' in value && { code: value.code }),
            ...(value.cause !== undefined && { cause: value.cause })
        };
    }
    return value;
}

export function isLogLevel(value: string): value is LogLevel {
    return Object.hasOwn(LEVELS, value);
}

/**
 * Writes one JSON object per line. Fields whose name looks like a secret are never written.
 * Pass errors in the `error` field to keep their stack.
 */
export function createLogger({ service, level = 'info', write = line => { process.stdout.write(line); } }: {
    service: string;
    level?: LogLevel;
    write?: (line: string) => void;
}): Logger {
    const log = (entryLevel: LogLevel, message: string, fields?: LogFields) => {
        if (LEVELS[entryLevel] < LEVELS[level]) return;
        const entry = { ...fields, time: new Date().toISOString(), level: entryLevel, service, message };
        write(`${JSON.stringify(entry, replaceUnsafe)}\n`);
    };
    return {
        debug: (message, fields) => log('debug', message, fields),
        info: (message, fields) => log('info', message, fields),
        warn: (message, fields) => log('warn', message, fields),
        error: (message, fields) => log('error', message, fields)
    };
}
