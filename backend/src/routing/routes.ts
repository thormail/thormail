import { isObject, type JsonObject } from '@thormail/shared/json';
import { type Request, Router } from 'express';
import { UUID } from '@thormail/shared/uuid';
import type { Counters } from '../auth/counters.ts';
import { limitAttempts } from '../auth/limit-attempts.ts';
import { MAX_INTEGER, readInteger, readObject, readRequiredText } from '../http/body.ts';
import { HttpError } from '../http/errors.ts';
import { requirePermission, workspaceSession } from '../http/roles.ts';
import { SlowPatternError } from './patterns.ts';
import type { RuleSettings, RuleStore } from './rule-store.ts';
import { createMatcher, type Matcher, readField, type WeightedAdapter } from './rules.ts';

const MAX_PATTERN_LENGTH = 1000;

function readMatcher(body: JsonObject): { fieldPath: string; type: string; value: string; matches: Matcher } {
    const type = readRequiredText(body, 'match_type');
    const value = readRequiredText(body, 'match_value', MAX_PATTERN_LENGTH);
    try {
        return { fieldPath: readRequiredText(body, 'field_path'), type, value, matches: createMatcher(type, value) };
    } catch (error) {
        throw error instanceof HttpError ? error : new HttpError(400, (error as Error).message);
    }
}

function readAdapters({ adapters }: JsonObject): WeightedAdapter[] {
    if (!Array.isArray(adapters) || adapters.length === 0) throw new HttpError(400, 'At least one adapter is required');
    return adapters.map((item: unknown) => {
        if (!isObject(item)) throw new HttpError(400, 'Invalid adapter format');
        return { adapter: readRequiredText(item, 'adapter'), priority: readInteger(item, 'priority', { defaultValue: 0, min: 0, max: MAX_INTEGER }) };
    });
}

function readRule(body: JsonObject): RuleSettings {
    const { fieldPath, type, value } = readMatcher(body);
    return {
        name: readRequiredText(body, 'name'),
        is_active: body.is_active !== false,
        priority: readInteger(body, 'priority', { defaultValue: 0, min: -MAX_INTEGER, max: MAX_INTEGER }),
        field_path: fieldPath,
        match_type: type,
        match_value: value,
        adapters: readAdapters(body)
    };
}

function readId({ params: { id } }: Request): string {
    if (typeof id !== 'string' || !UUID.test(id)) throw new HttpError(404, 'Rule not found');
    return id;
}

/** Everybody in the workspace can read the rules. Owners and admins change them. */
export function createRuleRoutes({ rules, counters }: { rules: RuleStore; counters: Counters }): Router {
    const router = Router();

    router.get('/', requirePermission('rules.view'), async (request, response) => {
        const list = await rules.list(workspaceSession(request).workspaceId);
        response.json({ rules: list, total: list.length });
    });
    router.get('/:id', requirePermission('rules.view'), async (request, response) => {
        response.json(await rules.find(workspaceSession(request).workspaceId, readId(request)));
    });
    router.post('/', requirePermission('rules.create'), async (request, response) => {
        response.status(201).json(await rules.create(workspaceSession(request).workspaceId, readRule(readObject(request.body))));
    });
    /** Tries a condition with an example, without saving anything. */
    router.post('/test', requirePermission('rules.view'), limitAttempts(counters, 'try-rule', 30), (request, response) => {
        const body = readObject(request.body);
        const { fieldPath, type, value, matches } = readMatcher(body);
        const field = readField(body.sample_payload, fieldPath) ?? null;
        if (field === null) {
            response.json({ matches: false, reason: `Field '${fieldPath}' not found in payload`, field_value: null });
            return;
        }
        try {
            response.json({ matches: matches(String(field)), field_value: field, match_type: type, match_value: value });
        } catch (error) {
            throw error instanceof SlowPatternError ? new HttpError(400, error.message) : error;
        }
    });
    /** All the rules, with the one that decides first at the beginning. */
    router.put('/order', requirePermission('rules.edit'), async (request, response) => {
        const { ids } = readObject(request.body);
        if (!Array.isArray(ids) || !ids.every(id => typeof id === 'string' && UUID.test(id)) || new Set(ids).size !== ids.length) {
            throw new HttpError(400, '"ids" must be a list of different rules');
        }
        await rules.reorder(workspaceSession(request).workspaceId, ids);
        response.json({ success: true });
    });
    /** The fields that are missing do not change. */
    router.put('/:id', requirePermission('rules.edit'), async (request, response) => {
        const { workspaceId } = workspaceSession(request);
        const current = await rules.find(workspaceId, readId(request));
        response.json(await rules.replace(workspaceId, current, readRule({ ...current, ...readObject(request.body) })));
    });
    router.delete('/:id', requirePermission('rules.delete'), async (request, response) => {
        const id = readId(request);
        await rules.delete(workspaceSession(request).workspaceId, id);
        response.json({ success: true, id });
    });
    return router;
}
