---
type: guide
kit: 2
domain: api
title: Write templates
status: active
summary: "Messages with gaps: variables, conditions and lists, and how to use a saved template from your application."
owner: ThorMail maintainers
updated: 2026-12-07
audience: developers, people who write the messages
applies_to: templates and messages with data
paths: shared/src/templates.ts, backend/src/templates/**, dashboard/src/screens/templates/**
tags: templates, variables
---

# Write templates

## When to use this

You want to write a message once and fill in the name, the order or the list of products each time that you send it.

The same syntax works in the subject and the body of a saved template, and in the `subject` and `body` of a request.

## Steps

### 1. Create it

In **Templates**, choose **New template**. The editor shows the result while you write, with example data.

### 2. Leave the gaps

| Write | Result |
|---|---|
| `{{name}}` | The value of `name`. Nothing if it is missing |
| `{{order.address.city}}` | A value inside others |
| `{{#if discount}}...{{/if}}` | Only if `discount` has a value. `0`, `false`, an empty text and a missing value do not count. An empty list does |
| `{{#each items}}...{{/each}}` | Once for each element of a list |
| `{{@item}}` | Inside a list of texts or numbers, the element |
| `{{@index}}` | Inside a list, the position, from 0 |

Inside a list, the names are first looked for in the element and then outside it. Blocks can be inside other blocks, up to 20 levels.

```html
<p>Hello, {{name}}</p>
<ul>
  {{#each items}}<li>{{title}}: {{price}} {{currency}}</li>{{/each}}
</ul>
{{#if discount}}<p>You saved {{discount}}.</p>{{/if}}
```

```json
{
  "name": "Ana",
  "currency": "EUR",
  "items": [{ "title": "Book", "price": 12 }, { "title": "Pen", "price": 2 }],
  "discount": null
}
```

There is no `else`, no filters such as a date format and no operations. Prepare the values in your application.

### 3. Send it

The ID is in the editor of the template. It is a number:

```json
{ "to": "ana@example.com", "templateId": 7, "data": { "name": "Ana" } }
```

A `subject` in the request replaces the one of the template.

## What to know

- **The values are not escaped.** If a value comes from a person, such as a name in a form, escape its HTML before you send it. Otherwise that person can add links or images to your messages.
- Without `data`, or with an empty one, the message goes out as it is written, with its `{{...}}`.
- A message keeps the template that it had when your application sent it. Later changes are for the next messages.
- A template that is off, or does not exist, answers `404`.
- A template is for this workspace only, or global for all of them. A workspace never uses the templates of another one.
- Only the owner of the installation creates or changes a global template, in **Where it is used**. The others use the global ones and can copy one for their workspace, if their role can create templates.
- A template of a workspace can become global. A global one stays global, because other workspaces can use it.
- The emails of ThorMail itself use a global template or one of the workspace that sends them.
- A template with more than 20 levels, or a result that is too long, ends the message as failed. The reason is in its history.
