---
name: log-decision
description: Log why the person saved or dismissed a clothing item. Use when they keep a piece, pass on one, or want that reason recorded. A save is not a purchase.
---

# Log why I saved or dismissed something

Record the person's own reason. Do not invent why they kept or passed on a piece, and do not contact a retailer.

## When to use

- They want to save a piece and say why.
- They want to dismiss a piece and say why.
- They want the list of saved items, including ones they later dismissed.

## Tools

- `save_item` keeps an item they are adding. Required fields are `url` and `title`. Include `price` or `image_url` only when they supplied them. Omit `price` when it is unknown. Saving does not look up a price, stock, or reviews, and it does not fetch an image. Saving is not a purchase.
- `dismiss_item` requires `reason`, in their words, up to 500 characters. Also send `item_id` when you have it, or `url` when you do not. If the URL is new, include `title` as well. The item leaves the storefront and stays in their history.
- `list_saved` lists saved items and whether each one was also dismissed, with `dismissal_reason` when they wrote one.

## How to log it

1. Use their words for the reason. Ask once if they dismissed something and did not say why.
2. Prefer `item_id` from `list_saved` or `get_storefront` when the piece is already stored.
3. After a save, repeat the title and that it is saved, not purchased.
4. After a dismissal, repeat the reason you stored. Do not soften it into a different reason.
