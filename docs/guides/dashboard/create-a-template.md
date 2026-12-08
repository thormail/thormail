---
type: guide
kit: 2
domain: dashboard
title: Create a template
status: active
summary: "Write a message once, with gaps that ThorMail fills in each time it sends it."
owner: ThorMail maintainers
updated: 2026-12-08
audience: people who write the messages
applies_to: templates
paths: dashboard/src/screens/templates/**
tags: templates, dashboard
---

# Create a template

## When to use this

You send the same kind of message many times, such as a welcome or an order that ships, and only some data changes.

## Steps

1. Open **Templates** in the menu and choose **New template**.

![Create a template: step 1](../../images/guides/create-a-template-open.png)

2. Give it a name to find it.
3. Write the subject. Gaps such as `{{order.id}}` are filled with the data of each message.
4. Choose where it is used: only this workspace, or all of them.

![Create a template: step 2](../../images/guides/create-a-template-details.png)

5. Open **Code** and write the message. **Preview** shows it with the example data, on a computer and on a phone.
6. Choose **Save**.

![Create a template: step 5](../../images/guides/create-a-template-code.png)

## After

Your application sends with the ID of the template and the data of each message: see [Write templates](../api/write-templates.md) for the gaps, conditions and lists.
