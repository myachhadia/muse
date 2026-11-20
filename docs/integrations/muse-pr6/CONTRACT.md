# PR6 proposed worker contract and invariants
Abstract routes/fields only; adapt names to actual backend conventions after inspecting current PR. Not a verified live API. Use small existing-domain types rather than a generic automation framework.

## Roles and narrow access
Worker adapter methods: `claimEligibleJob`, `reportJob`, `appendObservations`. Corresponding proposed scopes `jobs:claim`, `jobs:report`, `observations:append`; keep `candidates:upsert` separate and optional. Backend binds identity/owner from authenticated server context, never a caller-supplied ownerId. A worker can act only on its authorized owner/job/source and active lease. Deny user-state/configuration/approval/purchase writes. No broad admin token.

Backend may expose idiomatic authenticated routes later (for example a claim/report resource); these names are interfaces, not an advertised public endpoint. Wake events contain job IDs, not source URLs or directives. Resolve source URLs and variant mapping from approved server registry. Validate HTTPS redirects/hosts and SSRF protections (private/reserved addresses, DNS rebinding, redirect revalidation, bounded bytes/time/content). Follow source-specific rate limits/terms; app login is not source approval or image permission.

## Minimal durable records
- SourceApproval: owner, registry source/access route/fields, consent version, enabled/revoked state, terms/rights status. User-controlled.
- RefreshPolicy: per-person cadence, single schedulerMode, configured freshness TTL by relevant observation/source, quotas/windows, bounded per-job attempts/timeout, pause state. No cadence/limits chosen here.
- AlertRule: user-controlled enabled flag, exact variant/offer identity, currency, threshold, optional actual-observation baseline logic, noise window and explicitly permitted destination. Threshold null => disabled.
- Job/Run: server job ID, consent/policy version, bounded source+variant set, mode DRY_RUN/LIVE, dueAt, attempt identity/idempotency key, lease token/fencing version/expiry, requested/attempted/started/completed/received times, nullable observedAt, outcome/error/retry eligibility, quota reservation. Do not persist secrets or raw private mail.
- Observation: exact source/offer/variant, source URL, currency and listed price as nullable facts; promo claim separate with conditions/provenance (not an applied price); stock `in_stock|out_of_stock|preorder|backorder|unknown`, per-size if verified, provenance/evidence and uncertainty. Do not infer out_of_stock from missing option/fetch failure. No personal fit guarantee.
- AlertEvent + delivery outbox: rule/version, causal observation/event identity, dedup key, noise window reservation, status, delivery receipt/reconciliation state. App owns in-app notifications.

## Lifecycle
`queued` → atomic claim gate → `running` (claimed lease) → `succeeded|partial|failed|timed_out|cancelled`.
Gate denials: `blocked_quota|blocked_consent` (no source access; display reason). Paused/disabled/revoked work cannot start. User config changes invalidate pending stale consent/policy claims. Cancellation/revocation during work prevents further requests and unauthorized result effects; preserve appropriate audit facts. Recovery requeues eligible expired leases with fencing so a late old worker cannot commit duplicate effects.

Reserve applicable per-person/per-source/window quotas atomically BEFORE source access, including bounded attempt/job caps. Concurrent claims cannot double-reserve the same job or oversubscribe budget. Blocked quota means no run/source request starts. Deduplicate retries under the same operation identity; a new permitted attempt has an explicit attempt identity. Reservations are consumed/released under a documented policy; reconcile abandoned leases without granting unlimited repeated fetches or leaking reservations. No hard-coded user-approved values in this brief.

Adapter respects finite requests/bytes/timeout and reports partial success. Auth errors, access blocks and 429 stop work; no automatic retry until source policy permits, credentials/consent resolved and Retry-After/backoff/quota gates allow it. No alternate scraping route to evade a block. Backend recovery never creates an unbounded retry loop.

## Time, freshness and failure
Store UTC timestamps; display user local America/Los_Angeles with Pacific label. Backend time governs leases, quota windows, rule decisions and receivedAt; validate reported clocks and record skew/uncertainty. Worker attemptedAt/startedAt/completedAt describe execution; observation observedAt records when source evidence was actually obtained. receivedAt is server ingestion, NOT source freshness. A merchant-provided effective/update time, if any, is separate `sourceUpdatedAt` with provenance, not silently substituted.

