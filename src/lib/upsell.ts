/**
 * Cart upsell suggestions for the guest booth. Pure — no I/O.
 *
 * Only items a guest can add with one tap are suggested: available, in stock,
 * in an active category, and with no required modifier group. Anything that
 * needs a choice (washers on a spirit, a presentation) is left to the menu.
 */

import type { CartLine, MenuCategory, MenuItem } from "@/lib/types";

export interface UpsellSettings {
  enabled: boolean;
  /** Alcoholic drinks in the cart before water is suggested (responsible service). */
  waterAfterDrinks: number;
  maxSuggestions: number;
}

export const DEFAULT_UPSELL_SETTINGS: UpsellSettings = {
  enabled: true,
  waterAfterDrinks: 3,
  maxSuggestions: 3,
};

/** Reads the venue's optional upsell fields, falling back to the defaults. */
export function upsellSettingsFrom(
  sla: { upsellEnabled?: boolean; upsellWaterAfterDrinks?: number; upsellMaxSuggestions?: number } | undefined,
): UpsellSettings {
  return {
    enabled: sla?.upsellEnabled ?? DEFAULT_UPSELL_SETTINGS.enabled,
    waterAfterDrinks: sla?.upsellWaterAfterDrinks ?? DEFAULT_UPSELL_SETTINGS.waterAfterDrinks,
    maxSuggestions: sla?.upsellMaxSuggestions ?? DEFAULT_UPSELL_SETTINGS.maxSuggestions,
  };
}

export interface UpsellSuggestion {
  item: MenuItem;
  reason: "water" | "mixer" | "popular";
}

function isOneTap(item: MenuItem, categories: Map<string, MenuCategory>): boolean {
  const category = categories.get(item.categoryId);
  if (!category || !category.isActive) return false;
  return !category.modifierGroups.some((group) => group.isActive && group.required);
}

/** Plain water only — "Tonic Water" is a mixer, not water. */
function isPlainWater(name: string): boolean {
  const lower = name.toLowerCase();
  return /\bwater\b/.test(lower) && !lower.includes("tonic");
}

function isSellable(item: MenuItem): boolean {
  return item.isAvailable && item.inventory > 0;
}

function rank(a: MenuItem, b: MenuItem): number {
  const popular = (item: MenuItem) => (item.tags.includes("popular") ? 0 : 1);
  return popular(a) - popular(b) || a.price - b.price || a.name.localeCompare(b.name);
}

export function suggestUpsells(
  cart: CartLine[],
  items: MenuItem[],
  categories: MenuCategory[],
  settings: UpsellSettings = DEFAULT_UPSELL_SETTINGS,
): UpsellSuggestion[] {
  if (!settings.enabled) return [];
  const limit = settings.maxSuggestions;
  const categoryById = new Map(categories.map((c) => [c.id, c]));
  const inCart = new Set(cart.map((line) => line.menuItem.id));

  const alcoholicDrinks = cart
    .filter((line) => line.menuItem.isAlcoholic)
    .reduce((sum, line) => sum + line.quantity, 0);
  const hasSoftDrink = cart.some((line) => !line.menuItem.isAlcoholic);
  const hasWater = cart.some((line) => isPlainWater(line.menuItem.name));

  const candidates = items.filter(
    (item) => !inCart.has(item.id) && isSellable(item) && isOneTap(item, categoryById),
  );
  const soft = candidates.filter((item) => !item.isAlcoholic).sort(rank);

  const picked: UpsellSuggestion[] = [];
  const seen = new Set<string>();
  const take = (list: MenuItem[], reason: UpsellSuggestion["reason"]) => {
    for (const item of list) {
      if (picked.length >= limit) return;
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      picked.push({ item, reason });
    }
  };

  // 1. Water once the guest has a few drinks in and none on the cart yet.
  if (alcoholicDrinks >= settings.waterAfterDrinks && !hasWater) {
    take(soft.filter((item) => isPlainWater(item.name)), "water");
  }
  // 2. Mixers and soft drinks for a spirit-only cart.
  if (alcoholicDrinks > 0 && !hasSoftDrink) {
    take(soft, "mixer");
  }
  // 3. Otherwise, popular one-tap items the guest hasn't ordered.
  take([...candidates].sort(rank), "popular");

  return picked;
}
