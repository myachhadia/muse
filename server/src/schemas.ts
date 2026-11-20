import { z } from "zod";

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

export const tasteSummarySchema = z.object({
  summary: z.string().trim().max(2000),
});

export const emptyInputSchema = z.object({});

export const brandNameSchema = z.object({ name: labelSchema });
export const styleNameSchema = brandNameSchema;

export const saveItemSchema = z.object({
  url: httpUrl,
  title: z.string().trim().min(1).max(200),
  price: moneySchema.nullable().optional(),
  image_url: httpUrl.nullable().optional(),
  brand_name: labelSchema.nullable().optional(),
});

export const dismissItemSchema = z
  .object({
    item_id: z.uuid().optional(),
    url: httpUrl.optional(),
    title: z.string().trim().min(1).max(200).optional(),
    reason: z.string().trim().min(1).max(500),
  })
  .refine((value) => Boolean(value.item_id || value.url), {
    message: "Provide item_id or url",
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
  limit: z.number().int().min(1).max(100).optional(),
});

export type SaveItemInput = z.infer<typeof saveItemSchema>;
export type DismissItemInput = z.infer<typeof dismissItemSchema>;
export type RecordPurchaseInput = z.infer<typeof recordPurchaseSchema>;
export type ClosetItemInput = z.infer<typeof closetItemSchema>;

export function normalizeLabel(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}
