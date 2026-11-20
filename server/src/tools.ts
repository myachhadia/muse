import type {
  Brand,
  ClosetItem,
  PurchaseRecord,
  Storefront,
  StorefrontItem,
  Style,
  TasteSummary,
  UserItem,
} from "../../supabase/types.ts";
import { NotFoundError, type UserDb } from "./db.ts";
import {
  normalizeLabel,
  type ClosetItemInput,
  type DismissItemInput,
  type RecordPurchaseInput,
  type SaveItemInput,
} from "./schemas.ts";

const storefrontNotes = {
  price: "null means unknown",
  stock: "unknown",
  reviews: "unknown",
  buyable: "false until suitable-size availability is known",
  retailer_page: "opening the link is not a purchase",
} as const;

export async function getTasteSummary(db: UserDb): Promise<TasteSummary> {
  const row = await db.getProfile();
  if (!row) return { summary: "", updated_at: null };
  return { summary: row.taste_summary, updated_at: row.updated_at };
}

export async function updateTasteSummary(db: UserDb, summary: string): Promise<TasteSummary> {
  const row = await db.upsertProfile(summary);
  return { summary: row.taste_summary, updated_at: row.updated_at };
}

export async function listBrands(db: UserDb): Promise<Brand[]> {
  return sortByName(await db.listBrands());
}

export async function addBrand(db: UserDb, name: string): Promise<{ brand: Brand; already_present: boolean }> {
  const label = normalizeLabel(name);
  const existing = (await db.listBrands()).find((brand) => brand.name.toLowerCase() === label.toLowerCase());
  if (existing) return { brand: existing, already_present: true };
  return { brand: await db.insertBrand(label), already_present: false };
}

export async function removeBrand(db: UserDb, name: string): Promise<{ removed: boolean; name: string }> {
  const label = normalizeLabel(name);
  const existing = (await db.listBrands()).find((brand) => brand.name.toLowerCase() === label.toLowerCase());
  if (!existing) return { removed: false, name: label };
  await db.deleteBrand(existing.id);
  return { removed: true, name: existing.name };
}

export async function listStyles(db: UserDb): Promise<Style[]> {
  return sortByName(await db.listStyles());
}

export async function addStyle(db: UserDb, name: string): Promise<{ style: Style; already_present: boolean }> {
  const label = normalizeLabel(name);
  const existing = (await db.listStyles()).find((style) => style.name.toLowerCase() === label.toLowerCase());
  if (existing) return { style: existing, already_present: true };
  return { style: await db.insertStyle(label), already_present: false };
}

export async function removeStyle(db: UserDb, name: string): Promise<{ removed: boolean; name: string }> {
  const label = normalizeLabel(name);
  const existing = (await db.listStyles()).find((style) => style.name.toLowerCase() === label.toLowerCase());
  if (!existing) return { removed: false, name: label };
  await db.deleteStyle(existing.id);
  return { removed: true, name: existing.name };
}

export async function saveItem(db: UserDb, input: SaveItemInput): Promise<{ item: UserItem; saved: true }> {
  const existing = await db.findItemByUrl(input.url);
  const item = existing
    ? await db.updateItem(existing.id, {
        title: input.title,
        image_url: input.image_url,
        brand_name: input.brand_name,
        price: input.price,
      })
    : await db.insertItem({
        url: input.url,
        title: input.title,
        price: input.price ?? null,
        image_url: input.image_url ?? null,
        brand_name: input.brand_name ?? null,
      });
  await db.insertSave(item.id);
  return { item, saved: true };
}

export async function dismissItem(
  db: UserDb,
  input: DismissItemInput,
): Promise<{ item_id: string; reason: string; dismissed: true }> {
  const item = await resolveItem(db, input);
  const dismissal = await db.upsertDismissal(item.id, input.reason);
  return { item_id: dismissal.item_id, reason: dismissal.reason, dismissed: true };
}

