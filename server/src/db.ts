import type { Brand, ClosetItem, Dismissal, Money, PurchaseRecordRow, Style, UserItem } from "../../supabase/types.ts";

export class QueryError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

export class NotFoundError extends Error {
  constructor(readonly what: string) {
    super(what);
  }
}

export interface ItemPatch {
  title?: string;
  image_url?: string | null;
  brand_name?: string | null;
  /** Undefined leaves the stored price alone. Null clears it. */
  price?: Money | null;
}

export interface NewItem {
  url: string;
  title: string;
  price: Money | null;
  image_url: string | null;
  brand_name: string | null;
}

export interface NewClosetItem {
  title: string;
  url: string | null;
  note: string;
  item_id: string | null;
  purchase_record_id: string | null;
}

/** Per-user data access. Implementations must not bypass row level security. */
export interface UserDb {
  getProfile(): Promise<{ taste_summary: string; updated_at: string } | null>;
  upsertProfile(summary: string): Promise<{ taste_summary: string; updated_at: string }>;
  listBrands(): Promise<Brand[]>;
  insertBrand(name: string): Promise<Brand>;
  deleteBrand(id: string): Promise<boolean>;
  listStyles(): Promise<Style[]>;
  insertStyle(name: string): Promise<Style>;
  deleteStyle(id: string): Promise<boolean>;
  listItems(): Promise<UserItem[]>;
  findItemById(id: string): Promise<UserItem | null>;
  findItemByUrl(url: string): Promise<UserItem | null>;
  insertItem(input: NewItem): Promise<UserItem>;
  updateItem(id: string, patch: ItemPatch): Promise<UserItem>;
  listSaves(): Promise<{ item_id: string; created_at: string }[]>;
  insertSave(itemId: string): Promise<void>;
  listDismissals(): Promise<Dismissal[]>;
  upsertDismissal(itemId: string, reason: string): Promise<Dismissal>;
  insertPurchase(itemId: string, note: string): Promise<PurchaseRecordRow>;
  findPurchase(id: string): Promise<{ id: string } | null>;
  listCloset(): Promise<ClosetItem[]>;
  insertCloset(input: NewClosetItem): Promise<ClosetItem>;
}
