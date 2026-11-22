/** Storefront category labels. These are the exact strings stored on new rows. */

import storeCategories from "../../shared/store-categories.json" with { type: "json" };

type StoreSubcategory = { name: string; slug: string };
type StoreCategory = { name: string; slug: string; subcategories: StoreSubcategory[] };

export const STORE_CATEGORIES: StoreCategory[] = storeCategories.categories;
export const FALLBACK_SUBCATEGORY = storeCategories.fallbackSubcategory;
const SUBCATEGORY_ALIASES: Record<string, Record<string, string>> = storeCategories.aliases;

export const CATEGORY_NAMES = STORE_CATEGORIES.map((entry) => entry.name);

const CATEGORY_ALIASES: Record<string, string> = {
  denim: "Jeans",
  jean: "Jeans",
  jeans: "Jeans",
};

export function categoryKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function canonicalCategory(value: string): string | null {
  const key = categoryKey(value);
  if (!key) return null;
  if (CATEGORY_ALIASES[key]) return CATEGORY_ALIASES[key];
  return CATEGORY_NAMES.find((name) => categoryKey(name) === key) ?? null;
}

export function canonicalSubcategory(category: string | null, value: string): string | null {
  const key = categoryKey(value);
  if (!key) return null;
  const name = category ? (canonicalCategory(category) ?? category) : "";
  const entry = STORE_CATEGORIES.find((row) => row.name === name);
  if (entry) {
    const direct = entry.subcategories.find((sub) => categoryKey(sub.name) === key);
    if (direct) return direct.name;
    const aliases = SUBCATEGORY_ALIASES[entry.name] || {};
    for (const [alias, target] of Object.entries(aliases)) {
      if (categoryKey(alias) === key) return target;
    }
  }
  return FALLBACK_SUBCATEGORY;
}

export function subcategoryGuide(): string {
  return STORE_CATEGORIES.map((entry) => `${entry.name}: ${entry.subcategories.map((sub) => sub.name).join(", ")}`).join(". ");
}

export const CATEGORY_LIST = CATEGORY_NAMES.join(", ");
