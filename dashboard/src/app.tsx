import { type ComponentType, lazy, type ReactNode, Suspense } from 'react';
import { createBrowserRouter, Navigate, Route, Routes } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { Login } from './screens/auth/login.tsx';
import { useSession } from './services.ts';
import { accessOf } from './session/access.ts';
import { canOpen, menuFor } from './shell/screens.ts';
import { Shell } from './shell/shell.tsx';
import { CrashGuard } from './ui/crash-guard.tsx';

/** The browser gets the code of a screen when somebody opens it. */
const onDemand = (load: () => Promise<ComponentType>) => lazy(async () => ({ default: await load() }));

const Adapters = onDemand(async () => (await import('./screens/adapters/adapters.tsx')).Adapters);
const Developers = onDemand(async () => (await import('./screens/developers/developers.tsx')).Developers);
const ForgotPassword = onDemand(async () => (await import('./screens/auth/forgot-password.tsx')).ForgotPassword);
const Home = onDemand(async () => (await import('./screens/home/home.tsx')).Home);
const Profile = onDemand(async () => (await import('./screens/profile/profile.tsx')).Profile);
const Queue = onDemand(async () => (await import('./screens/queue/queue.tsx')).Queue);
const Repository = onDemand(async () => (await import('./screens/repository/repository.tsx')).Repository);
const Rules = onDemand(async () => (await import('./screens/rules/rules.tsx')).Rules);
const Settings = onDemand(async () => (await import('./screens/settings/settings.tsx')).Settings);
const Suppression = onDemand(async () => (await import('./screens/suppression/suppression.tsx')).Suppression);
const TemplateEditor = onDemand(async () => (await import('./screens/templates/template-editor.tsx')).TemplateEditor);
const Templates = onDemand(async () => (await import('./screens/templates/templates.tsx')).Templates);
const Users = onDemand(async () => (await import('./screens/users/users.tsx')).Users);
const Workers = onDemand(async () => (await import('./screens/workers/workers.tsx')).Workers);

function Screens() {
    const session = useSession();
    if (!session) {
        return (
            <Routes>
                <Route path="/forgot-password" element={<Suspense><ForgotPassword /></Suspense>} />
                {/* The address stays, so the user continues there after the login. */}
                <Route path="*" element={<Login />} />
            </Routes>
        );
    }
    const { id, workspaceId } = session.user;
    const access = accessOf(session.user);
    const screen = (path: string, element: ReactNode) => canOpen(access, path) && <Route path={path} element={element} />;
    const home = menuFor(access)[0]?.path ?? '/profile';
    return (
        // Another workspace or user starts with clean screens.
        <Routes key={`${id}:${workspaceId}`}>
            <Route element={<Shell />}>
                <Route index element={canOpen(access, '/') ? <Home /> : <Navigate to={home} replace />} />
                {screen('/queue', <Queue />)}
                {screen('/workers', <Workers />)}
                {screen('/adapters', <Adapters />)}
                {screen('/adapters/repository', <Repository />)}
                {screen('/adapters/rules', <Rules />)}
                {screen('/templates', <Templates />)}
                {screen('/templates/:id', <TemplateEditor />)}
                {screen('/settings', <Settings />)}
                {screen('/suppression', <Suppression />)}
                {screen('/developers', <Developers />)}
                {screen('/users', <Users />)}
                <Route path="/profile" element={<Profile />} />
                <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
        </Routes>
    );
}

// Only this kind of router can ask before the user leaves a screen with changes.
const router = createBrowserRouter([{ path: '*', element: <CrashGuard><Screens /></CrashGuard> }]);

export const App = () => <RouterProvider router={router} />;
