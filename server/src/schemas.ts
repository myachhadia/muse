import { z } from "zod";
import { CATEGORY_LIST, canonicalCategory, canonicalSubcategory } from "./categories.ts";

const httpUrl = z
  .string()
  .trim()
  .max(2000)
  .refine((value) => {
    try {
      const url = new URL(value);
      return url.protocol === "http:" || url.protocol === "https:";
    } catch {
      return false;
    }
  }, "Use an http or https URL");

export const moneySchema = z.object({
  amount: z.string().regex(/^\d{1,8}(\.\d{1,2})?$/),
  currency: z.string().regex(/^[A-Z]{3}$/),
});

export const labelSchema = z.string().trim().min(1).max(80);

export const categorySchema = z.string().trim().min(1).max(80).transform((value, ctx) => {
  const canonical = canonicalCategory(value);
  if (!canonical) {
    ctx.addIssue({ code: "custom", message: `category must be one of: ${CATEGORY_LIST}` });
    return z.NEVER;
  }
  return canonical;
});

const subcategorySchema = z.string().trim().min(1).max(80).nullable().optional();

export const tasteSummarySchema = z.object({
  summary: z.string().trim().max(2000),
});

export const emptyInputSchema = z.object({});

export const brandNameSchema = z.object({ name: labelSchema });
export const styleNameSchema = brandNameSchema;

const httpsUrl = z.string().trim().max(2000).refine((value) => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}, "Use an https URL");

export const saveItemSchema = z.object({
  url: httpUrl,
  title: z.string().trim().min(1).max(200),
  price: moneySchema.nullable().optional(),
  image_url: httpUrl.nullable().optional(),
  image_urls: z.array(httpsUrl).max(8).optional(),
  brand_name: labelSchema.nullable().optional(),
  category: categorySchema.nullable().optional(),
  subcategory: subcategorySchema,
}).transform((value) => ({
  ...value,
  subcategory: storedSubcategory(value.category ?? null, value.subcategory),
}));

const reasonChip = z.string().trim().min(1).max(80);

export const isoTimestamp = z.string().trim().refine((value) => {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return false;
  return !Number.isNaN(Date.parse(value));
}, "Use an ISO-8601 timestamp");

export const dismissItemSchema = z
  .object({
    item_id: z.uuid().optional(),
    url: httpUrl.optional(),
    title: z.string().trim().min(1).max(200).optional(),
    reason: z.string().trim().min(1).max(500),
    reasons: z.array(reasonChip).max(12).optional(),
    note: z.string().trim().max(1000).optional(),
  })
  .refine((value) => Boolean(value.item_id || value.url), {
    message: "Provide item_id or url",
  });

export const recommendationItemSchema = z.object({
  url: httpUrl,
  title: z.string().trim().min(1).max(200),
  brand: labelSchema.nullable().optional(),
  price: moneySchema.nullable().optional(),
  image_url: httpUrl.nullable().optional(),
  image_urls: z.array(httpsUrl).max(8).optional(),
  category: categorySchema,
  subcategory: subcategorySchema,
  why_picked: z.string().trim().min(1).max(500),
  source: z.string().trim().min(1).max(120),
  expires_at: isoTimestamp.nullable().optional(),
  available_size: z.string().trim().min(1).max(40).nullable().optional(),
  available_color: z.string().trim().min(1).max(80).nullable().optional(),
  availability_confirmed_at: isoTimestamp.nullable().optional(),
});

export const addRecommendationsSchema = z.object({
  contract_version: z.number().int().optional(),
  items: z.array(recommendationItemSchema.transform((item) => ({
    ...item,
    subcategory: storedSubcategory(item.category, item.subcategory),
  }))).min(1).max(25),
});

function storedSubcategory(category: string | null, subcategory: string | null | undefined): string | null | undefined {
  if (subcategory === undefined) return undefined;
  if (subcategory == null || subcategory === "") return null;
  return canonicalSubcategory(category, subcategory);
}

export const clearRecommendationsSchema = z.object({});

export const listFeedbackSchema = z.object({
  since: isoTimestamp.optional(),
  before: isoTimestamp.optional(),
  unread_only: z.boolean().optional(),
});

export const markFeedbackLearnedSchema = z
  .object({
    ids: z.array(z.uuid()).min(1).max(100).optional(),
    until: isoTimestamp.optional(),
  })
  .refine((value) => Boolean(value.ids?.length || value.until), {
    message: "Provide ids or until",
  });

export const recordPurchaseSchema = z
  .object({
    item_id: z.uuid().optional(),
    url: httpUrl.optional(),
    title: z.string().trim().min(1).max(200).optional(),
    note: z.string().trim().max(1000).optional(),
  })
  .refine((value) => Boolean(value.item_id || value.url), {
    message: "Provide item_id or url",
  });

export const closetItemSchema = z.object({
  title: z.string().trim().min(1).max(200),
  url: httpUrl.nullable().optional(),
  note: z.string().trim().max(1000).optional(),
  item_id: z.uuid().nullable().optional(),
  purchase_record_id: z.uuid().nullable().optional(),
});

export const storefrontSchema = z.object({
  limit: z.number().int().min(1).max(120).optional(),
});

export type SaveItemInput = z.infer<typeof saveItemSchema>;
export type DismissItemInput = z.infer<typeof dismissItemSchema>;
export type RecordPurchaseInput = z.infer<typeof recordPurchaseSchema>;
export type ClosetItemInput = z.infer<typeof closetItemSchema>;
export type RecommendationItemInput = z.infer<typeof recommendationItemSchema>;
export type AddRecommendationsInput = z.infer<typeof addRecommendationsSchema>;
export type ListFeedbackInput = z.infer<typeof listFeedbackSchema>;

export function normalizeLabel(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}
