---
type: decision
kit: 2
title: Use TypeScript everywhere
status: active
summary: All the code is strict TypeScript. Node.js runs the backend and the worker from source, without a build step.
date: 2026-12-07
deciders: ThorMail maintainers
supersedes:
superseded_by:
tags: typescript, tooling
---

# 0001. Use TypeScript everywhere

## Context

ThorMail was written in JavaScript. The backend and the worker had copies of the same code, and nothing checked the shape of a job, a configuration or an adapter. The code is being reorganized before it becomes open source, so the cost of changing the language is low now and high later.

## Decision

- All the code is TypeScript in strict mode, tests included.
- Node.js 24 runs the `.ts` files of `backend`, `worker` and `shared` directly. It removes the types and does not check them, so `npm run typecheck` is a separate command and part of the tests.
- The code that the backend and the worker share is in `shared`, a local package without dependencies of its own.
- `frontend` moves to TypeScript in its own refactor, which is the last one.

## Consequences

- There is no compiled output to publish or to keep in step with the source. Error messages show the real lines.
- Only syntax that can be removed is allowed: no `enum`, no `namespace` and no constructor parameter properties. The compiler option `erasableSyntaxOnly` enforces it.
- Imports between local files include the `.ts` extension.
- Node.js does not remove types inside `node_modules`. Adapters are npm packages, so they are still published as JavaScript.
