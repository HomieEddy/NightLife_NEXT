import { describe, it, expect } from "vitest";
import { DEFAULT_UPSELL_SETTINGS, suggestUpsells, upsellSettingsFrom, type UpsellSettings } from "./upsell";
import type { CartLine, MenuCategory, MenuItem, ModifierGroup } from "./types";

const washers: ModifierGroup = {
  id: "g-washers", name: "Washers", kind: "washer", required: true, maxSelections: 2, isActive: true, options: [],
};
const presentation: ModifierGroup = {
  id: "g-pres", name: "Presentation", kind: "presentation", required: false, maxSelections: 1, isActive: true, options: [],
};

const categories: MenuCategory[] = [
  { id: "cat-gin", venueId: "v", name: "Gin", description: "", sortOrder: 1, isActive: true, modifierGroups: [washers, presentation] },
  { id: "cat-champagne", venueId: "v", name: "Champagne", description: "", sortOrder: 2, isActive: true, modifierGroups: [presentation] },
  { id: "cat-washers", venueId: "v", name: "Washers", description: "", sortOrder: 3, isActive: true, modifierGroups: [] },
];

function item(patch: Partial<MenuItem> & { id: string; name: string }): MenuItem {
  return {
    categoryId: "cat-washers",
    description: "",
    price: 5,
    icon: "washer",
    tags: [],
    isAvailable: true,
    inventory: 10,
    isAlcoholic: false,
    allergens: [],
    ...patch,
  };
}

const gin = item({ id: "mi-gin", name: "Hendrick's", categoryId: "cat-gin", price: 210, icon: "gin", isAlcoholic: true });
const dom = item({ id: "mi-dom", name: "Dom Pérignon", categoryId: "cat-champagne", price: 320, icon: "champagne", isAlcoholic: true, tags: ["popular"] });
const tonic = item({ id: "mi-tonic", name: "Tonic Water", price: 4 });
const coke = item({ id: "mi-coke", name: "Coca-Cola", price: 4, tags: ["popular"] });
const water = item({ id: "mi-water", name: "Spring Water 12-pack", price: 20 });
const redbull = item({ id: "mi-redbull", name: "Red Bull", price: 5, tags: ["popular"] });
const all = [gin, dom, tonic, coke, water, redbull];

function line(menuItem: MenuItem, quantity = 1): CartLine {
  return { lineId: `l-${menuItem.id}`, menuItem, quantity, modifiers: [] };
}

describe("suggestUpsells", () => {
  it("suggests mixers for a spirit-only cart, popular first", () => {
    const result = suggestUpsells([line(gin)], all, categories);
    expect(result.map((s) => s.item.id)).toEqual(["mi-coke", "mi-redbull", "mi-tonic"]);
    expect(result.every((s) => s.reason === "mixer")).toBe(true);
  });

  it("never suggests an item that already sits in the cart", () => {
    const result = suggestUpsells([line(gin), line(coke)], all, categories);
    expect(result.map((s) => s.item.id)).not.toContain("mi-coke");
  });

  it("does not suggest items that need a required modifier choice", () => {
    const result = suggestUpsells([], [gin, dom], categories);
    expect(result.map((s) => s.item.id)).toEqual(["mi-dom"]);
  });

  it("skips sold-out, unavailable and inactive-category items", () => {
    const soldOut = item({ id: "mi-x", name: "Sold out soda", tags: ["popular"], inventory: 0 });
    const off = item({ id: "mi-y", name: "Off soda", tags: ["popular"], isAvailable: false });
    const hiddenCat = item({ id: "mi-z", name: "Hidden", categoryId: "cat-hidden" });
    const cats = [...categories, { ...categories[2], id: "cat-hidden", isActive: false }];
    const result = suggestUpsells([line(gin)], [soldOut, off, hiddenCat], cats);
    expect(result).toEqual([]);
  });

  it("nudges water once the guest has three alcoholic drinks", () => {
    const result = suggestUpsells([line(gin, 3)], all, categories);
    expect(result[0]).toMatchObject({ reason: "water" });
    expect(result[0].item.id).toBe("mi-water");
  });

  it("does not treat tonic water as plain water for the nudge", () => {
    const result = suggestUpsells([line(gin, 3)], [gin, tonic, water], categories);
    expect(result[0].item.id).toBe("mi-water");
  });

  it("does not nudge water when one is already in the cart", () => {
    const result = suggestUpsells([line(gin, 3), line(water)], all, categories);
    expect(result.some((s) => s.reason === "water")).toBe(false);
  });

  it("falls back to popular one-tap items when there are no spirits", () => {
    const result = suggestUpsells([line(coke)], [coke, redbull, tonic, dom], categories);
    expect(result.map((s) => s.reason)).toEqual(["popular", "popular", "popular"]);
    expect(result.map((s) => s.item.id)).toEqual(["mi-redbull", "mi-dom", "mi-tonic"]);
  });

  it("respects the limit", () => {
    const one: UpsellSettings = { ...DEFAULT_UPSELL_SETTINGS, maxSuggestions: 1 };
    expect(suggestUpsells([line(gin)], all, categories, one)).toHaveLength(1);
  });

  it("returns nothing when upsells are turned off", () => {
    const off: UpsellSettings = { ...DEFAULT_UPSELL_SETTINGS, enabled: false };
    expect(suggestUpsells([line(gin)], all, categories, off)).toEqual([]);
  });

  it("uses the configured water threshold", () => {
    const early: UpsellSettings = { ...DEFAULT_UPSELL_SETTINGS, waterAfterDrinks: 2 };
    expect(suggestUpsells([line(gin, 2)], all, categories, early)[0]).toMatchObject({ reason: "water" });
    expect(suggestUpsells([line(gin, 2)], all, categories)[0]).not.toMatchObject({ reason: "water" });
  });

  it("falls back to defaults for venues without upsell fields", () => {
    expect(upsellSettingsFrom(undefined)).toEqual(DEFAULT_UPSELL_SETTINGS);
    expect(upsellSettingsFrom({ upsellMaxSuggestions: 5 })).toEqual({ ...DEFAULT_UPSELL_SETTINGS, maxSuggestions: 5 });
  });

  it("returns nothing for an empty menu", () => {
    expect(suggestUpsells([], [], categories)).toEqual([]);
  });
});
