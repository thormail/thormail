---
type: guide
kit: 2
domain: adapters
title: Connect providers
status: active
summary: Install an adapter, connect your account, and decide who sends what and what happens when one fails.
owner: ThorMail maintainers
updated: 2026-12-07
audience: administrators
applies_to: a new installation, a second provider
paths: worker/src/delivery/policy.ts, backend/src/routing/**, backend/src/adapters/**, dashboard/src/screens/adapters/**, dashboard/src/screens/rules/**
tags: adapters, failover, routing, quota
---

# Connect providers

## When to use this

ThorMail does not deliver messages by itself. It needs at least one adapter, which is the connection with a provider such as an SMTP server or Amazon SES. With two or more, the messages still go out when one fails.

You need a role that can create or change connections, such as the default roles Administrator and Manager. Installing a new adapter from the repository is only for the owner of the installation.

## Steps

### 1. Install the adapter

In **Adapters > Repository**, choose one. ThorMail downloads it and reviews its code before the installation, and shows what it found.

An adapter runs inside ThorMail with full access to it. The review reduces the risk but does not remove it, so install only the ones that you trust. The review says that an adapter is from the ThorMail project when an account of the project published it, or when GitHub Actions of the [official repository](https://github.com/thormail/thormail-ecosystem) did, as its npm provenance proves. These are from the ThorMail project:

| Package | Sends with |
|---|---|
| `thormail-adapter-smtp` | Any SMTP server |
| `thormail-adapter-ses` | Amazon SES |
| `thormail-adapter-resend` | Resend |
| `thormail-adapter-mandrill-email` | Mailchimp Mandrill |
| `thormail-adapter-onesignal` | OneSignal |
| `thormail-adapter-telegram` | Telegram (`type`: `TELEGRAM`) |
| `thormail-adapter-generic-rest` | Any HTTP API (`type`: `REST`) |

Is yours missing? [Write an adapter](write-an-adapter.md).

### 2. Connect your account

In **Adapters > My adapters**, choose **Connect**, pick the adapter, and fill in the data of your account. ThorMail tries the connection before it saves it, if the adapter knows how to do it.

The data is encrypted with `ENCRYPTION_KEY`. You can connect the same adapter up to 5 times in a workspace, for example with two accounts.

### 3. Decide the order

| Setting | What it does |
|---|---|
| **Priority** | The highest goes first, and the others help when it fails. With the same number they share the messages |
| **My plan has a limit each month** | At the limit, the messages go out with the other adapters. ThorMail starts to count again on the day that you choose |
| **Send with this adapter** | When it is off, nothing goes out with it |

The priority is not the only thing that counts. Each adapter has a health from 0 to 100, which falls fast when its messages fail and recovers slowly. The order is the priority multiplied by the health, so an adapter that fails loses its place by itself. A bounce does not lower it, because the problem is the address. When you solve a problem, **Reset health** on its card gives it 100 again and ends its pause.

What happens when a message fails depends on the error:

- **Temporary**, such as a server that does not answer: the next adapter tries at once. If none is left, ThorMail tries again later, with longer waits.
- **Permanent**, such as an address that does not exist: the message ends as failed. Another provider would fail too.

The adapter decides which one it is. The numbers are in [Architecture](../../architecture.md#choosing-an-adapter).

### 4. Receive the notices of the provider

Without this, ThorMail knows that the provider accepted a message, but not if it arrived.

Copy the address for the notices (webhook) from the configuration of the adapter to the panel of your provider. The provider must be able to open the address of your backend from the internet, with HTTPS. If the adapter has a field for the signing secret, fill it in: without it, some adapters accept notices from anybody.

When an address does not exist, it goes to the suppression list and no workspace writes to it again. You can check an address, or take it off, in **Suppression list**.

### 5. Decide which messages go with each one

This is optional. In **Adapters > Routing rules** you can say, for example, that the messages for `example.com` go out with your own SMTP server.

- A rule looks at one field of the message: the recipient, the subject, the type or any other, such as `data.country`. The headers of the request are there too, in lowercase: `headers.x-source`.
- The rules are read from the first one to the last one, and the first one that matches decides.
- With several adapters, each message goes to one of them, and the weights say how many each one gets.
- **A message with a rule goes only to the adapter that the rule chose.** If that adapter fails, ThorMail tries again later with the same one. If all the adapters of the rule are off, the next rule is read.
- A message with `adapterId` skips the rules.
