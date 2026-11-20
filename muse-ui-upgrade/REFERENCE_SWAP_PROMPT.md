# Swap the six original reference cards for the live-link loved pieces

Mya asked to put the real product pages and current prices for her six loved reference pieces on the rack, and to delete the original reference cards from what the rack displays.

Muse already did the data work. Do not rewrite `muse-ui-upgrade/NIGHTLY_PICKS.json`. Do not empty or overwrite `muse-ui-upgrade/REAL_PRODUCT_EXAMPLES.json` in a way that throws away the training facts. This change is in the rack app and `rack/build.py` / `rack/test_build.py` lane.

## What Muse already wrote

Six new picks were prepended to `muse-ui-upgrade/NIGHTLY_PICKS.json` and merged into `rack/catalog.js` by `python3 rack/build.py`. Their ids are:

- `real-cottonon-blue-top` — Close Knit V-Neck Top, Sovereign Blue, relationship `user_owned`. She owns this in XS. The live US URL and current price are on the pick. Sovereign Blue is out of stock in every size online, including XS. Navy in the same style has XS in stock.
- `real-cottonon-bomber` — Luxe Tuck Hem Bomber, Grey Marle, relationship `user_owned`. She owns this in XS. Grey Marle is out of stock in XS online; only XL is in stock in this color. Dark Oak Marle and Red Petal have XS in stock.
- `real-halo-tee` — Halo Baby Tee, Oasis Blue Heather, relationship `user_liked_reference`.
- `real-alpine-vest` — Alpine Vest, Bone, relationship `user_liked_reference`.
- `real-maven-wideleg` — Maven Pull-On Wideleg, Black, Regular length, relationship `user_liked_reference`.
- `real-sander-trouser` — Sander Elastic Waist Trouser, Charcoal Heather, Regular length, relationship `user_liked_reference`.

These are her loved pieces with live retailer links and current prices, not new Muse finds. Do not label them `muse_proposal` or "New from Muse". Keep `user_owned` / `user_liked_reference` so the existing `relLabel()` copy ("Owned favorite" / "Liked reference") still applies.

Until you change the build, `rack/catalog.js` still also contains the six original reference ids from `REAL_PRODUCT_EXAMPLES.json`: `cottonon-blue-top`, `cottonon-bomber`, `halo-tee`, `alpine-vest`, `maven-wideleg`, `sander-trouser`. Those originals have null prices and, in some cases, no US URL. Mya wants those original cards gone from the rack. After your change, the grid should show the six `real-*` picks in their place, at the front, and must not show the six original ids.

## Keep the originals for style training

Leave `muse-ui-upgrade/REAL_PRODUCT_EXAMPLES.json` in place as the style-training source, including the local `assets/` photos and sha256 checks. Other code or future training can still read that file. Do not delete the six records just to hide them.

## Required `build.py` change

`rack/build.py` currently does this:

1. Load `REAL_PRODUCT_EXAMPLES.json`, require a `products` array, and call `verify_reference_image()` on every product (reads `image.path` and checks `image.sha256`). An empty `products` list already survives this loop, but the file is invalid if `products` is missing or not a list.
2. Merge `NIGHTLY_PICKS.json` picks after those products, rejecting a pick whose `id` already exists.
3. Write the merged list to `rack/catalog.js` as `var MUSE_CATALOG = ...`.

Change the build so the six original reference ids are not written into the displayed `catalog.products` array. A good shape:

- Keep reading and hash-checking `REAL_PRODUCT_EXAMPLES.json` when it still has products.
- Put those original reference records on the catalog object under a non-display key, for example `training_references`, so style training can still see them.
- Set `catalog.products` to the nightly picks only (or to products that are meant to appear on the rack). The six `real-*` picks are already at the front of `NIGHTLY_PICKS.json`.
- If `REAL_PRODUCT_EXAMPLES.json` ever has an empty `products` list, the build must still succeed: skip `verify_reference_image`, write an empty `training_references`, and merge picks as usual. Do not `SystemExit` just because there are zero references.
- Keep the existing guarantees: never write `NIGHTLY_PICKS.json`; never download retailer photos; `catalog_for_rack(public_hosted=True)` must still strip `remote_image` and `remote_images` from every product list you emit, including `training_references` if that list is present in a public/hosted export.

## Tests that will break if you only hide the cards

Update `rack/test_build.py` so it still passes:

