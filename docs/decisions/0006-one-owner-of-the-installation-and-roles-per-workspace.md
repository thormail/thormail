---
type: decision
kit: 2
title: One owner of the installation and roles per workspace
status: active
summary: One owner can do everything; each workspace has its own roles with permissions for each screen, checked by the server.
date: 2026-12-07
deciders: ThorMail maintainers
supersedes:
superseded_by:
tags: security, permissions, roles
---

# 0006. One owner of the installation and roles per workspace

## Context

Older versions had three fixed roles in each workspace: owner, admin and member. The owners and admins of any workspace could also change what all the workspaces share: install adapters, which run with the credentials of every workspace, change the settings of the system and the alerts, and change the list of blocked recipients. A person invited to manage one workspace could reach all of them.

The fixed roles were also too coarse. A team that wants somebody to edit templates and nothing else had no role for it.

## Decision

- **One owner of the installation.** The first user is the owner (`users.is_owner`, unique). The owner can do everything in every workspace, is a member of none, and does not appear in any list, so nobody can change or block them from the dashboard. What all the workspaces share is only for the owner: installing adapters, the settings of the system, the retention, the alerts, the list of blocked recipients, the global templates, and creating or deleting workspaces.
- **Roles per workspace.** A role (`workspace_roles`) is a name and a list of permissions `<screen>.<action>`. The catalogue is in `shared/src/permissions.ts`, used by the server and the dashboard: every screen has `view`, and only the screens that change something have `create`, `edit` or `delete`. The server checks the permissions on every route and reads them from the database in every request. The dashboard hides what the role cannot do, only for comfort.
- **Default roles.** Every workspace starts with Administrator (everything in the workspace), Manager (everything but people and roles) and Member. They can be changed like any role. Their name is translated until somebody gives them another one.
- **No escalation.** Nobody gives, takes away or edits a permission that their own role does not have, and nobody changes their own role. The database keeps each person's role inside their workspace with a composite foreign key.
- **The update keeps what people could do.** The first owner of the first workspace becomes the owner of the installation. Other owners become Administrators of their workspace, admins become Managers and members stay Members.

## Consequences

- The owners and admins of a workspace lose what affected the whole installation. It is a security change, written in the update notes.
- A role can be as narrow as one screen. A new permission in a later version is not given to the existing roles by itself, except to the owner, who always has all of them.
- The owner account is the key of the installation. Losing its password means using the recovery by email, and losing the email means changing the database by hand.
- The dashboard needs `/api/auth/me` to read the role again after a change, because a role can change while a session is open.
