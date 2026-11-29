import raw from '../catalog.generated.json';
import type { CatalogEntry } from './types';

export const catalog = raw as CatalogEntry[];

export const brands: string[] = [...new Set(catalog.map((c) => c.brand))].sort();

export function materialsFor(brand: string): string[] {
  const counts = new Map<string, number>();
  for (const c of catalog) {
    if (c.brand !== brand) continue;
    counts.set(c.material, (counts.get(c.material) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([m]) => m);
}

export function colorsFor(brand: string, material: string): CatalogEntry[] {
  return catalog
    .filter((c) => c.brand === brand && c.material === material)
    .sort((a, b) => a.color.localeCompare(b.color));
}

/** One product line in the catalogue: a brand's material, such as Bambu Lab PLA Matte. */
export interface CatalogType {
  brand: string;
  material: string;
  count: number;
  /** A few of its colours, to recognise it by. */
  preview: CatalogEntry[];
}

export const types: CatalogType[] = (() => {
  const byKey = new Map<string, CatalogType>();
  for (const c of catalog) {
    const key = typeKey(c.brand, c.material);
    const t = byKey.get(key) ?? { brand: c.brand, material: c.material, count: 0, preview: [] };
    t.count += 1;
    byKey.set(key, t);
  }
  for (const t of byKey.values()) t.preview = colorsFor(t.brand, t.material).slice(0, 4);
  return [...byKey.values()].sort((a, b) => b.count - a.count || a.material.localeCompare(b.material));
})();

export function typeKey(brand: string, material: string): string {
  return `${brand}|${material}`;
}

/**
 * Every word of the query must start a word of the brand or material, so
 * "el silk" finds Elegoo PLA Silk and "petg mat" finds PETG Matte.
 */
export function matchesType(t: CatalogType, query: string): boolean {
  const words = `${t.brand} ${t.material}`.toLowerCase().split(/\s+/);
  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  return tokens.length > 0 && tokens.every((q) => words.some((w) => w.startsWith(q)));
}

/** The finish without the family it belongs to: "Matte" for PLA Matte, but Tough PLA stays whole. */
export function finishName(material: string, family: string): string {
  return material.startsWith(`${family} `) ? material.slice(family.length + 1) : material;
}

/** True when a swatch is pale enough that it needs a visible outline. */
export function isPale(hex: string): boolean {
  const n = parseInt(hex.replace('#', ''), 16);
  if (Number.isNaN(n)) return false;
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 > 0.75;
}
