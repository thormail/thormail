/**
 * JavaScript runs a regular expression without a time limit, so a pattern that can try a text in many ways stops the whole
 * process for minutes with one message. This refuses the patterns whose time doubles with each character. The ones that stay
 * can still be slow with a very long text, so who runs them also limits the text.
 * Allowed: no repeated group has a repetition or alternatives inside, and there are no back-references.
 * @returns The reason when the pattern is not safe.
 */
export function findPatternRisk(pattern: string): 'nested_repetition' | 'back_reference' | undefined {
    /** For each open group: if it has a repetition or alternatives inside. */
    const groups: boolean[] = [];
    /** Only right after a group closes: if that group had them. */
    let closedGroupIsRisky: boolean | undefined;
    const markOpenGroup = () => { if (groups.length > 0) groups[groups.length - 1] = true; };

    for (let index = 0; index < pattern.length; index++) {
        const char = pattern[index] ?? '';
        const afterGroup = closedGroupIsRisky;
        closedGroupIsRisky = undefined;
        if (char === '\\') {
            if (/[1-9k]/.test(pattern[index + 1] ?? '')) return 'back_reference';
            index++;
        } else if (char === '[') {
            // A class is one character, whatever it has inside.
            index++;
            while (index < pattern.length && pattern[index] !== ']') index += pattern[index] === '\\' ? 2 : 1;
        } else if (char === '(') {
            groups.push(false);
        } else if (char === ')') {
            closedGroupIsRisky = groups.pop() ?? false;
        } else if (char === '|') {
            markOpenGroup();
        } else if (char === '*' || char === '+' || char === '{') {
            if (afterGroup) return 'nested_repetition';
            markOpenGroup();
        }
    }
    return undefined;
}
