---
type: decision
kit: 2
title: Use cryptography that resists quantum computers
status: active
summary: Saved data and sessions use symmetric cryptography, and TLS uses the hybrid key exchange of Node.js 24.
date: 2026-12-07
deciders: ThorMail maintainers
supersedes:
superseded_by:
tags: security, cryptography, tls
---

# 0005. Use cryptography that resists quantum computers

## Context

A large quantum computer could break public key cryptography, such as RSA and elliptic curves. Somebody can also save encrypted traffic today and read it then. Symmetric encryption and hashes with 256 bits stay safe.

| Use | Cryptography | Resists quantum computers |
|---|---|---|
| Adapter credentials | AES-256-GCM | Yes, with a random `ENCRYPTION_KEY` |
| Sessions, adapter approvals and recovery codes | HMAC-SHA256 | Yes, with a random `JWT_SECRET` |
| Passwords | bcrypt | Yes. The weak point is a password that is easy to guess |
| API keys | 192 random bits | Yes |
| Signature of the status webhook | HMAC-SHA256 with the API key | Yes |
| TLS to providers, npm and PostgreSQL | Hybrid key exchange `X25519MLKEM768` | Yes, if the other side also supports it |
| TLS certificates | RSA or elliptic curves of each server | Not yet. The public certificate authorities decide it |

## Decision

- ThorMail has no public key cryptography of its own, and does not add any.
- TLS uses the default settings of Node.js 24, which offer `X25519MLKEM768`. No code can limit the curves. `shared/test/post-quantum.test.ts` checks that the exchange works.
- `setup.sh` creates both secrets with 256 random bits.
- Passwords stay in bcrypt. Node.js has `scrypt` and `argon2`, but it cannot check the passwords that are already saved, and nobody can convert them without knowing them.

## Consequences

- There is nothing to convert in existing installations.
- The HTTPS of the dashboard and the API depends on the reverse proxy. It must be a version that supports `X25519MLKEM768`.
- With `DB_SSL=true` the certificate of PostgreSQL is not verified, so somebody in the middle of that connection could read it, with or without a quantum computer. Use a private network.
