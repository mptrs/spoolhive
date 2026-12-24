#!/usr/bin/env node
/**
 * Builds the colour catalogue the app bundles, from data/catalog-raw.json.
 *
 *   node scripts/build-catalog.mjs              rebuild from the raw file
 *   node scripts/build-catalog.mjs --refresh    re-pull the online sources too
 *   python3 scripts/fetch-bambu-pdfs.py         re-parse Bambu's own PDFs
 *
 * Three sources, in order of authority:
 *   bambu-official      Bambu's published hex tables - what their store shows
 *   spoolmandb          community database, the broadest coverage by far
 *   filamentcolors.xyz  measured from printed swatches, fills the gaps
 */
import { readFile, writeFile } from 'node:fs/promises';
import { decodePng, sampleSwatch } from './lib/png.mjs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const RAW = join(root, 'data', 'catalog-raw.json');
const OUT = join(root, 'src', 'catalog.generated.json');
const EXTRA = join(root, 'data', 'catalog-extra.json');

// The manufacturer always wins; community data fills what they do not publish.
// A swatch image the sampler was unsure about sits last: it is a real reading,
// but a listed pair of colours beats an averaged one.
const PRIORITY = {
  manual: 9,
  'bambu-official': 5,
  'elegoo.com': 5,
  spoolmandb: 3,
  'filamentcolors.xyz': 2,
  'elegoo-swatch': 1,
};

const BRANDS = { ELEGOO: 'Elegoo', 'Bambu Lab': 'Bambu Lab' };

/**
 * Both community sources file everything under a bare family ("PLA") and put
 * the actual range in the colour name ("Matte Ivory White", "RAPID PETG Blue").
 * Splitting them back out is what stops Bambu's official "PLA Matte / Ivory
 * White" and a community "PLA / Matte Ivory White" becoming two entries.
 *
 * Ordered: first match wins. `cut` is stripped off the front of the name.
 * An optional fourth element limits a rule to one family, so a PETG "Matte
 * Black" lands in PETG Matte rather than PLA Matte.
 */
const RANGES = {
  'Bambu Lab': [
    [/^Matte /i, 'PETG Matte', true, 'PETG'],
    [/^Matte /i, 'PLA Matte', true],
    [/^Silk\+ /i, 'PLA Silk+', true],
    [/^Silk /i, 'PLA Silk+', true],
    [/^Translucent /i, 'PLA Translucent', true],
    [/^Glow /i, 'PLA Glow', true],
    [/^Lite /i, 'PLA Lite', true],
    [/^Tough\+? /i, 'Tough PLA', true],
    [/^Pure /i, 'PLA Pure', true],
    [/^Palette /i, 'PLA Palette', true],
    [/^Aero /i, 'PLA Aero', true],
    [/^Support/i, 'Support', false],
    [/ Sparkle$/i, 'PLA Sparkle', false],
    [/PLA\/?CF|Carbon Fi/i, 'PLA-CF', false],
    [/ Galaxy$|^Galaxy /i, 'PLA Galaxy', false],
    [/Marble/i, 'PLA Marble', false],
    [/Metal/i, 'PLA Metal', false],
  ],
  Elegoo: [
    // SpoolmanDB dropped the family from these names: "RAPID PETG Black" is now "RAPID Black".
    [/^RAPID (PETG )?/i, 'Rapid PETG', true, 'PETG'],
    [/^(PETG )?PRO /i, 'PETG Pro', true, 'PETG'],
    [/^RAPID (PLA\+ )?/i, 'Rapid PLA+', true, 'PLA+'],
    [/^Marble /i, 'PLA Marble', true, 'PLA'],
    [/^Silk /i, 'PLA Silk', true],
    [/^Matte /i, 'PLA Matte', true],
  ],
};

// Elegoo's shop titles, as they should appear in the app.
const ELEGOO_RANGES = {
  'PLA Plus': 'PLA+',
  'Rapid PLA Plus': 'Rapid PLA+',
  // Same colours, just sold on a reusable spool - not a separate range.
  'PLA Matte - Reusable Spool': 'PLA Matte',
  'PLA (RFID) emoji® Edition': 'PLA emoji Edition',
};

// A colour named "Silk Gold" inside the "PLA Silk" range says Silk twice.
const REDUNDANT = /^(Silk|Matte|Translucent|Glow|Glitter|Sparkle|Marble|Metallic|Wood|Galaxy|Pure|Lite|Aero)\s+/i;

