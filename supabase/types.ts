/**
 * Shared contract for the Muse Worker and the later web app.
 * Unknown prices, stock, and reviews stay unknown. Nothing here is a payment.
 */

export interface Money {
  amount: string;
  currency: string;
}

export type ItemSource = "user" | "affiliate" | "bot";

/** A product row. `bot` rows are recommendations that person's bot wrote. */
export interface UserItem {
  id: string;
  source: ItemSource;
  /** Null for items the person or their bot added. Reserved for a later affiliate feed id. */
  external_id: string | null;
  url: string;
  title: string;
  /** Null means the price is unknown. */
  price: Money | null;
  image_url: string | null;
  /** Extra https retailer angles. The first is the primary when image_url is one of them. */
  image_urls?: string[];
  brand_name: string | null;
  category: string | null;
  /** Storefront pill under category. Null when unknown. */
  subcategory: string | null;
  why_picked: string | null;
  recommendation_source: string | null;
  /** When this is in the past, the recommendation is off the storefront. */
  expires_at: string | null;
  /**
   * Size confirmed on the retailer page for this pick. Null when not confirmed.
   * This is not a guess and it does not make the piece buyable.
   */
  available_size?: string | null;
  /** Color confirmed on the retailer page for this pick. Null when not confirmed. */
  available_color?: string | null;
  /** ISO-8601 time the size and color were checked. Null when not confirmed. */
  availability_confirmed_at?: string | null;
  /** OAuth client that wrote this pick. Null when unknown or the person added it. */
  agent_client_id?: string | null;
  /** Registered agent name, or the client id host. Null when unknown or the person added it. */
  agent_name?: string | null;
  /** OAuth grant that wrote this pick. Null when unknown or the person added it. */
  agent_grant_id?: string | null;
  created_at: string;
}

export interface LearnedGroup {
  signals: string[];
  count: number;
}

/** Recent reasons, grouped so the next recommendations can use them. */
export interface LearnedPreferences {
  brands: (LearnedGroup & { brand: string })[];
  categories: (LearnedGroup & { category: string })[];
  prices: (LearnedGroup & { price: string })[];
}

export interface TasteSummary {
  summary: string;
  /** The person's own words. Null until they write them. Agents do not replace this. */
  own_words: string | null;
  updated_at: string | null;
  /** The person's first name when they set one. Null when they have not. */
  first_name: string | null;
  learned: LearnedPreferences;
}

export type FeedbackAction = "save" | "unsave" | "dismiss" | "purchase" | "closet_add" | "like" | "rating" | "context";

/** One reaction. `purchase` is an approval note, not an order. */
export interface FeedbackEvent {
  id: string;
  /** Null for a context note, which is not about one piece. */
  item_id: string | null;
  action: FeedbackAction;
  reason: string;
  /** Reason chips. Empty when the person did not pick any. */
  reasons: string[];
  note: string;
  created_at: string;
  /** Set again when this person edits the reason. Null on rows written before that column existed. */
  updated_at?: string | null;
  /** Null until a reader with no per-agent record marks this reaction learned. */
  agent_read_at?: string | null;
  /** Grant that wrote the piece, copied when the person reacted. */
  agent_grant_id?: string | null;
  /** Grant that wrote this reaction. Null when the person wrote it. */
  actor_grant_id?: string | null;
}

export interface Brand {
  id: string;
  name: string;
  created_at: string;
  /** Grant that added this name. Null when the person added it. */
  actor_grant_id?: string | null;
}

export interface Style {
  id: string;
  name: string;
  created_at: string;
  /** Grant that added this name. Null when the person added it. */
  actor_grant_id?: string | null;
}

export interface Dismissal {
  id: string;
  item_id: string;
  reason: string;
  created_at: string;
}

/** Stored row. There is no charge, order id, or card column. */
export interface PurchaseRecordRow {
  id: string;
  item_id: string;
  note: string;
  recorded_at: string;
  kind: "approval";
}

/**
 * Tool response for a purchase note. The false fields are not stored.
 * They tell the caller this record did not place an order or take payment.
 */
export interface PurchaseRecord extends PurchaseRecordRow {
  order_placed: false;
  payment_captured: false;
}

export interface ClosetItem {
  id: string;
  item_id: string | null;
  purchase_record_id: string | null;
  title: string;
  url: string | null;
  note: string;
  created_at: string;
}

export interface StorefrontItem extends UserItem {
  saved: boolean;
  /** True when the person added this piece themselves. A strong like. Do not overwrite it. */
  user_added: boolean;
  stock: null;
  reviews: null;
  rating: null;
  buyable: { ok: false; reason: "availability_unknown" };
}

/** A scan the person asked for and the bot has not answered with new picks yet. */
export interface PendingScan {
  requested_at: string;
  count: number;
  category: string;
  max_price: number | null;
  stores: string[];
  note: string;
}

export interface Storefront {
  taste_summary: string;
  brands: string[];
  styles: string[];
  /** Always the person's own bot recommendations. There is no shared catalog. */
  feed: "recommendations";
  empty: boolean;
  items: StorefrontItem[];
  /** Active pieces on the account. `items` is only the newest page. */
  total_active_items: number;
  /** Set until add_recommendations writes the picks this person asked for. */
  pending_scan: PendingScan | null;
  notes: {
    price: "null means unknown";
    stock: "unknown";
    reviews: "unknown";
    buyable: "false until suitable-size availability is known";
    retailer_page: "opening the link is not a purchase";
  };
}

/** Later feed. Slice 1 has no client and does not download retailer photos. */
export interface AffiliateOffer {
  externalId: string;
  url: string;
  title: string;
  price: Money | null;
  imageUrl: string | null;
}

/**
 * Later feed client. It must not write taste, brands, styles, saves,
 * dismissals, purchase records, closet rows, or approvals.
 */
export interface AffiliateFeed {
  pull(input: { brand?: string; style?: string }): Promise<readonly AffiliateOffer[]>;
}

/**
 * Later payment provider. Slice 1 does not call this.
 * Purchases happen on retailer sites. Muse does not capture cards.
 */
export interface PaymentProvider {
  readonly name: "stripe";
}
