import { type Request, Router } from 'express';
import { readObject, readText } from '../http/body.ts';
import { HttpError } from '../http/errors.ts';
import { requireOwner, requirePermission, workspaceSession } from '../http/roles.ts';
import type { AdapterInstaller, Analysis } from './installer.ts';
import type { CatalogueEntry, NpmClient } from './npm-client.ts';

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 250;

function readPositive(value: unknown, defaultValue: number, max = Number.MAX_SAFE_INTEGER): number {
    const number = Number(value);
    return value !== undefined && Number.isInteger(number) && number >= 0 ? Math.min(number, max) : defaultValue;
}

const matches = (entry: CatalogueEntry, text: string) =>
    [entry.name, entry.description, ...entry.keywords].some(value => value.toLowerCase().includes(text));

/** The dashboard sends `tempPath` back when the user accepts the report. */
const toReport = ({ approval, version, installedVersion, checks, score }: Analysis) => ({
    tempPath: approval, oldVersion: installedVersion, newVersion: version, finalScore: score, auditLog: checks
});

/** The adapters of the whole installation. Everybody can see them, and owners and admins can change them. */
export function createAdapterRoutes({ installer, npm }: { installer: AdapterInstaller; npm: NpmClient }): Router {
    const router = Router();

    // An adapter runs in every worker with the credentials of every workspace, so only an installation admin installs one.
    const readPackageName = (request: Request) => {
        const packageName = readText(readObject(request.body), 'packageName');
        if (!packageName) throw new HttpError(400, 'modules.package_name_required');
        return packageName;
    };

    router.get('/search', requirePermission('repository.view'), async (request, response) => {
        const text = String(request.query.q ?? '').trim().toLowerCase();
        const page = readPositive(request.query.page, 0);
        const size = readPositive(request.query.size, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE);
        const [catalogue, installed] = await Promise.all([npm.catalogue(), installer.installed()]);
        const versions = new Map(installed.map(({ packageName, version }) => [packageName, version]));
        const found = catalogue.filter(entry => matches(entry, text));
        response.json({
            success: true,
            results: found.slice(page * size, (page + 1) * size).map(entry => ({
                ...entry, installed: versions.has(entry.name), installedVersion: versions.get(entry.name)
            })),
            page, size, total: found.length
        });
    });

    router.get('/details/:packageName', requirePermission('repository.view'), async (request, response) => {
        const [published, installed] = await Promise.all([npm.find(String(request.params.packageName)), installer.installed()]);
        const current = installed.find(({ packageName }) => packageName === published.name);
        response.json({
            success: true,
            module: {
                ...published, installed: current !== undefined, installedVersion: current?.version,
                healthStatus: current?.healthStatus, status: current?.status
            }
        });
    });

    router.get('/installed', requirePermission('repository.view'), async (_request, response) => {
        // The list must work without the npm registry.
        const [installed, catalogue] = await Promise.all([installer.installed(), npm.catalogue().catch(() => [])]);
        response.json({
            success: true,
            modules: installed.map(adapter => {
                const published = catalogue.find(({ name }) => name === adapter.packageName);
                return {
                    ...adapter,
                    author: adapter.metadata.author ?? 'Unknown',
                    isVerified: published?.isVerified ?? false,
                    latestVersion: published?.version,
                    updateAvailable: published !== undefined && published.version !== adapter.version
                };
            })
        });
    });

    router.post('/analyze', requireOwner, async (request, response) => {
        const version = readText(readObject(request.body), 'version');
        response.json({ success: true, analysis: toReport(await installer.analyze(readPackageName(request), version)) });
    });

    router.post('/install-final', requireOwner, async (request, response) => {
        const approval = readText(readObject(request.body), 'tempPath');
        if (!approval) throw new HttpError(400, 'modules.not_analyzed');
        const { userId } = workspaceSession(request);
        response.json({ success: true, ...await installer.install({ packageName: readPackageName(request), approval, userId }) });
    });

    router.delete('/uninstall/:packageName', requireOwner, async (request, response) => {
        const packageName = String(request.params.packageName);
        const { deletedConfigurations } = await installer.uninstall(packageName);
        response.json({
            success: true, packageName,
            log: [`${packageName} was uninstalled`, `Configurations deleted: ${deletedConfigurations}`]
        });
    });

    return router;
}