// Family names the sources use that the manufacturer spells differently.
const FAMILY = {
  'Bambu Lab': {
    PLA: 'PLA Basic',
    PETG: 'PETG Basic',
    'PLA+WOOD': 'PLA Wood',
    'TPU / TPE': 'TPU',
    'TPU 95A HF': 'TPU-95A',
    'Carbon Fiber PLA': 'PLA-CF',
    'PETG Carbon Fiber': 'PETG-CF',
    'Silk PLA': 'PLA Silk+',
    'Tough PLA': 'Tough PLA',
  },
  Elegoo: { 'Silk PLA': 'PLA Silk', 'PLA Pro': 'PLA+' },
};

function normalise(entry) {
  const brand = BRANDS[entry.brand] ?? entry.brand.trim();
  let color = entry.color.trim();
  // Bambu spell it "Gray" in their own tables; a source using "Grey" would
  // otherwise sit beside it as a second, identical colour.
  if (brand === 'Bambu Lab') color = color.replace(/\bGrey\b/g, 'Gray');
  let material = entry.material.trim();

  // Only re-file entries that came in under a bare family; a source that
  // already named the range knows better than these rules do.
  const bare = /^(PLA|PETG|PLA\+|ABS|ASA|TPU)$/i.test(material);
  if (bare) {
    for (const [test, range, cut, family] of RANGES[brand] ?? []) {
      if (family && family.toLowerCase() !== material.toLowerCase()) continue;
      if (!test.test(color)) continue;
      material = range;
      if (cut) color = color.replace(test, '').trim();
      break;
    }
  }
  material = FAMILY[brand]?.[material] ?? material;

  const doubled = REDUNDANT.exec(color);
  // Hand-kept names are spelled as meant ("Wood Filled" is not "Filled").
  if (doubled && entry.source !== 'manual' && new RegExp(`\\b${doubled[1]}\\b`, 'i').test(material)) {
    const rest = color.slice(doubled[0].length).trim();
    if (rest) color = rest;
  }

  const hexes = (entry.hexes ?? []).map(clean).filter(Boolean);
  return {
    brand,
    material,
    color: color.replace(/\s+/g, ' '),
    hex: clean(entry.hex) ?? hexes[0] ?? null,
    ...(hexes.length > 1 ? { hexes } : {}),
    source: entry.source,
  };
}

function clean(hex) {
  if (!hex) return null;
  const v = String(hex).replace('#', '').trim().toUpperCase();
  return /^[0-9A-F]{6}$/.test(v) ? `#${v}` : null;
}

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0 Safari/537.36';

/**
 * Elegoo run a Shopify store, so the ranges and their colour options come from
 * products.json. The hex values live in the theme's own swatch table, which is
 * embedded in every product page and identical on all of them - so one page
 * fetch gives the whole colour dictionary.
 */
