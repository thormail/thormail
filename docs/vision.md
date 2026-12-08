---
type: vision
kit: 2
title: Vision
status: active
summary: A self-hosted, open source relay that queues messages and delivers them through the providers you choose.
owner: ThorMail maintainers
updated: 2026-12-08
audience: users, contributors, maintainers
tags: product, scope
---

# Vision

## The problem

Applications usually send their messages (emails, SMS, WhatsApp or push messages, or data for other systems) by calling one provider directly. That creates four problems:

- **One point of failure.** When the provider is down, the application stops sending.
- **Lock-in.** Changing provider means changing and testing application code.
- **Limits.** Rate limits and monthly quotas have to be handled in every application.
- **Low visibility.** It is hard to know which messages are waiting, which failed and why.

## Who it is for

- Developers who want one HTTP API for transactional messages and do not want to write retries and failover themselves.
- Teams that use more than one provider, for reliability or cost.
- Organizations that must keep message data on their own servers.

Running ThorMail needs basic knowledge of Docker, networking and PostgreSQL.

## What it is

ThorMail is a **message delivery relay**. An application sends a message to the ThorMail API. ThorMail stores it in a queue, and workers deliver it through one of the configured adapters.

- **Adapters** connect ThorMail to a provider of any channel: email, SMS, WhatsApp, push, data or IoT. Each adapter says what kind of message it sends. They are npm packages in an [open ecosystem](https://github.com/thormail/thormail-ecosystem), so anyone can write and publish one.
- **Failover and balancing** choose the adapter for each message from its priority and its recent health.
- **Workspaces** separate the API keys, adapters, rules and queue of each project or client. A template is global, for all of them, or belongs to one workspace. The suppression list is shared.
- **A dashboard** shows the queue, the workers and the health of each adapter, and manages the configuration.

It is open source and fully self-hosted. There is no paid version, and no license keys, plans or limits on workers, adapters or workspaces.

## What it is not

- **Not a mail server.** It does not deliver to the recipient's mailbox. A provider or an SMTP server does that.
- **Not a spam tool.** Users must follow the law (such as CAN-SPAM and GDPR) and the terms of their providers.
- **Not a marketing suite.** It has templates, but no contact lists or campaign management.
- **Not a service or a business.** The project sells nothing: no cloud version, paid support or service level agreement. You run it on your own servers.

## What success looks like

- A new user goes from a clean checkout to a first delivered message by following the README only.
- When one provider fails, messages go out through another one with no change in the application.
- A developer can write, test and publish an adapter using only the docs in this repository.
- The docs describe what the code does. A difference between them is a bug.
