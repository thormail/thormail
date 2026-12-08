---
type: decision
kit: 2
title: Tell the status of a message to an address of its request
status: active
summary: A request can have a webhookUrl; PostgreSQL saves each result with the status, and the workers send them in groups, apart from the messages.
date: 2026-12-08
deciders: ThorMail maintainers
supersedes:
superseded_by:
tags: api, webhooks, queue, security
---

# 0007. Tell the status of a message to an address of its request

## Context

An application could only know what happened with a message by asking for each one, again and again. Seven places change a message to a result: the workers, the notices of the providers, the users and the maintenance. An application can be down, slow, or refuse one notice for ever, and none of that can delay the messages or the notices of others.

## Decision

- **The address goes in the request** (`webhookUrl`), and nothing is configured before. It is saved apart from the content, so adapters and the dashboard do not see it.
- **A trigger saves the event** in the transaction that changes the status, whoever changes it, so no event is lost and no place can forget it. `status_events` has only what is still to be told.
- **The workers send them**, with their own loop and at most 5 requests at a time, 2 for each workspace. They never use the place of a message.
- **One request at a time for each destination**, which is one address of one workspace. What arrives during a request goes in the next one, up to 100 events, so the groups grow with the traffic and nobody waits for a group to be full.
- **The destination waits, not the event.** After a failure nothing is sent to it for 30 seconds, 1, 5 and then 15 minutes. Then it gets fewer events, only with others that were tried as many times, until one that it refuses is alone. An event leaves after 24 hours, and the history of its message says so.
- **The API key signs the body**, so there is no other secret to create or to keep.
- **Only the public internet, with HTTPS.** Anybody with an API key chooses the address, so it must not be a door to the network of the server. The worker checks the IP addresses of the name and connects to one of them, so the name cannot change in between. It follows no redirect. There is no setting to allow a private address.

## Consequences

- An event can arrive twice, when the application got it but its answer was lost, and the order is not guaranteed. Each event has an ID and a date.
- An application of a private network needs a public address to use it.
- An event that the application always refuses makes the others of that destination wait until it leaves: up to 30 seconds while there is traffic, because each success starts the waits again, and up to 15 minutes when it is the only one left. The new ones always go before it. Giving each event its own wait would avoid it, and was not worth a more complex queue.
- An application that uses a different address for each message gets one request for each event, so the groups do not help it.
- A message without `webhookUrl` pays only for a condition: changing its status in PostgreSQL was 1.4 % slower, less than the difference between two measurements. With one, 14 % slower. Finding work takes less than 1 ms, and 48 ms with 20,000 destinations that are all down. With many more, a worker looks less often, so the search never uses more than a tenth of the time of one connection, and the events of everybody take longer.
