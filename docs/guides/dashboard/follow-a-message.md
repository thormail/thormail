---
type: guide
kit: 2
domain: dashboard
title: Follow a message
status: active
summary: "Find a message in the sending queue and see everything that happened to it."
owner: ThorMail maintainers
updated: 2026-12-08
audience: everyone who uses the dashboard
applies_to: sending queue
paths: dashboard/src/screens/queue/**
tags: queue, messages, dashboard
---

# Follow a message

## When to use this

Someone did not get a message, or you want to know which provider sent it and when.

## Steps

1. Open **Sending queue** in the menu. The tiles say how many messages are in each status; choose one to see only those.
2. Find the message by its address, words of its subject or its ID.
3. Choose the message.

![Follow a message: step 1](../../images/guides/follow-a-message-queue.png)

4. Its history shows each step, with the adapter that tried it, the time and the answer of the provider.

![Follow a message: step 4](../../images/guides/follow-a-message-message.png)

## After

A message that failed says why. When many fail, see [Watch and solve problems](../watch-and-solve-problems.md).
