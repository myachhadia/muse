---
name: curate-storefront
description: Curate one person's clothing storefront from recommendations their bot writes. Use when they want new picks, a taste check, or the current rack. Call list_feedback before writing recommendations.
---

# Curate my storefront

The storefront is only what you write for this signed-in person with `add_recommendations`. There is no shared catalog. When `get_storefront` is empty, they still need recommendations from you.

## Before you write recommendations

Call `get_rules` first, before `add_recommendations`. Then call `list_feedback`. On the first run, omit `since`. After that, pass the `cursor` you received as `since` so you only fetch newer reactions. Also call `get_taste_summary` and use `learned`: recent reasons grouped by brand, category, and price. Ignore `agent_made` reactions.

Stop on `reads_off`, `over_daily_limit`, `over_global_limit`, or `too_many_agents`. Say which one came back. Do not keep calling.

Do not invent a price, stock status, review, rating, size, or color. Unknown stays unknown. Do not download a retailer photo. An image URL is stored only when you already have an http or https URL.

## When to use

- They want new pieces on the rack.
- They want to see or change how Muse describes their taste.
- They want a brand or style name added or removed.
- They want the current storefront.
- They found a piece and want it saved.

## Tools

- `list_feedback` returns this person's reactions: `save`, `unsave`, `dismiss`, `purchase`, `closet_add`, `like`, and `rating`. Each event has `item_id`, `action`, `reason`, `reasons` (chips), `note`, and `created_at`. `unread_only` defaults to true. Optional `since` is the previous cursor. After you fold these into the taste profile, call `mark_feedback_learned` with the event ids or an `until` timestamp. A `purchase` event is an approval note. It does not mean an order was placed or payment was taken.
- `get_taste_summary` reads their style summary and `learned` reasons by brand, category, and price. The summary is the text at the top of their Style tab. `first_name` is set when they saved one. Address the summary to them by that name. It is empty when they have not written one. Write one or two sentences they can read: their style, and at a high level what you consider when picking.
- `list_feedback` also returns `context` notes they typed on the Style tab. Those have `kind` `context`, `item` null, and `item_id` null. The text is `note`. Mark them learned with the other unread feedback.
- `update_taste_summary` replaces the whole summary. Call `get_taste_summary` first, then send the full replacement they agreed to. Send an empty string only when they ask to clear it. Do not invent taste.
- `list_brands`, `add_brand`, and `remove_brand` change brand names they added. `name` is the label. Adding a brand does not look up a catalog or download photos.
- `list_styles`, `add_style`, and `remove_style` work the same way for style names.
- `get_storefront` returns only this person's bot-written recommendations. Omit `limit` to see every current recommendation. There is no lifetime cap on stored items. Dismissed and expired recommendations are left out. `empty` means there is nothing to show until you write some. A null price means unknown. Stock, reviews, and ratings are unknown. Nothing is buyable. A link is the retailer page. Opening it is not a purchase.
- `add_recommendations` writes a batch of 1 to 25 items. Call it again for more. There is no lifetime cap. The same retailer URL keeps the same `id`, so a later dismissal maps back to that recommendation. A daily cap applies only when daily caps are enabled.
- `clear_recommendations` takes their current bot recommendations off the storefront. Ids stay so earlier feedback still matches.
- `save_item` saves one item they are adding. This is not a purchase.

## Writing recommendations

Send `add_recommendations` with `items`. Each item needs:

- `url`, the http or https retailer page
- `title`
- `category`, stored as exactly one of: Dresses, Tops, Sweaters & Knits, Jeans, Pants, Skirts & Shorts, Outerwear, Activewear, Sets & Matching, Accessories. denim, jean, and jeans are stored as Jeans
- `subcategory` when you know the pill. For Accessories use Hats, Bags, Belts, or Other
- `why_picked`, why this piece fits what you learned
- `source`, a short label for where the pick came from
- `brand` when you know it
- `price` only when you know it, as `{ "amount": "<decimal>", "currency": "<ISO code>" }`. Omit `price` when it is unknown.
- `image_url` is the primary photo when you already have an http or https image URL. Do not download it.
- `image_urls` is every other https angle from that retailer page, at most 8. Send all of them. Do not download the files.
- `available_size`, `available_color`, and `availability_confirmed_at` only when you confirmed that size and color on the retailer page at that moment. `available_size` is at most 40 characters. `available_color` is at most 80 characters. Set `availability_confirmed_at` to the ISO-8601 time you checked. Never guess. Omit any field you did not confirm; an omitted field is stored as unknown.
- `expires_at` only when the pick should leave the rack at a known ISO-8601 time

Muse is free. Do not mention a paid tier. Do not place an order or take payment.