async function pullElegooStore() {
  const products = [];
  for (let page = 1; page <= 8; page++) {
    const res = await fetch(`https://www.elegoo.com/products.json?limit=250&page=${page}`, {
      headers: { 'User-Agent': UA },
    });
    if (!res.ok) throw new Error(`elegoo.com returned ${res.status}`);
    const body = await res.json();
    if (!body.products?.length) break;
    products.push(...body.products);
  }

  const filaments = products.filter(
    (p) => p.product_type === '3D Filaments' || (p.tags ?? []).some((t) => t.toLowerCase() === 'filament'),
  );

  const page = await fetch(`https://www.elegoo.com/products/${filaments[0].handle}`, {
    headers: { 'User-Agent': UA },
  });
  const html = await page.text();
  const block = /swatches-raw-data"[^>]*>([\s\S]*?)<\/script>/.exec(html);
  if (!block) throw new Error('elegoo.com: no swatch table on the product page');
  const raw = JSON.parse(block[1].trim());

  const swatches = new Map();
  const keys = raw.keys.split(',');
  const values = raw.values.split(',');
  for (let i = 0; i < keys.length; i++) {
    // '#white' and 'white' are the same swatch under two spellings.
    const key = keys[i].replace(/&amp;/g, '&').trim().toLowerCase().replace(/^#/, '');
    if (key && !swatches.has(key)) swatches.set(key, values[i].trim());
  }

  const lookup = (name) => {
    const n = name.replace(/&amp;/g, '&').trim().toLowerCase();
    for (const candidate of [n, n.replace(/gray/g, 'grey'), n.replace(/grey/g, 'gray'), n.replace(/crytal/g, 'crystal')]) {
      const hit = swatches.get(candidate);
      if (hit) return hit;
    }
    return null;
  };

  // Effect ranges - Galaxy, Sparkle, Marble, the multi-colour silks - are
  // served as a swatch image rather than a flat colour, so read the colours
  // out of the image itself.
  // format=png matters: without it the CDN serves JPEG even for a .png URL.
  const sampled = new Map();
  const unread = [];
  const readSwatch = async (url) => {
    const full = `${url.startsWith('//') ? 'https:' : ''}${url}${url.includes('?') ? '&' : '?'}width=96&format=png`;
    if (sampled.has(full)) return sampled.get(full);
    let result = null;
    try {
      const res = await fetch(full, { headers: { 'User-Agent': UA } });
      if (res.ok) result = sampleSwatch(decodePng(Buffer.from(await res.arrayBuffer())));
    } catch {
      result = null; // a swatch we cannot read is simply one we do not add
    }
    sampled.set(full, result);
    return result;
  };

  // Bundles and multi-packs are not colour ranges.
  const skip = /\b(10KG|5 kg|3 kg|250 g|Bundle|Colors)\b/i;
  const out = [];
  for (const product of filaments) {
    const title = product.title.trim();
    if (skip.test(title)) continue;
    const index = (product.options ?? []).findIndex((o) => /color/i.test(o.name));
    if (index < 0) continue;

    const material = (ELEGOO_RANGES[title] ?? title).replace(/®/g, '');
    const seen = new Set();
    for (const variant of product.variants ?? []) {
      const name = variant[`option${index + 1}`]?.trim();
      // Placeholder variants on bundle-style products.
      if (!name || seen.has(name) || /option\d|^\d+KG/i.test(name)) continue;
      seen.add(name);
      const swatch = lookup(name);
      if (!swatch) continue;

      if (swatch.startsWith('#')) {
        out.push({ brand: 'Elegoo', material, color: name, hex: swatch, source: 'elegoo.com' });
        continue;
      }

      const read = await readSwatch(swatch);
      if (!read) {
        unread.push(`${material} / ${name}`);
        continue;
      }
      out.push({
        brand: 'Elegoo',
        material,
        color: name,
        hex: read.hex,
        hexes: read.hexes,
        source: read.confident ? 'elegoo.com' : 'elegoo-swatch',
      });
    }
  }
  if (unread.length) console.warn(`elegoo.com: could not read ${unread.length} swatch images: ${unread.join(', ')}`);
  return out;
}

async function pullSpoolmanDb() {
  const res = await fetch('https://donkie.github.io/SpoolmanDB/filaments.json');
  if (!res.ok) throw new Error(`SpoolmanDB returned ${res.status}`);
  const rows = await res.json();
  return rows
    .filter((f) => BRANDS[f.manufacturer])
    .map((f) => ({
      brand: f.manufacturer,
      material: f.material,
      color: f.name,
      hex: f.color_hex,
      hexes: f.color_hexes ?? [],
      source: 'spoolmandb',
    }));
}

async function pullFilamentColors() {
  const out = [];
  for (const [id, brand] of [
    [170, 'Bambu Lab'],
    [188, 'Elegoo'],
  ]) {
    let url = `https://filamentcolors.xyz/api/swatch/?manufacturer=${id}&limit=100`;
    while (url) {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`filamentcolors.xyz returned ${res.status}`);
      const body = await res.json();
      for (const s of body.results ?? []) {
        if (!s.color_name) continue;
        out.push({
          brand,
          material: s.filament_type?.name ?? 'PLA',
          color: s.color_name,
          hex: s.hex_color,
          source: 'filamentcolors.xyz',
        });
      }
      url = body.next;
    }
  }
  return out;
}

let input = JSON.parse(await readFile(RAW, 'utf8'));

if (process.argv.includes('--refresh')) {
  // The PDF-derived rows are kept; only the online sources are re-pulled.
  const official = input.filter((e) => e.source === 'bambu-official');
  const [elegoo, spoolman, measured] = await Promise.all([
    pullElegooStore(),
    pullSpoolmanDb(),
    pullFilamentColors(),
  ]);
  console.log(
    `pulled ${elegoo.length} from elegoo.com, ${spoolman.length} from SpoolmanDB, ${measured.length} from filamentcolors.xyz`,
  );
  input = [...official, ...elegoo, ...spoolman, ...measured];
  await writeFile(RAW, `${JSON.stringify(input, null, 1)}\n`);
}

/**
 * The app only tracks PLA, PETG, TPU and ASA, so the catalogue is cut down to those.
 * This runs after normalise(), on the final range names.
 */
const KEEP = /^(Rapid )?(PLA|PETG|TPU|ASA)\b|^Tough PLA$/i;
const DROP = /CF|GF|HF|Support|Aero|emoji|72D|75A|85A|90A/i;

// Ranges that are the same product under two names: fold the second into the first.
const FOLD = {
  Elegoo: { 'Rapid TPU 95A': 'TPU', 'TPU 95A': 'TPU', 'TPU-95A': 'TPU' },
  'Bambu Lab': { 'TPU-95A': 'TPU' },
};
// Elegoo's plain "PLA" is the same colour set as PLA+, and its emoji edition a
// subset of it; keeping them would list every colour two or three times.
const REDUNDANT_RANGES = { Elegoo: ['PLA'] };