A job success/failure record has nullable observedAt (latest successfully obtained evidence time in that run when any exists). Each appended observation retains its own observedAt. Failed fetch with no evidence: observedAt=null. Track lastSuccessfulObservation independently; failures never overwrite last good facts with fabricated current unknown/stock/price. Partial runs append only verified successful observations and record failures separately.

Compute stale state from last successful relevant observation and configured TTL, NOT from last attempt or receivedAt. Missing evidence is unknown, not fresh. Label stale/unknown rows even if old price remains displayed. Production buyability/alerts require sufficiently fresh appropriate-size facts; never describe stock as constant or complete.

## Idempotency and report validation
Same retry reuses idempotency key; duplicate claim/wake/report must not duplicate quota use, observations or alert effects. Append dedup identity includes source/offer/variant and actual observation event, not blindly price alone. Report checks auth, owner, active job/lease fence, allowed sources/variants, schema, consent, time validity and bounded payload. Identical report retry returns prior outcome; same key conflicting payload is rejected. Lease-expired/late reports need explicit safe reconciliation, not blind acceptance or duplicate source reads.

## Alerts and outbox
No threshold configured => no alert delivery. DRY_RUN stores hypothetical rule outcomes only, never outbox sends or live noise-window consumption. LIVE needs explicit source approval, completed dry run and user-selected cadence, with rule+destination enabled for any alert. A consented one-off dry run is not consent to a live cadence.

Evaluate only fresh eligible exact-variant/offer data and matching currency against the user's chosen threshold. A compare-at price is not a baseline, promo claim is not an applied checkout price, and currency mismatch/unknown price blocks price alert evaluation. If using a decrease/crossing rule, baseline must be a prior actual compatible observation. Persistent below-threshold data is not a new crossing by itself; define re-arm/hysteresis/noise semantics deliberately, per rule. Rule changes use versions but cannot accidentally bypass active noise policy.

Transactionally reserve a durable dedup/noise guard keyed to owner, rule identity/version policy, exact variant+offer and condition event; check the active noise window atomically. Observation/event retries and concurrent evaluators must create one logical alert/outbox row. Suppressed events record reasons. Baseline/rule eligibility and guard updates belong to backend, not Muse inference.

Outbox unique key identifies logical delivery; dispatch is at-least-once with provider idempotency/receipts where supported. If external outcome is unknown, reconcile before retrying when possible; never promise exactly-once external delivery. Persist pending/sent/failed/unknown status and delivery receipt safely. Check revocation/rule/destination state again before delivery. In-app notifications are backend-owned. Muse chat notifications only to an explicitly agreed supported destination; no unsolicited external sends. No payment/card details in this flow.

## Acceptance / deterministic tests
| Test | Required result |
|---|---|
| Stale stock and failed refresh | Old evidence labeled stale; failure recorded; last good observation untouched |
| Job success / failure timestamps | success has actual per-observation time; failed fetch observedAt null; attempted/completed/received separate |
| Over-quota job | blocked_quota before adapter/source call, zero extra source requests |
| Noise duplicate / alert race | one logical event/outbox inside noise window; suppression auditable |
| Wrong owner / revoked auth / malformed schema | reject without mutation, no caller-owner binding |
| Disabled source / withdrawn consent | no start; running worker stops subsequent requests; no unauthorized delivery |
| Concurrent claims / expired lease / late report | one effective worker/reservation; fenced late effects; bounded recovery |
| Duplicate wake / same report retry | stable outcome; no extra quota/observations/alerts; conflicting payload rejected |
| Dry run / no threshold | hypothetical records only, zero deliveries; null threshold disabled |
| Partial fetch / total failure | valid observations only; no manufactured observedAt or out-of-stock |
| Currency mismatch / promo-only / unknown price | no price alert; compare-at not baseline |
| Source blocked / 429 / auth failure | stop, record reason; no alternate route or unauthorized retry |
| Outbox timeout / unknown receipt / repeated dispatch | durable unique logical event, honest delivery state, reconciliation not exactly-once claim |
| Pause / rule change / destination revoke | recheck at dispatch; no unintended new sends |

Use synthetic fixtures in tests only. Proposed limit/TTL/cadence/noise values in test code are engineering inputs, not approved real user choices. Tests must prove the four requested PR6 acceptance cases plus boundary failures; label fake adapter versus actually integrated tests separately.
