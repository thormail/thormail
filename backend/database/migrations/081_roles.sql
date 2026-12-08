-- One owner manages the whole installation, and each workspace has its own roles.
--
-- The owner can do everything in every workspace, and is not a member of any: nobody sees or changes them in the
-- dashboard. A role says what its people can see, create, change and delete on each screen. Every workspace starts with
-- three that keep what each role of the older versions could do: admin (the old owner), manager (the old admin) and member.

ALTER TABLE users ADD COLUMN is_owner boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX idx_users_one_owner ON users ((true)) WHERE is_owner;

-- The person who installed ThorMail: the first owner of the first workspace. An installation must always have an owner,
-- so without one it is the first owner of another workspace, then an admin, then any user. An active person goes first,
-- and the owner is active: nobody can block them.
UPDATE users SET is_owner = true, status = 'active'
WHERE id = (
    SELECT candidate.id
    FROM users AS candidate
    LEFT JOIN workspace_members AS member ON member.user_id = candidate.id
    LEFT JOIN workspaces ON workspaces.id = member.workspace_id
    ORDER BY candidate.status = 'active' DESC,
             CASE member.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END,
             workspaces.created_at NULLS LAST, workspaces.id NULLS LAST, member.joined_at NULLS LAST, candidate.created_at, candidate.id
    LIMIT 1
);

-- Somebody in no workspace was suspended until somebody added them again. Now that has its own status, so that a block
-- made on purpose is never undone by adding the person to a workspace.
ALTER TABLE users DROP CONSTRAINT users_status_check;
ALTER TABLE users ADD CONSTRAINT users_status_check CHECK (status IN ('active', 'suspended', 'inactive'));
UPDATE users SET status = 'inactive'
WHERE status = 'suspended' AND NOT is_owner AND NOT EXISTS (SELECT 1 FROM workspace_members WHERE user_id = users.id);

CREATE TABLE workspace_roles (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    -- A default role has its name in the language of each user until somebody gives it another one.
    preset text CHECK (preset IN ('admin', 'manager', 'member')),
    name text CHECK (preset IS NOT NULL OR length(name) BETWEEN 1 AND 100),
    permissions text[] NOT NULL DEFAULT '{}',
    created_at timestamptz NOT NULL DEFAULT NOW(),
    UNIQUE (workspace_id, preset),
    UNIQUE (workspace_id, name),
    -- For the key of workspace_members: a person can only have a role of the same workspace.
    UNIQUE (workspace_id, id)
);

INSERT INTO workspace_roles (workspace_id, preset, permissions)
SELECT workspaces.id, preset.name, preset.permissions
FROM workspaces, (VALUES
    ('admin', ARRAY['home.view', 'queue.view', 'queue.edit', 'queue.delete', 'workers.view', 'adapters.view', 'adapters.create', 'adapters.edit', 'adapters.delete', 'repository.view', 'rules.view', 'rules.create', 'rules.edit', 'rules.delete', 'templates.view', 'templates.create', 'templates.edit', 'templates.delete', 'users.view', 'users.create', 'users.edit', 'users.delete', 'roles.view', 'roles.create', 'roles.edit', 'roles.delete', 'settings.view', 'settings.edit', 'suppression.view', 'developers.view']),
    ('manager', ARRAY['home.view', 'queue.view', 'queue.edit', 'queue.delete', 'workers.view', 'adapters.view', 'adapters.create', 'adapters.edit', 'adapters.delete', 'repository.view', 'rules.view', 'rules.create', 'rules.edit', 'rules.delete', 'templates.view', 'templates.create', 'templates.edit', 'templates.delete', 'settings.view', 'settings.edit', 'suppression.view', 'developers.view']),
    ('member', ARRAY['home.view', 'queue.view', 'queue.edit', 'workers.view', 'developers.view'])
) AS preset(name, permissions);

-- The owner can already do everything everywhere.
DELETE FROM workspace_members WHERE user_id IN (SELECT id FROM users WHERE is_owner);

ALTER TABLE workspace_members ADD COLUMN role_id uuid;
UPDATE workspace_members AS member SET role_id = role.id
FROM workspace_roles AS role
WHERE role.workspace_id = member.workspace_id
  AND role.preset = CASE member.role WHEN 'owner' THEN 'admin' WHEN 'admin' THEN 'manager' ELSE 'member' END;
ALTER TABLE workspace_members ALTER COLUMN role_id SET NOT NULL,
    ADD FOREIGN KEY (workspace_id, role_id) REFERENCES workspace_roles (workspace_id, id);
ALTER TABLE workspace_members DROP COLUMN role;
CREATE INDEX idx_workspace_members_role ON workspace_members (role_id);
