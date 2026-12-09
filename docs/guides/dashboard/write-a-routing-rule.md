---
type: guide
kit: 2
domain: dashboard
title: Write a routing rule
status: active
summary: "Choose which adapter sends some messages, such as the ones for one domain."
owner: ThorMail maintainers
updated: 2026-12-08
audience: administrators
applies_to: routing rules
paths: dashboard/src/screens/rules/**
tags: rules, adapters, dashboard
---

# Write a routing rule

## When to use this

Some messages must go through one provider: for example, every message for `gmail.com`, or the ones with some words in the subject.

## Steps

1. Open **Routing rules** in the menu and choose **New rule**.

![Write a routing rule: step 1](../../images/guides/write-a-routing-rule-open.png)

2. Choose which messages: a domain, one person, words of the subject, or other data.
3. Write the value, such as the domain.
4. Choose the adapters that send them. Then try the rule with an example, and choose **Save**.

![Write a routing rule: step 2](../../images/guides/write-a-routing-rule-form.png)

## After

The list shows each rule as a sentence. The first rule that matches a message decides; you can order them and turn them off. A message that no rule matches goes by the priority of the adapters.

A pattern (regex) reads only the first 5,000 characters of the data. To find words in a long text, such as the body, use a rule that looks for those words. A pattern that takes too long is ignored, and the next rule decides: try it with a long example before you save it.
