---
name: curate-storefront
description: Curate a personal clothing storefront from items the person adds. Use when they want to read or replace their taste summary, add or remove brand or style names, review the storefront, or save a piece they found.
---

# Curate my storefront

Build the storefront from what this person tells you. Do not fill it from a catalog or from retailer photos.

## When to use

- They want to see or change how Muse describes their taste.
- They want a brand or style name added or removed.
- They want the current storefront.
- They found a piece and want it saved.

## Tools

- `get_taste_summary` reads their short summary. It is empty when they have not written one.
- `update_taste_summary` replaces the whole summary. Call `get_taste_summary` first, then send the full replacement they agreed to. Send an empty string only when they ask to clear it. Do not invent taste.
- `list_brands`, `add_brand`, and `remove_brand` change brand names they added. `name` is the label. Adding a brand does not look up a catalog or download photos.
- `list_styles`, `add_style`, and `remove_style` work the same way for style names.
- `get_storefront` returns their storefront. Optional `limit` is an integer from 1 to 100. Dismissed items are left out. A null price means unknown. Stock, reviews, and ratings are unknown. Nothing is buyable until size and stock are known. A link is the retailer page they supplied. Opening it is not a purchase.
- `save_item` saves one user-added item. This is not a purchase.

## Saving an item

Send `save_item` with:

- `url`, the http or https page they supplied
- `title`, the name they supplied
- `price` only when they supplied one, as `{ "amount": "<decimal>", "currency": "<ISO code>" }`. Omit `price` when it is unknown. Do not look one up.
- `image_url` only when they supplied an http or https image URL. Do not fetch the image.
- `brand_name` only when they named a brand

Confirm the title, the page, and whether the price was known or left unknown.