// Duplicate spellings and stragglers, found by reading the catalogue.
const RENAME = { 'Bambu Lab|JadeWhite': 'Jade White' };
const REMOVE = new Set([
  'Bambu Lab|PLA Basic|White Jade', // filamentcolors' reading of Jade White
  'Bambu Lab|PLA Basic|Green', // not a Bambu colour; Bambu Green is
  'Bambu Lab|ASA|White Aero', // ASA Aero is a foaming variant, not plain ASA
]);

function tidy(entry) {
  const { brand } = entry;
  const renamed = RENAME[`${brand}|${entry.color}`];
  if (renamed) entry.color = renamed;
  entry.material = FOLD[brand]?.[entry.material] ?? entry.material;

  // Bambu's basic-range gradients are listed under PLA Basic by the community
  // database; they are a range of their own.
  if (brand === 'Bambu Lab' && entry.material === 'PLA Basic' && entry.hexes) entry.material = 'PLA Basic Gradient';
  // Silk+ is solid colours only; the dual and gradient silks are sold as PLA Silk Multi-Color.
  if (brand === 'Bambu Lab' && entry.material === 'PLA Silk+' && entry.hexes) entry.material = 'PLA Silk Multi-Color';
  // Clear is a translucent PETG, not one of the solid colours.
  if (brand === 'Bambu Lab' && entry.material === 'PETG Basic' && /^Clear$/i.test(entry.color)) entry.material = 'PETG Translucent';

  // "Midnight Blaze (Blue-Red)", "Brown (Brown base with gold shimmer)": the
  // bracket describes what the swatch already shows, and only some sources add it.
  entry.color = entry.color.replace(/\s*\([^)]*\)\s*$/, '');
  // Bambu name the metals "Cobalt Blue Metallic"; a community "Metallic Cobalt Blue" is the same spool.
  if (entry.material === 'PLA Metal') entry.color = entry.color.replace(/^Metallic (.+)$/i, '$1 Metallic');
  // "Red/Green" and "Green Red" are one dual silk; the slash is just another spelling.
  entry.color = entry.color.replace(/\s*\/\s*/g, ' ');

  if (!KEEP.test(entry.material) || DROP.test(entry.material)) return null;
  if (REDUNDANT_RANGES[brand]?.includes(entry.material)) return null;
  // "HF Black" and "For AMS Blue" are the same colour as the plain one.
  if (/^(HF|For AMS) /i.test(entry.color)) return null;
  if (REMOVE.has(`${brand}|${entry.material}|${entry.color}`)) return null;
  return entry;
}

// Hand-kept colours no source publishes (Elegoo's swatch table has no "Transparent").
input = [...input, ...JSON.parse(await readFile(EXTRA, 'utf8'))];

const byKey = new Map();
let dropped = 0;
for (const entry of input.map(normalise).map(tidy)) {
  if (!entry) continue;
  if (!entry.hex) {
    dropped++;
    continue;
  }
  // Word order does not make a different colour: a dual silk is listed both
  // ways round. The most authoritative source's spelling is the one kept.
  const words = entry.color.toLowerCase().split(' ').sort().join(' ');
  const key = `${entry.brand}|${entry.material}|${words}`;
  const seen = byKey.get(key);
  if (!seen || (PRIORITY[entry.source] ?? 0) > (PRIORITY[seen.source] ?? 0)) byKey.set(key, entry);
}

// Within a range, a colour that another source lists under a second name with
// the same hex, and that is the less authoritative of the two, is a duplicate.
const hexKey = (e) => `${e.brand}|${e.material}|${e.hexes?.join('') ?? e.hex}`;
const topRank = new Map();
for (const e of byKey.values()) topRank.set(hexKey(e), Math.max(topRank.get(hexKey(e)) ?? 0, PRIORITY[e.source] ?? 0));

const catalog = [...byKey.values()]
  .filter((e) => (PRIORITY[e.source] ?? 0) >= topRank.get(hexKey(e)))
  .sort(
  (a, b) => a.brand.localeCompare(b.brand) || a.material.localeCompare(b.material) || a.color.localeCompare(b.color),
);

await writeFile(OUT, `${JSON.stringify(catalog, null, 1)}\n`);

const perBrand = new Map();
for (const c of catalog) perBrand.set(c.brand, (perBrand.get(c.brand) ?? 0) + 1);
console.log(`wrote ${catalog.length} colours${dropped ? ` (${dropped} skipped, no usable hex)` : ''}`);
for (const [brand, n] of [...perBrand].sort()) console.log(`  ${brand.padEnd(12)} ${n}`);
