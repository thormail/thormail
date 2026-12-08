type TemplateData = Record<string, unknown>;

type Block = 'each' | 'if';
type Node =
    | { type: 'text'; text: string }
    | { type: 'variable'; path: string }
    | { type: Block; path: string; tag: string; children: Node[] };
type BlockNode = Extract<Node, { type: Block }>;

const TAG = /\{\{(?:#(each|if)\s+([\w.@]+)\s*|\/(each|if)|\s*([\w.@]+)\s*)\}\}/g;

// The template and the data come from the caller, and nested loops multiply each other.
// Without limits, one small message could stop the process.
const MAX_DEPTH = 20;
const MAX_STEPS = 1_000_000;
const MAX_OUTPUT_LENGTH = 10_000_000;

/** A block that is never closed, or a closing tag without a block, stays as plain text. */
function parse(template: string): Node[] {
    const root: Node[] = [];
    const open: BlockNode[] = [];
    const siblings = () => open.at(-1)?.children ?? root;
    let position = 0;

    for (const match of template.matchAll(TAG)) {
        const [tag, opened, blockPath, closed, variable] = match;
        if (match.index > position) siblings().push({ type: 'text', text: template.slice(position, match.index) });
        position = match.index + tag.length;

        if (variable !== undefined) {
            siblings().push({ type: 'variable', path: variable });
        } else if (opened !== undefined && blockPath !== undefined) {
            if (open.length >= MAX_DEPTH) throw new Error(`The template has more than ${MAX_DEPTH} blocks inside each other`);
            open.push({ type: opened as Block, path: blockPath, tag, children: [] });
        } else if (open.at(-1)?.type === closed) {
            const block = open.pop()!;
            siblings().push(block);
        } else {
            siblings().push({ type: 'text', text: tag });
        }
    }
    siblings().push({ type: 'text', text: template.slice(position) });

    while (open.length > 0) {
        const block = open.pop()!;
        const target = siblings();
        target.push({ type: 'text', text: block.tag });
        for (const child of block.children) target.push(child);
    }
    return root;
}

/** The variables of a loop, and the ones outside it. */
interface Scope {
    values: object;
    parent?: Scope;
}

/** Only own properties, so a template cannot read things like `constructor`. */
const hasOwn = (value: unknown, key: string): value is TemplateData =>
    value !== undefined && value !== null && Object.hasOwn(value, key);

function getValue(scope: Scope, path: string): unknown {
    const [first = '', ...rest] = path.split('.');
    let owner: Scope | undefined = scope;
    while (owner && !hasOwn(owner.values, first)) owner = owner.parent;

    let value: unknown = owner?.values;
    for (const key of [first, ...rest]) {
        if (!hasOwn(value, key)) return undefined;
        value = value[key];
    }
    return value;
}

class Renderer {
    readonly #output: string[] = [];
    #length = 0;
    #steps = 0;

    get result(): string {
        return this.#output.join('');
    }

    render(nodes: Node[], scope: Scope): void {
        for (const node of nodes) {
            this.#countStep();
            if (node.type === 'text') {
                this.#write(node.text);
                continue;
            }
            const value = getValue(scope, node.path);
            if (node.type === 'variable') this.#write(value === undefined || value === null ? '' : String(value));
            else if (node.type === 'each') this.#repeat(node.children, value, scope);
            else if (value) this.render(node.children, scope);
        }
    }

    #repeat(children: Node[], list: unknown, parent: Scope): void {
        if (!Array.isArray(list)) return;
        for (const [index, item] of list.entries()) {
            this.#countStep(); // A loop without content is also work.
            const itemScope = { values: typeof item === 'object' && item !== null ? item : { '@item': item }, parent };
            this.render(children, { values: { '@index': index }, parent: itemScope });
        }
    }

    #countStep(): void {
        if (++this.#steps > MAX_STEPS) throw new Error('The template repeats too many times');
    }

    #write(text: string): void {
        this.#length += text.length;
        if (this.#length > MAX_OUTPUT_LENGTH) throw new Error('The template gives a result that is too long');
        this.#output.push(text);
    }
}

/**
 * Fills in `{{ name }}`, `{{ user.name }}`, `{{#each items}}...{{/each}}` and `{{#if name}}...{{/if}}`.
 * The values are inserted as they are: they are not escaped as HTML and never read as a template.
 * Without data the template is returned unchanged.
 * @throws If the template has too many nested blocks, or its result is too long.
 */
export function renderTemplate(template: string, data: TemplateData | undefined): string {
    if (!data || Object.keys(data).length === 0) return template;
    const renderer = new Renderer();
    renderer.render(parse(template), { values: data });
    return renderer.result;
}

/** Names such as `__proto__` are only names here. */
const createRecord = (): TemplateData => Object.create(null) as TemplateData;

function addExample(target: TemplateData, path: string, value: unknown): void {
    const names = path.split('.');
    const last = names.pop() ?? '';
    let owner = target;
    for (const name of names) {
        if (Array.isArray(owner[name])) return; // The list already has its example.
        // A path that goes deeper explains better what the variable is.
        if (typeof owner[name] !== 'object') owner[name] = createRecord();
        owner = owner[name] as TemplateData;
    }
    // A condition only knows that the value exists, and the variable itself knows more.
    if (owner[last] === undefined || owner[last] === true) owner[last] = value;
}

function collectExamples(nodes: Node[], target: TemplateData): void {
    for (const node of nodes) {
        if (node.type === 'text') continue;
        const isFromLoop = node.path.startsWith('@');
        if (node.type === 'variable') {
            if (!isFromLoop) addExample(target, node.path, node.path.split('.').at(-1));
        } else if (node.type === 'if') {
            if (!isFromLoop) addExample(target, node.path, true);
            collectExamples(node.children, target);
        } else if (!isFromLoop) {
            const item = createRecord();
            collectExamples(node.children, item);
            const example = Object.keys(item).length > 0 ? item : '1';
            addExample(target, node.path, [example, example]);
        }
    }
}

/**
 * Data that fills every part of a template, so it can be seen before it has real data. Each variable has its name as value.
 * @throws If the template has too many nested blocks.
 */
export function createExampleData(template: string): TemplateData {
    const data = createRecord();
    collectExamples(parse(template), data);
    return data;
}