export async function listSaved(db: UserDb): Promise<{
  items: (UserItem & { saved: true; dismissed: boolean; dismissal_reason: string | null })[];
}> {
  const [items, saves, dismissals] = await Promise.all([db.listItems(), db.listSaves(), db.listDismissals()]);
  const byId = new Map(items.map((item) => [item.id, item]));
  const dismissed = new Map(dismissals.map((row) => [row.item_id, row.reason]));
  const saved = saves
    .map((row) => {
      const item = byId.get(row.item_id);
      if (!item) return null;
      return {
        ...item,
        saved: true as const,
        dismissed: dismissed.has(item.id),
        dismissal_reason: dismissed.get(item.id) ?? null,
      };
    })
    .filter((item) => item !== null);
  return { items: saved };
}

export async function getStorefront(db: UserDb, limit = 50): Promise<Storefront> {
  const [taste, brands, styles, items, saves, dismissals] = await Promise.all([
    getTasteSummary(db),
    listBrands(db),
    listStyles(db),
    db.listItems(),
    db.listSaves(),
    db.listDismissals(),
  ]);
  return {
    taste_summary: taste.summary,
    brands: brands.map((brand) => brand.name),
    styles: styles.map((style) => style.name),
    items: rankStorefront({
      items,
      savedIds: new Set(saves.map((row) => row.item_id)),
      dismissedIds: new Set(dismissals.map((row) => row.item_id)),
      brands: brands.map((brand) => brand.name),
      styles: styles.map((style) => style.name),
      limit,
    }),
    notes: storefrontNotes,
  };
}

export function rankStorefront(input: {
  items: UserItem[];
  savedIds: Set<string>;
  dismissedIds: Set<string>;
  brands: string[];
  styles: string[];
  limit: number;
}): StorefrontItem[] {
  const brands = input.brands.map((brand) => brand.toLowerCase());
  const styles = input.styles.map((style) => style.toLowerCase()).filter((style) => style.length >= 3);
  return input.items
    .filter((item) => !input.dismissedIds.has(item.id))
    .map((item) => {
      const title = item.title.toLowerCase();
      const brand = item.brand_name?.toLowerCase() ?? "";
      let score = 0;
      if (brands.some((name) => name === brand || title.includes(name))) score += 2;
      if (styles.some((name) => title.includes(name))) score += 1;
      if (input.savedIds.has(item.id)) score += 1;
      return { item, score };
    })
    .sort((left, right) => right.score - left.score || right.item.created_at.localeCompare(left.item.created_at))
    .slice(0, input.limit)
    .map(({ item }) => ({
      ...item,
      saved: input.savedIds.has(item.id),
      stock: null,
      reviews: null,
      rating: null,
      buyable: { ok: false as const, reason: "availability_unknown" as const },
    }));
}

export async function recordPurchase(db: UserDb, input: RecordPurchaseInput): Promise<PurchaseRecord> {
  const item = await resolveItem(db, input);
  const row = await db.insertPurchase(item.id, input.note ?? "");
  return {
    ...row,
    order_placed: false,
    payment_captured: false,
  };
}

export async function addClosetItem(db: UserDb, input: ClosetItemInput): Promise<ClosetItem> {
  if (input.item_id) {
    const item = await db.findItemById(input.item_id);
    if (!item) throw new NotFoundError("Item");
  }
  if (input.purchase_record_id) {
    const purchase = await db.findPurchase(input.purchase_record_id);
    if (!purchase) throw new NotFoundError("Purchase record");
  }
  return db.insertCloset({
    title: input.title,
    url: input.url ?? null,
    note: input.note ?? "",
    item_id: input.item_id ?? null,
    purchase_record_id: input.purchase_record_id ?? null,
  });
}

export async function listClosetItems(db: UserDb): Promise<{ items: ClosetItem[] }> {
  return { items: await db.listCloset() };
}

async function resolveItem(
  db: UserDb,
  input: { item_id?: string; url?: string; title?: string },
): Promise<UserItem> {
  if (input.item_id) {
    const item = await db.findItemById(input.item_id);
    if (!item) throw new NotFoundError("Item");
    return item;
  }
  if (!input.url) throw new NotFoundError("Item");
  const existing = await db.findItemByUrl(input.url);
  if (existing) return existing;
  if (!input.title) throw new NotFoundError("Item title");
  return db.insertItem({
    url: input.url,
    title: input.title,
    price: null,
    image_url: null,
    brand_name: null,
  });
}

function sortByName<T extends { name: string }>(rows: T[]): T[] {
  return [...rows].sort((left, right) => left.name.localeCompare(right.name));
}
