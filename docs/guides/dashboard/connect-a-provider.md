---
type: guide
kit: 2
domain: dashboard
title: Connect a provider
status: active
summary: "Connect the account of a provider, such as an SMTP server, so ThorMail can send through it."
owner: ThorMail maintainers
updated: 2026-12-08
audience: administrators
applies_to: adapters of a workspace
paths: dashboard/src/screens/adapters/**
tags: adapters, providers, dashboard
---

# Connect a provider

## When to use this

You installed an adapter and want ThorMail to send with your account of that provider. You need the data of the account: for SMTP, the server, the port, the user and the password.

## Steps

1. Open **Adapters** in the menu and choose **Connect**.

![Connect a provider: step 1](../../images/guides/connect-a-provider-open.png)

2. Choose the adapter of your provider. Do not see it? Install it first from **Repository**, or [write your own](../adapters/write-an-adapter.md).

![Connect a provider: step 2](../../images/guides/connect-a-provider-choose.png)

3. Write the data that your provider gives you, and a name for the connection if the adapter asks for one. Choose **Next** (4).

![Connect a provider: step 3](../../images/guides/connect-a-provider-account.png)

5. If the adapter has a part for the messages, write who they come from, and choose **Next** (6). In the last part, choose the priority and, if your plan has one, the limit of each month. Then choose **Try and connect**: ThorMail tries the account before it saves it.

![Connect a provider: step 5](../../images/guides/connect-a-provider-messages.png)

## After

The connection appears in **Adapters** with its health. With more than one, the one with the highest priority goes first, and the others help when it fails: see [Connect providers](../adapters/connect-providers.md).
