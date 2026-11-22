/** Storefront category labels. These are the exact strings stored on new rows. */

export const STORE_CATEGORIES: { name: string; subcategories: string[] }[] = [
  { name: "Dresses", subcategories: ["Mini", "Midi", "Maxi", "Sweater Dresses", "Going Out"] },
  { name: "Tops", subcategories: ["Long Sleeve", "Short Sleeve", "Tanks & Camis", "Blouses & Shirts", "Bodysuits", "Going Out"] },
  { name: "Sweaters & Knits", subcategories: ["Crewnecks", "V-Necks", "Turtlenecks & Mock Necks", "Cardigans", "Quarter & Half Zips", "Knit Tops"] },
  { name: "Jeans", subcategories: ["Straight", "Wide Leg", "Flare & Bootcut", "Skinny", "Baggy"] },
  { name: "Pants", subcategories: ["Trousers", "Wide Leg", "Joggers & Lounge", "Leggings"] },
  { name: "Skirts & Shorts", subcategories: ["Mini Skirts", "Midi & Maxi Skirts", "Skorts", "Shorts"] },
  { name: "Outerwear", subcategories: ["Jackets", "Coats & Trenches", "Blazers", "Vests", "Bombers & Leather"] },
  { name: "Activewear", subcategories: ["Tops & Bras", "Leggings", "Hoodies & Zips", "Jackets"] },
  { name: "Sets & Matching", subcategories: [] },
  { name: "Accessories", subcategories: ["Hats", "Bags", "Belts", "Other"] },
];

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

export function canonicalSubcategory(category: string, value: string): string | null {
  const key = categoryKey(value);
  if (!key) return null;
  const entry = STORE_CATEGORIES.find((row) => row.name === category);
  if (!entry) return null;
  return entry.subcategories.find((name) => categoryKey(name) === key) ?? null;
}

export const CATEGORY_LIST = CATEGORY_NAMES.join(", ");
