import { createContext, Script } from 'node:vm';

const MAX_PATTERN_MS = 50;
/** The time of a normal pattern can grow with the square of the text, and a field can be as long as the request. */
const MAX_PATTERN_TEXT = 5_000;

/** The text is the one that the dashboard translates. */
export class SlowPatternError extends Error {
    constructor() {
        super('rule.too_slow');
    }
}

// JavaScript cannot stop a regular expression, but Node.js can stop a script. Only this fixed script runs here.
const sandbox: { expression?: RegExp; text?: string } = createContext(Object.create(null) as object);
const script = new Script('expression.test(text)');

/**
 * Says if the pattern fits the start of the text. Nobody else has an answer meanwhile, so it has a limit of time.
 * @throws {SlowPatternError} If it needs more.
 */
export function testPattern(expression: RegExp, text: string): boolean {
    sandbox.expression = expression;
    sandbox.text = text.slice(0, MAX_PATTERN_TEXT);
    try {
        return script.runInContext(sandbox, { timeout: MAX_PATTERN_MS }) as boolean;
    } catch (error) {
        throw (error as NodeJS.ErrnoException).code === 'ERR_SCRIPT_EXECUTION_TIMEOUT' ? new SlowPatternError() : error;
    } finally {
        sandbox.expression = undefined;
        sandbox.text = undefined;
    }
}
