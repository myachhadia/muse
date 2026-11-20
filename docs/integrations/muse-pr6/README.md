# PR6 / Muse capability and backend handoff
As of November 8, 2026, Pacific. Documentation only; proposed contract, not a tested integration.

Read [CAPABILITIES.md](CAPABILITIES.md), [CONTRACT.md](CONTRACT.md), then use [GROK_BUILD_PROMPT.md](GROK_BUILD_PROMPT.md). [Engineering fixtures](example-payloads.json) are synthetic, not real products, prices, schedules or approvals.

This is the current **PR6 integration context**, not a request to revise the historical design pack or restart the UI. Root documentation may describe an earlier local rack/design-pack stage; Build must verify its current PR/application context and phases 4–5 dependencies. Retain root safety, source/rights and user-state boundaries. No backend implementation was inspected to write this handoff; no endpoint, connector or deployed behavior was verified.

Target: finite source-approved observations, durable quotas/jobs, failures/freshness and threshold-driven low-noise alerts. A dry run precedes user cadence choice. No always-on crawl, unapproved source, autonomous purchase or payment work. Mya has approved none of the live sources/cadences/thresholds/schedules in this document. Do not enable live work merely because these files exist.

Recommended starting boundary: backend deterministic fake worker adapter and contract tests first; real Muse adapter is a later explicitly configured integration. The app owns durable jobs/consent/quotas/notifications. Muse contributes bounded source gathering and uncertainty-aware reports. No generic bot-invoke API is assumed.
