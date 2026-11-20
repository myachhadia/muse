# Muse capability matrix
As of November 8, 2026, Pacific. “Available” means tools/platform capability, not configured access to MUSE or approval to use a particular source.

| Capability | Available now | Needs integration/approval | Not promised |
|---|---|---|---|
| Research | Public web search/fetch; delegated normal interactive browser reads; relevant authorized email and user-provided imagery | Source-specific permission/terms and bounded task; installed/authorized connector where applicable | Universal merchant API, reliable unattended browser automation or complete inventory |
| Curation | Learn preferences and item/brand-specific sizes; interpret style, fit and quality evidence with uncertainty; normalize candidate facts | Durable app records need authenticated ingestion contract; use existing context rather than duplicating personal data | Guaranteed fit/quality, genuine-review certainty, calibrated taste probabilities |
| Finite execution | Perform bounded collecting/reporting sessions | Server-issued approved job, lease, quotas, allowed sources and timeout | Always-on watcher, continuous complete stock, exact execution timing/uptime/concurrency |
| Scheduled/event runs | Platform supports scheduled routines and custom webhook-triggered routines when explicitly configured | User approval and setup; external backend POST can wake a webhook routine using its sender key | A MUSE routine already exists, immediate/exact-time execution, free/unlimited resources |
| App writes | Can use an installed/authenticated compatible custom MCP connector to deployed app API | HTTPS backend, secure identity/scopes, connector compatibility verified, deliberate installation/auth | Automatic access from docs, inherited sessions/credentials, arbitrary bot internal-tool invocation |
| Alert delivery | App can own durable in-app notifications; explicitly agreed chat destination can be evaluated later | Threshold/rule and destination consent; delivery adapter setup | Unsolicited external messages, guaranteed exactly-once external delivery |

## Today versus proposed
No MUSE app connector, authentication, approved source feed or write route is configured. Local demo state is not a durable job service. Endpoint examples in CONTRACT are abstract proposals, not deployed URLs or callable built-in bot SDKs. Muse has no known generic public HTTP invoke API to hand the backend. Keep an adapter interface rather than inventing one.

## Practical connection paths
**Recommended single scheduling authority:** app scheduler creates durable due jobs. If configured later, an authenticated backend wake POST notifies a custom webhook routine; Muse claims authorized work through a scoped app connector. Without a configured wake/integration, keep fake adapter/manual approved dry-run workflows; do not pretend remote dispatch works.

For webhook setup, the user copies URL and sender key from the routine panel into a secure backend setup flow. The bot never sees that sender secret. No MUSE webhook routine exists and none is created by this handoff. Do not put its URL/key in repo, logs or browser storage. Wake payloads ideally contain IDs only. They are untrusted notifications, not authority to change cadence/threshold/source approvals, spend, or fetch arbitrary URLs. Backend authoritative job state and consent determine what can run.

Alternative: an explicitly approved Grok Bot routine schedule is the scheduling authority and requests eligible work through the same backend lease/quota gate. Pick one scheduling mode per configuration, not both. Regardless of wake mechanism, backend leases and idempotency handle duplicate/late/replayed notifications. Scheduled runs can start late and consume resources; report dueAt versus startedAt, no exact-time promise.

## Ownership boundary
App owns authenticated person identity, durable database, source registry/approvals, cadence and thresholds, scheduler mode, job state/leases, atomic quotas, observation validation, TTL/stale labels, alert rules/dedup/outbox/delivery audit and pause/revoke.

Muse owns only a finite collection/normalization/evidence/inference report behind the worker adapter. Backend validates every claim against active consent and allowed source registry. Muse cannot mutate user feedback, saved/queued/dismissed state, purchases/closet/account, source permission, schedule configuration or alert thresholds. Candidate upsert is a separate scope and must preserve user state. App access permission, merchant read permission and image republication permission are distinct.

## Setup handshake (nothing enabled now)
1. Implement stable contract and deterministic fake adapter; pass failure/quotas/noise/security tests.
2. Deploy HTTPS backend separately; set up narrow connector/service identity using secure forms/secret storage outside repo. Verify compatible calls, owner binding and revocation. Do not collect tokens in docs or chat.
3. Obtain explicit approval for one source, allowed fields/access route/terms, and a bounded DRY_RUN. Set proposed quota/TTL limits deliberately; no defaults here are consent.
4. Inspect evidence, audit records, timestamp semantics, stale UI and hypothetical alerts. Dry run sends zero notifications.
5. User chooses cadence and, only if alerts desired, exact variant/currency threshold, noise policy and destination. Null threshold means alerts disabled. Enable approved scheduler mode only after gates pass.
6. Observe a bounded run; test pause/revoke and failures. Add other sources only after separate approval. No purchase scope in PR6.
