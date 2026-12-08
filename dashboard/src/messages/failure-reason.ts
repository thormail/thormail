type FailureReason = 'address' | 'full' | 'limit' | 'login' | 'spam' | 'connection' | 'other';

/** The first one that fits wins, so the most exact ones go first. */
const REASONS: [FailureReason, RegExp][] = [
    ['full', /mailbox (is )?full|over ?quota|quota exceeded|5\.2\.2|insufficient storage/i],
    ['spam', /spam|blacklist|blocklist|block(ed)? (by|using)|reputation|dmarc|\bspf\b|dkim|5\.7\.(1|26)\b/i],
    ['limit', /rate.?limit|too many|throttl|\b429\b|sending limit/i],
    ['login', /auth|credential|unauthori[sz]ed|forbidden|api.?key|\b(401|403|535)\b|invalid login|access.?denied/i],
    ['address', /(user|recipient|mailbox|address|account).{0,40}(unknown|not found|not exist|invalid|unavailable|rejected|disabled)|(unknown|invalid|no such|bad) (user|recipient|mailbox|address|to\b)|5\.1\.\d/i],
    ['connection', /ECONN|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|timed? ?out|connection|socket|network|certificate|\b50[234]\b/i]
];

/** The providers explain their errors for experts. This is what it means for everybody else. */
export const findReason = (error: string): FailureReason => REASONS.find(([, pattern]) => pattern.test(error))?.[0] ?? 'other';

export interface Problem {
    message: string;
    count: number;
    last_at: string;
}

/** Different errors with the same meaning go together, with the most common first. */
export function groupProblems(problems: Problem[]): { reason: FailureReason; count: number; lastAt: string; messages: string[] }[] {
    const groups = new Map<FailureReason, { reason: FailureReason; count: number; lastAt: string; messages: string[] }>();
    for (const { message, count, last_at: lastAt } of problems) {
        const reason = findReason(message);
        const group = groups.get(reason) ?? { reason, count: 0, lastAt, messages: [] };
        group.count += count;
        if (lastAt > group.lastAt) group.lastAt = lastAt;
        if (message) group.messages.push(message);
        groups.set(reason, group);
    }
    return [...groups.values()].sort((a, b) => b.count - a.count);
}
