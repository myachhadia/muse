# Page inventory (approved by Mya, 25 Nov 2026)

Milestones: M2 setup flow (Chase builds structure), M3 UI face-lift (design bot implements), M4 landing (shared). Goals: 1 easy setup, 2 seamless connection, 3 professional UI, 4 marketing, 5 paid tiers later.

| Screen | Where | Job | Verdict | Frames needed (1440 and 390) | Milestone |
|---|---|---|---|---|---|
| Landing | `#home`, default when signed out | Sell Muse, start sign-up | Keep, rewrite for personas | Hero with the agents-writing-into-storefront visual, how it works (3 steps), Works with, privacy line, FAQ, footer | M4 |
| Sign in / create account | Dialog `#account` | Email then 6-digit code; Google sign-in is the planned fix for the email limit | Keep, fix | Email, code, wrong code, resend countdown, "paused, try later" state, sign-out confirm | M2 |
| Rack | `#discover`, category URLs, search, filters | Storefront grid of picks | Keep | Grid, hover state, toolbar and chips, empty, loading skeleton, "No agent connected" banner. Mya chose the banner on 25 Nov 2026. It links to Agents. Chase adds the markup (R-039, in the empty-filters PR). | M3 |
| Saved | `#saved` | Saved pieces | Keep | Grid, empty | M3 |
| Closet | `#closet`, Add a piece | Bought and added pieces | Keep | Grid, empty, remove confirm | M3 |
| Style | `#style` | Agent summary and editable reasoning rows. "In your words" is removed (Mya, 25 Nov 2026). | Keep | Populated, empty, lead-agent note | M3 |
| Piece drawer and reaction dialogs | Dialogs | Save, dismiss and "I bought this" with optional reason (Skip allowed) | Keep | Drawer collapsed and open, reason boxes, are-you-sure | M3 |
| Help | `#about` renamed | Tips, FAQ, Privacy | Mya trimmed it to those three on 25 Nov 2026. The live page is still the long article until Chase cuts it (R-035, in the Help PR). | One page with three sections | M2 |
| Account menu | Avatar pop-up | Navigation | Items become Profile, Help, Sign out | Open state | M2 |
| Agents | `#agents` new | Connect an agent, list of up to 3, status, per-agent settings, disconnect | Merge the pop-up and the setup part of About | Walkthrough per app (Claude, Grok, ChatGPT, Gemini, Copilot), agent card in 5 statuses (Working, Needs setup, Quiet, Paused, Disconnected) with one sentence and one button each, settings, disconnect confirm, "3 is the most Muse supports for now" | M2 structure, M3 polish |
| Profile | `#profile` new | Account, plan, usage card, preferences, sign out | Add | Usage card (plan Free, agents 2 of 3, picks today 12 of 60, writes, learn, reads, edits, rack storage, reset time, empty upgrade slot), calm 80 percent and 100 percent states | M2 structure, M3 polish |
| Privacy and Terms | `#privacy`, `#terms` new | Trust before real users | Skipped for now (O5). No text source. | none until Mya reopens it | later |
| Scan | Dialog, hidden | Webhook scan | Keep hidden, never touch | none | none |
| Demo checkout (Bag, Delivery, Payment, Review, Order status, Confirmed) | Reachable by typing `#bag` | Leftover | Delete | none | M2 (Chase) |
| Upgrade | not built | Plan change | Later | none yet | later |

Statuses vocabulary and the failure sentences each state shows are in the plan Page ("Muse: Connecting agents, from the user's side"). Ask Mya for the link if you need the full journey (15 steps) and the decision log. Key decisions already made: no free-text "tell us anything" box on Style; first-run keeps the chip questions and drops "What to avoid" (Mya, 25 Nov 2026); reasons are optional on save, buy and dismiss; "Picked by" shows the person's own name for the agent; Gemini and Copilot say "Ask it yourself for now" for scheduled runs. On phones, Rack and Saved live in the avatar menu with Closet, Style, and Agents.
