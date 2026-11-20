# PR6 integration checklist

This file is the handoff for a later connection. Nothing in it is approval to go live.

## What is true now

- The in-process engine in `observations/` enforces source approval, quota, job state, leases, freshness, thresholds, noise windows, and duplicate-alert suppression.
- Muse, when a connection exists later, only collects and interprets evidence. It does not grant consent, choose a cadence, set a threshold, or buy anything.
- Tests use `FakeWorker` and `FakeDelivery`. Those results are fake-adapter results.
- `production_service()` uses `LiveMuseAdapter` and `DisabledDelivery` with live jobs off. That path is not a Muse integration. Calling it records no source read and sends no notification.
- `LIVE_DISPATCH_ENABLED` is false. No schedule, routine, webhook, or secret is created.
- The rack in `rack/` is a separate store. Worker reports cannot change saves, queue, dismissals, notes, closet, visits, or purchase approvals.
- Image rights on every registered source stay `unknown`.
- Prices inside the tests are synthetic fixtures. They are not prices for the six rack references.

## What is still required

1. Contract tests pass on the fake adapter. Done.
2. Current step, partly built. Grok Bot can call a custom MCP connector. The local endpoint `observations/connector.py` exposes only `claim_eligible_job` and `report_job`, binds the owner on the server, requires `MUSE_CONNECTOR_TOKEN`, and listens on 127.0.0.1. Live dispatch stays off. Webhook wake is not built: delivery of a body that is only `{"jobId":"..."}` is unverified. A public HTTPS address is still required before the bot can be pointed at this process. Keep the token and owner id out of the repo, chat, and logs.
3. You approve one source, the fields it may read, and one bounded dry run. A test fixture with `enabled: true` is not that approval.
4. You inspect the dry-run evidence, the audit view, the timestamps, the stale label, and the hypothetical alerts. A dry run sends zero notifications.
5. You choose a cadence. Only if you want alerts, you also choose the variant, currency, threshold, noise window, and destination. A null threshold leaves alerts off.
6. You watch one bounded run, then try pause and revoke. No purchase scope is included.

Live refresh and notifications stay off until the connection is verified, a dry run succeeds, and you approve the source, the cadence, and any alert threshold.

## Scheduling

Use one authority later. The app queue is the one this engine understands. A later wake may carry only `{"jobId": "..."}`. Any extra field is rejected. The other choice is a Grok routine schedule, and it cannot be turned on beside the app queue. This handoff starts neither one.

## Security gaps to close before a real fetch

- The registry only checks the saved URL: HTTPS, no password in the URL, and no literal private address.
- DNS rebinding, redirects, response size, and content type are not enforced, because no live fetch exists.
- Quota numbers, the 60-second lease, the test TTL, and the test noise window are engineering inputs. They are not your allowance.
- Delivery is at-least-once inside the outbox. An unknown receipt is reconciled before another send. This does not promise exactly-once delivery to a person or a provider.
- `ObservationService.audit` is the audit view. The shopping pages were not rewritten.

## Commands

From the repo root, with the system Python:

`python3 -m unittest observations.test_contract -v`

Node is not required. A passing fake-adapter run does not mean a live source was contacted.
