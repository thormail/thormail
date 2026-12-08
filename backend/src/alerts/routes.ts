import { isChannelName } from '@thormail/shared/alert-settings';
import { isObject } from '@thormail/shared/json';
import { Router } from 'express';
import { readObject } from '../http/body.ts';
import { HttpError } from '../http/errors.ts';
import { requireOwner } from '../http/roles.ts';
import { hideSecrets } from './alert-secrets.ts';
import type { Alerts } from './alerts.ts';

export function createAlertRoutes(alerts: Alerts): Router {
    const router = Router();
    router.use(requireOwner);

    router.get('/config', async (_request, response) => {
        response.json(hideSecrets(await alerts.readSettings()));
    });
    router.put('/config', async (request, response) => {
        const body = readObject(request.body);
        const changes = [body.channels, body.triggers, body.global].filter(part => part !== undefined);
        if (changes.length === 0 || !changes.every(isObject)) throw new HttpError(400, 'Invalid configuration structure');
        await alerts.changeSettings(body);
        response.json({ success: true });
    });
    /** Sends a test with settings that may not be saved yet. */
    router.post('/test', async (request, response) => {
        const { channel, config } = readObject(request.body);
        if (!isChannelName(channel) || !isObject(config)) throw new HttpError(400, 'Channel and config are required');
        try {
            await alerts.test(channel, config);
        } catch (error) {
            if (error instanceof HttpError) throw error;
            throw new HttpError(400, 'alerts.not_sent', { reason: (error as Error).message });
        }
        response.json({ success: true, message: 'Test notification sent successfully' });
    });
    return router;
}
