---
type: decision
kit: 2
title: Write the dashboard again in React
status: active
summary: The Vue and Nuxt dashboard is replaced by a new one in React and TypeScript, written from zero with the same visual style.
date: 2026-12-07
deciders: ThorMail maintainers
supersedes:
superseded_by:
tags: frontend, react, design
---

# 0003. Write the dashboard again in React

## Context

The dashboard is a Nuxt 3 application in JavaScript, without tests. It has about 28,000 lines in Vue files, and several screens have more than 800. It needs a large refactor and a redesign in any case, and all the code of the project is moving to TypeScript.

## Decision

- The dashboard is written again in React and strict TypeScript, after the backend refactor.
- The visual style stays, and every screen is redesigned. A new screen covers what the old one is for, or more. Neither the old logic nor the old layout is copied.
- The interface is made of small reusable components with shared design tokens (atomic design).
- Every screen works on a phone.

## Consequences

- The current dashboard gets no changes until it is replaced.
- The endpoints that only the dashboard uses can change together with it. The public API and the webhooks cannot.
- The Vue application is removed when the new one covers all its functions. There is never a release with both.