- Most tests use a temporary catalog whose only reference is `ref-piece`, then assert `catalog["products"] == ["ref-piece", "brand-name-black"]`. After your change, `ref-piece` should land in `training_references` (or your equivalent), and `products` should be the picks only, unless you add an explicit fixture flag. Update those assertions instead of leaving them failing.
- `test_reference_hash_mismatch_still_stops_the_build` should still fail the build when a *training* reference hash is wrong.
- `test_malformed_file_keeps_the_reference_catalog` / `test_missing_file_warns_and_keeps_references` should still keep the training references and emit the warning; they should not invent displayed products.
- `test_duplicate_ids_are_rejected` currently rejects a pick whose id is `ref-piece` because that id is already in `products`. After the split, either keep rejecting a pick that collides with a training-reference id, or document the new rule and test it.
- `test_script_never_writes_the_picks_file` and the remote-image / public-export tests must still pass.
- Add a test that an empty examples `products` list builds successfully and still appends picks.

`rack/app.js` has a large in-page self-test that hardcodes the original ids. Search for every use of `cottonon-blue-top`, `cottonon-bomber`, `halo-tee`, `alpine-vest`, `maven-wideleg`, and `sander-trouser`. Update display and self-test selectors to the matching `real-*` ids. Important examples:

- The `refs` array around the "count" / "references-after-picks" checks.
- "Owned favorite" on the Cotton On top, "Liked reference" on the Halo tee.
- Drawer / queue / dismiss / save / visit / purchase-approval flows that click `[data-product='halo-tee']`, `cottonon-bomber`, `maven-wideleg`, `alpine-vest`.
- `priceLine(byId("halo-tee")) === "Price not verified"` and `byId("halo-tee").price === null` are no longer true. The live Halo pick is $51 with a $64 compare-at. Retarget those assertions at the new facts, or at a fixture whose price is still null.
- `variantFacts(byId("cottonon-blue-top"))[0].price === null` is also no longer true for the live pick.
- `sizeGate(byId("halo-tee"))` currently expects an unknown-size failure. The live Halo pick still has no confirmed Vuori size, but `size_availability` is no longer the string `"unknown"`. Re-read `sizeGate()` and assert the actual gate result.
- Copy that says "the six references", "None of the six references pass it, because size stock is unknown", "Synthetic ids · not part of the six references", and "A personal edit of six references" needs a pass. Keep the synthetic demo-scenario sandbox separate. Do not imply the loved live-link pieces have unknown prices.
- `DEMO_UNIT_CENTS` and `SWATCH` at the top of `app.js` are keyed to the old ids. Copy the existing swatch hexes onto the `real-*` ids (`#1f3fbf`, `#c8c9cc`, `#c5d5e0`, `#f3efe6`, `#191919`, `#5c6166`). Do not invent new demo prices for pieces that now have a real `price` on the pick. If `DEMO_UNIT_CENTS` is only a fallback for null-price references, it can stay unused for these six.

## Display rules for the six loved live-link pieces

Today, anything that is not `relationship === "muse_proposal"` is treated as a reference: the card gets `relLabel(p) + " · Reference only"`, the retailer link is omitted on the card, and the drawer heading is "Why This Reference". That is wrong for these six now that they have live US URLs and current prices.

For `user_owned` and `user_liked_reference` pieces that have a verified `product_url` and a numeric `price`:

- Keep the "Owned favorite" / "Liked reference" label. Do not add "New from Muse".
- Do not append "Reference only" just because they are not Muse proposals. If you still use a reference suffix, key it off `reference_only === true`, which is `false` on these six.
- Show the official retailer link, the current price, and the compare-at when `evidence.compare_at_price` is present, using the same `$51 $64` price-row pattern already used for markdown Muse picks.
- Show `why_muse_picked`, including the Cotton On XS stock notes that are already in those fields.
- Place these six first on the rack, in the order they appear in `NIGHTLY_PICKS.json`.

Do not treat her Cotton On XS as a Vuori size. The Vuori picks already record that her Vuori size is unknown.

## Out of scope

- Do not edit `NIGHTLY_PICKS.json`.
- Do not delete or blank `REAL_PRODUCT_EXAMPLES.json`.
- Do not download or rebase retailer photos into `assets/`.
- Do not invent prices, URLs, or sizes.
- No backend, auth, payment capture, or public republishing of retailer images.

## Done when

1. Reloading `rack/index.html` after `python3 rack/build.py` shows the six `real-*` loved pieces with live links and current prices, and does not show the six original reference cards.
2. `python3 rack/test_build.py` passes.
3. The in-page self-test, if you still ship it, passes against the new ids and facts.
4. `REAL_PRODUCT_EXAMPLES.json` is still on disk for training, and a public/hosted catalog export still strips retailer hotlinks.
