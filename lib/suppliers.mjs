import { parsePromoXml } from './promo-xml.mjs'
/**
 * Garment catalog + wholesale distributor integration (S&S Activewear, SanMar, AlphaBroder).
 *
 * Real ROI needs real blank costs, so the catalog is the cost source. It ships seeded with
 * the styles a decorator actually runs and their ~2026 street costs; when a shop connects a
 * distributor account, the same lookups return LIVE cost + inventory + a PO write-path. The
 * integration is credential-gated (env or settings) and degrades to the seeded catalog when
 * not connected — never a blank screen, exactly like the AI layer.
 *
 *   S&S Activewear   REST  https://api.ssactivewear.com  (account number + API key, Basic auth)
 *   SanMar           PromoStandards SOAP + SanMar Web Services (customer number + user/pass)
 *   AlphaBroder      PromoStandards / SanMar-style feed (account + password)
 *
 * All three speak the PromoStandards Inventory + Product Pricing standard, so once a shop is
 * connected the shape returned here is uniform regardless of which distributor answered.
 */
import { all, get, run, now, tx, shopFormat } from './db.mjs'
import { countableText } from './text.mjs'
import { createHash } from 'node:crypto'

/** The blanks a real shop runs, with ~2026 case/street costs — the ROI baseline. */
const SEED = [
  // Gildan
  { sku: 'G500', brand: 'Gildan', style: '5000', name: 'Heavy Cotton Tee', cost: 3.20, type: 'tee', supplier: 'catalog' },
  { sku: 'G640', brand: 'Gildan', style: '64000', name: 'Softstyle Tee', cost: 3.60, type: 'tee', supplier: 'catalog' },
  { sku: 'G185', brand: 'Gildan', style: '18500', name: 'Heavy Blend Hoodie', cost: 16.50, type: 'hoodie', supplier: 'catalog' },
  { sku: 'G180', brand: 'Gildan', style: '18000', name: 'Heavy Blend Crew', cost: 13.00, type: 'crew', supplier: 'catalog' },
  { sku: 'G200', brand: 'Gildan', style: '2000', name: 'Ultra Cotton Tee', cost: 3.85, type: 'tee', supplier: 'catalog' },
  { sku: 'G420', brand: 'Gildan', style: '42000', name: 'Performance Tee', cost: 4.50, type: 'tee', supplier: 'catalog' },
  { sku: 'G185F', brand: 'Gildan', style: '18600', name: 'Heavy Blend Full-Zip Hoodie', cost: 18.00, type: 'hoodie', supplier: 'catalog' },
  // Bella+Canvas
  { sku: 'BC3001', brand: 'Bella+Canvas', style: '3001', name: 'Jersey Tee', cost: 4.10, type: 'tee', supplier: 'catalog' },
  { sku: 'BC3001CVC', brand: 'Bella+Canvas', style: '3001CVC', name: 'CVC Jersey Tee', cost: 5.20, type: 'tee', supplier: 'catalog' },
  { sku: 'BC3413', brand: 'Bella+Canvas', style: '3413', name: 'Tri-Blend Tee', cost: 6.40, type: 'tee', supplier: 'catalog' },
  { sku: 'BC8800', brand: 'Bella+Canvas', style: '8800', name: 'Flowy Tank', cost: 5.60, type: 'tank', supplier: 'catalog' },
  { sku: 'BC3945', brand: 'Bella+Canvas', style: '3945', name: 'Drop Shoulder Fleece', cost: 17.50, type: 'crew', supplier: 'catalog' },
  { sku: 'BC3719', brand: 'Bella+Canvas', style: '3719', name: 'Sponge Fleece Hoodie', cost: 21.00, type: 'hoodie', supplier: 'catalog' },
  { sku: 'BC6400', brand: 'Bella+Canvas', style: '6400', name: 'Womens Relaxed Tee', cost: 4.60, type: 'tee', supplier: 'catalog' },
  // Next Level
  { sku: 'NL3600', brand: 'Next Level', style: '3600', name: 'Cotton Tee', cost: 4.00, type: 'tee', supplier: 'catalog' },
  { sku: 'NL6210', brand: 'Next Level', style: '6210', name: 'CVC Tee', cost: 5.25, type: 'tee', supplier: 'catalog' },
  { sku: 'NL6010', brand: 'Next Level', style: '6010', name: 'Tri-Blend Tee', cost: 6.10, type: 'tee', supplier: 'catalog' },
  // Comfort Colors
  { sku: 'CC1717', brand: 'Comfort Colors', style: '1717', name: 'Garment-Dyed Tee', cost: 6.50, type: 'tee', supplier: 'catalog' },
  { sku: 'CC1580', brand: 'Comfort Colors', style: '1580', name: 'Garment-Dyed Crew', cost: 22.00, type: 'crew', supplier: 'catalog' },
  { sku: 'CC1567', brand: 'Comfort Colors', style: '1567', name: 'Garment-Dyed Hoodie', cost: 26.00, type: 'hoodie', supplier: 'catalog' },
  // Independent Trading
  { sku: 'SS4500', brand: 'Independent', style: 'SS4500', name: 'Midweight Hoodie', cost: 18.50, type: 'hoodie', supplier: 'catalog' },
  { sku: 'IND4000', brand: 'Independent', style: 'IND4000', name: 'Heavyweight Hoodie', cost: 24.00, type: 'hoodie', supplier: 'catalog' },
  { sku: 'PRM1500', brand: 'Independent', style: 'PRM1500', name: 'Womens Cropped Hoodie', cost: 22.00, type: 'hoodie', supplier: 'catalog' },
  // Port & Co / Port Authority / Sport-Tek (SanMar house)
  { sku: 'PC61', brand: 'Port & Company', style: 'PC61', name: 'Essential Tee', cost: 2.75, type: 'tee', supplier: 'catalog' },
  { sku: 'PC54', brand: 'Port & Company', style: 'PC54', name: 'Core Cotton Tee', cost: 2.95, type: 'tee', supplier: 'catalog' },
  { sku: 'PC78H', brand: 'Port & Company', style: 'PC78H', name: 'Core Fleece Hoodie', cost: 13.50, type: 'hoodie', supplier: 'catalog' },
  { sku: 'PA700', brand: 'Port Authority', style: 'A700', name: 'Full-Length Apron', cost: 11.00, type: 'apron', supplier: 'catalog' },
  { sku: 'PAK500', brand: 'Port Authority', style: 'K500', name: 'Silk Touch Polo', cost: 14.00, type: 'polo', supplier: 'catalog' },
  { sku: 'ST350', brand: 'Sport-Tek', style: 'ST350', name: 'PosiCharge Tee', cost: 5.75, type: 'tee', supplier: 'catalog' },
  { sku: 'ST650', brand: 'Sport-Tek', style: 'ST650', name: 'Micropique Polo', cost: 12.00, type: 'polo', supplier: 'catalog' },
  // District
  { sku: 'DT6000', brand: 'District', style: 'DT6000', name: 'Very Important Tee', cost: 3.40, type: 'tee', supplier: 'catalog' },
  { sku: 'DT8100', brand: 'District', style: 'DT6100', name: 'V.I.T. Fleece Hoodie', cost: 15.00, type: 'hoodie', supplier: 'catalog' },
  // Champion
  { sku: 'CS700', brand: 'Champion', style: 'S700', name: 'Powerblend Hoodie', cost: 18.00, type: 'hoodie', supplier: 'catalog' },
  { sku: 'CT105', brand: 'Champion', style: 'T105', name: 'Heritage Tee', cost: 7.00, type: 'tee', supplier: 'catalog' },
  // Headwear
  { sku: 'R112', brand: 'Richardson', style: '112', name: 'Trucker Cap', cost: 7.50, type: 'hat', supplier: 'catalog' },
  { sku: 'R115', brand: 'Richardson', style: '115', name: 'Low Pro Trucker', cost: 7.75, type: 'hat', supplier: 'catalog' },
  { sku: 'YP6006', brand: 'Yupoong', style: '6006', name: 'Five-Panel Trucker', cost: 6.25, type: 'hat', supplier: 'catalog' },
  { sku: 'FF6511', brand: 'Flexfit', style: '6511', name: 'Twill Trucker', cost: 6.90, type: 'hat', supplier: 'catalog' },
  { sku: 'CP90', brand: 'Port & Company', style: 'CP90', name: 'Knit Beanie', cost: 3.50, type: 'hat', supplier: 'catalog' },
  // Bags
  { sku: 'LB85R', brand: 'Liberty Bags', style: '8502', name: 'Cotton Canvas Tote', cost: 3.25, type: 'bag', supplier: 'catalog' },
  { sku: 'BE003', brand: 'BAGedge', style: 'BE003', name: 'Cotton Canvas Tote', cost: 2.80, type: 'bag', supplier: 'catalog' },
  // Youth / Performance
  { sku: 'G500B', brand: 'Gildan', style: '5000B', name: 'Youth Heavy Cotton Tee', cost: 3.00, type: 'tee', supplier: 'catalog' },
  { sku: 'BC3001Y', brand: 'Bella+Canvas', style: '3001Y', name: 'Youth Jersey Tee', cost: 3.90, type: 'tee', supplier: 'catalog' },
  // Added in 1.39: the long sleeves, youth and ladies cuts, jackets and dad hats a quote for a
  // real shop reaches for in its first week. Costs are catalogue estimates, like the rows above —
  // connect S&S or SanMar for live pricing.
  { sku: 'G540', brand: 'Gildan', style: '5400', name: "Heavy Cotton Long Sleeve Tee", cost: 5.60, type: 'tee', supplier: 'catalog' },
  { sku: 'G240', brand: 'Gildan', style: '2400', name: "Ultra Cotton Long Sleeve Tee", cost: 6.40, type: 'tee', supplier: 'catalog' },
  { sku: 'G800', brand: 'Gildan', style: '8000', name: "DryBlend Tee", cost: 3.60, type: 'tee', supplier: 'catalog' },
  { sku: 'G500L', brand: 'Gildan', style: '5000L', name: "Ladies Heavy Cotton Tee", cost: 3.60, type: 'tee', supplier: 'catalog' },
  { sku: 'G640L', brand: 'Gildan', style: '64000L', name: "Ladies Softstyle Tee", cost: 3.90, type: 'tee', supplier: 'catalog' },
  { sku: 'G185B', brand: 'Gildan', style: '18500B', name: "Youth Heavy Blend Hoodie", cost: 13.00, type: 'hoodie', supplier: 'catalog' },
  { sku: 'G180B', brand: 'Gildan', style: '18000B', name: "Youth Heavy Blend Crew", cost: 9.50, type: 'crew', supplier: 'catalog' },
  { sku: 'G125', brand: 'Gildan', style: '12500', name: "DryBlend Hoodie", cost: 21.00, type: 'hoodie', supplier: 'catalog' },
  { sku: 'BC3501', brand: 'Bella+Canvas', style: '3501', name: "Jersey Long Sleeve Tee", cost: 7.20, type: 'tee', supplier: 'catalog' },
  { sku: 'BC3480', brand: 'Bella+Canvas', style: '3480', name: "Jersey Tank", cost: 5.40, type: 'tank', supplier: 'catalog' },
  { sku: 'BC6004', brand: 'Bella+Canvas', style: '6004', name: "Women's Slim Fit Tee", cost: 4.60, type: 'tee', supplier: 'catalog' },
  { sku: 'NL6410', brand: 'Next Level', style: '6410', name: "Sueded Tee", cost: 6.30, type: 'tee', supplier: 'catalog' },
  { sku: 'NL1533', brand: 'Next Level', style: '1533', name: "Women's Ideal Racerback Tank", cost: 5.20, type: 'tank', supplier: 'catalog' },
  { sku: 'CC6030', brand: 'Comfort Colors', style: '6030', name: "Pocket Tee", cost: 8.20, type: 'tee', supplier: 'catalog' },
  { sku: 'CC6014', brand: 'Comfort Colors', style: '6014', name: "Long Sleeve Tee", cost: 10.50, type: 'tee', supplier: 'catalog' },
  { sku: 'CC9360', brand: 'Comfort Colors', style: '9360', name: "Tank Top", cost: 6.80, type: 'tank', supplier: 'catalog' },
  { sku: 'PC55', brand: 'Port & Company', style: 'PC55', name: "Core Blend Tee", cost: 3.60, type: 'tee', supplier: 'catalog' },
  { sku: 'PC90H', brand: 'Port & Company', style: 'PC90H', name: "Essential Fleece Hoodie", cost: 14.50, type: 'hoodie', supplier: 'catalog' },
  { sku: 'PC55P', brand: 'Port & Company', style: 'PC55P', name: "Core Blend Pocket Tee", cost: 5.40, type: 'tee', supplier: 'catalog' },
  { sku: 'PAC112', brand: 'Port Authority', style: 'C112', name: "Snapback Trucker Cap", cost: 5.20, type: 'hat', supplier: 'catalog' },
  { sku: 'PAJ317', brand: 'Port Authority', style: 'J317', name: "Core Soft Shell Jacket", cost: 28.00, type: 'jacket', supplier: 'catalog' },
  { sku: 'PAK110', brand: 'Port Authority', style: 'K110', name: "Dry Zone UV Polo", cost: 13.00, type: 'polo', supplier: 'catalog' },
  { sku: 'PAL500', brand: 'Port Authority', style: 'L500', name: "Ladies Silk Touch Polo", cost: 14.00, type: 'polo', supplier: 'catalog' },
  { sku: 'JZ29M', brand: 'Jerzees', style: '29M', name: "Dri-Power Tee", cost: 3.40, type: 'tee', supplier: 'catalog' },
  { sku: 'JZ996M', brand: 'Jerzees', style: '996M', name: "NuBlend Hoodie", cost: 15.00, type: 'hoodie', supplier: 'catalog' },
  { sku: 'HN5250', brand: 'Hanes', style: '5250', name: "Authentic Tee", cost: 3.30, type: 'tee', supplier: 'catalog' },
  { sku: 'YP6089M', brand: 'Yupoong', style: '6089M', name: "Classic Snapback", cost: 6.40, type: 'hat', supplier: 'catalog' },
  { sku: 'YP6245CM', brand: 'Yupoong', style: '6245CM', name: "Dad Hat", cost: 5.60, type: 'hat', supplier: 'catalog' },
  { sku: 'R110', brand: 'Richardson', style: '110', name: "R-Flex Trucker", cost: 9.00, type: 'hat', supplier: 'catalog' },
  { sku: 'ST850', brand: 'Sport-Tek', style: 'ST850', name: "Sport-Wick Stretch 1/4 Zip", cost: 16.00, type: 'crew', supplier: 'catalog' },
  { sku: 'RS3321', brand: 'Rabbit Skins', style: '3321', name: "Toddler Fine Jersey Tee", cost: 3.40, type: 'tee', supplier: 'catalog' },
  { sku: 'CTK121', brand: 'Carhartt', style: 'CTK121', name: "Midweight Hoodie", cost: 62.00, type: 'hoodie', supplier: 'catalog' },
  { sku: 'SP12', brand: 'Sportsman', style: 'SP12', name: "12-inch Knit Beanie", cost: 3.20, type: 'hat', supplier: 'catalog' },
]

export function initSuppliers(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS garments (
    id INTEGER PRIMARY KEY, sku TEXT UNIQUE, brand TEXT, style TEXT, name TEXT,
    cost REAL DEFAULT 0, type TEXT, supplier TEXT DEFAULT 'catalog',
    stock INTEGER, updated_at DATETIME );`)
  // 12-hour cache of live distributor lookups, so a 200-piece quote is one API call, not 200.
  db.exec(`CREATE TABLE IF NOT EXISTS blank_cache (
    key TEXT PRIMARY KEY, payload TEXT NOT NULL, updated_at DATETIME );`)
  // Purchase orders now PERSIST. Before, a PO was built in memory and thrown away the moment the
  // request returned — no record of what was ordered for a job, no way to receive against it. Five
  // of six competitors have receiving; this is the record that makes it possible.
  db.exec(`CREATE TABLE IF NOT EXISTS purchase_orders (
    id INTEGER PRIMARY KEY, job_id INTEGER REFERENCES jobs(id) ON DELETE SET NULL,
    po_number TEXT, supplier TEXT, status TEXT DEFAULT 'draft',
    total_units INTEGER DEFAULT 0, est_cost REAL DEFAULT 0,
    order_id TEXT, submitted_at DATETIME, expected_at DATETIME,
    notes TEXT DEFAULT '', created_at DATETIME, updated_at DATETIME );`)
  db.exec(`CREATE TABLE IF NOT EXISTS po_lines (
    id INTEGER PRIMARY KEY, po_id INTEGER REFERENCES purchase_orders(id) ON DELETE CASCADE,
    sku TEXT, style TEXT, color TEXT, size TEXT,
    qty_ordered INTEGER DEFAULT 0, qty_received INTEGER DEFAULT 0, unit_cost REAL );`)
  db.exec(`CREATE INDEX IF NOT EXISTS idx_po_job ON purchase_orders(job_id);`)
  db.exec(`CREATE INDEX IF NOT EXISTS idx_poline_po ON po_lines(po_id);`)
  // Additive evidence only. A legacy status is never migrated into a human acknowledgement.
  db.exec(`CREATE TABLE IF NOT EXISTS po_manual_confirmations (
    po_id INTEGER PRIMARY KEY REFERENCES purchase_orders(id) ON DELETE CASCADE,
    supplier TEXT NOT NULL, reference TEXT NOT NULL, manifest TEXT NOT NULL,
    recorded_by TEXT NOT NULL, confirmed_at TEXT NOT NULL);
    CREATE TRIGGER IF NOT EXISTS po_manual_confirmation_immutable BEFORE UPDATE ON po_manual_confirmations
    BEGIN SELECT RAISE(ABORT,'Manual purchase acknowledgement is immutable'); END;`)
  // Two stock rows were mislabelled: 18600 is the full-zip hoodie, and V.I.T. Fleece is DT6100.
  // Guarded on the old text, so a row a shop's own sync has since replaced is left alone.
  run("UPDATE garments SET name='Heavy Blend Full-Zip Hoodie', type='hoodie' WHERE sku='G185F' AND name='Heavy Blend 1/4 Zip' AND supplier='catalog'")
  run("UPDATE garments SET style='DT6100' WHERE sku='DT8100' AND style='DT8100' AND name='V.I.T. Fleece Hoodie' AND supplier='catalog'")
  // Backfill any newly-added seed styles on existing shops (idempotent by SKU).
  for (const g of SEED) {
    run(`INSERT INTO garments (sku, brand, style, name, cost, type, supplier, updated_at) VALUES (?,?,?,?,?,?,?,?)
         ON CONFLICT(sku) DO NOTHING`,
      g.sku, g.brand, g.style, g.name, g.cost, g.type, g.supplier, now())
  }
}

export const listGarments = () => all('SELECT * FROM garments ORDER BY brand, style')
/** Is this SKU one of the built-in catalog rows the seed backfills at every start? */
const STOCK_SKUS = new Set(SEED.map((g) => g.sku))
export const isStockCatalogSku = (sku) => STOCK_SKUS.has(String(sku || ''))

/**
 * Best blank-cost match for a free-text garment string ("Gildan 5000 — Athletic Gold").
 * The heart of ROI: turns whatever was typed on the estimate into a real cost.
 */
export function costFor(garmentText, preloadedRows = null) {
  const t = String(garmentText || '').toLowerCase()
  if (!t) return null
  // A bulk caller (shop-wide ROI over thousands of jobs) passes the catalog once instead of making
  // this re-scan the garments table per line item — the N+1 that projected to ~11s on a big shop.
  const rows = preloadedRows || all('SELECT * FROM garments')
  // Match on style number first (most specific), then brand+type, then type.
  //
  // The style test used to be a bare `t.includes(style)`, taking the FIRST row that matched by
  // rowid. A style number is a prefix of other style numbers, so a youth or premium garment was
  // costed and ORDERED as the adult basic sitting earlier in the table:
  //
  //   "Gildan 5000B youth tee"  -> G500     (5000B is in the catalogue, as G500B)
  //   "Bella+Canvas 3001CVC"    -> BC3001   (3001CVC is in the catalogue)
  //   "Bella 3001Y"             -> BC3001
  //   "Gildan 42000"            -> G200     ("42000" contains "2000")
  //
  // Nothing warned, because `matched` was true. This is the call that spends real money at the
  // distributor: the PO went out for the wrong blank at the wrong price. So a style must now match
  // on its own — not inside a longer alphanumeric run — and the most specific catalogue entry wins
  // rather than the earliest one.
  // A blank the SHOP entered or corrected outranks the built-in row for the same style: it is the
  // price they actually pay. Within each group the most specific style still wins.
  const styled = rows.filter((g) => g.style).sort((a, b) =>
    (String(b.style).length - String(a.style).length) || ((b.supplier === 'shop') - (a.supplier === 'shop')))
  const hit = styled.find((g) => styleMatches(t, g.style))
  // A style hit names THIS garment, so it may hand back a SKU.
  // `basis` says where the number came from, for every screen that prints it: the shop's own
  // price, a built-in catalog estimate, or (below) a guess from a different garment entirely.
  if (hit) return { cost: hit.cost, sku: hit.sku, name: `${hit.brand} ${hit.style}`, matched: true, basis: hit.supplier === 'shop' ? 'yours' : 'catalog' }
  // The brand+type and bare-type fallbacks below do NOT name this garment — they find something
  // vaguely like it. They were returning a real SKU with `matched: true`, so every brand outside
  // the shipped 43-row catalogue was quietly ordered as a Gildan or Bella basic at that basic's
  // price: "Nike DV7299 Dri-FIT Tee" ordered 300 × G500 at $3.20 with warnings: [], and ROI
  // reported an 84.9% margin on it. "Carhartt K87", "Adidas A430", "Under Armour 1376843" and
  // "Custom cut-and-sew heavyweight hoodie" all did the same thing.
  //
  // They remain useful as a BALLPARK for costing a blank we do not stock — that is all they ever
  // were — so they keep the cost and lose the SKU, and say they are approximate. A null SKU is
  // what buildPurchaseOrder already warns on and what /po/submit already refuses.
  const approx = rows.find((g) => t.includes(g.brand.toLowerCase()) && t.includes(g.type))
    || rows.find((g) => t.includes(g.type))
  return approx
    ? { cost: approx.cost, sku: null, name: `${approx.brand} ${approx.style}`, matched: false, approximate: true, basis: 'approximate' }
    : null
}

/**
 * Does `text` name this style as a style, rather than merely contain its characters?
 *
 * "5000" appears inside "5000B" and "2000" inside "42000"; neither is the same garment. The style
 * has to sit on its own, so anything alphanumeric either side disqualifies it. Exported so the
 * gate can pin the four real mismatches this had been producing.
 */
export function styleMatches(text, style) {
  const st = String(style || '').toLowerCase()
  if (!st) return false
  const i = String(text || '').toLowerCase().indexOf(st)
  if (i < 0) return false
  const t = String(text || '').toLowerCase()
  const before = i > 0 ? t[i - 1] : ''
  const after = i + st.length < t.length ? t[i + st.length] : ''
  return !/[a-z0-9]/.test(before) && !/[a-z0-9]/.test(after)
}

/* ---------- live distributor connections (credential-gated) ---------- */

/**
 * ⚠️ The SHOP's own credentials always win; env is only a single-tenant/self-host fallback.
 * With env first, one SS_ACCOUNT on the box would make every tenant quote off ONE distributor
 * account — ignoring the key they saved, and pricing their jobs off somebody else's negotiated
 * rate card. `customerPrice` is confidential per account, so that is a data leak, not a default.
 */
function creds(settings) {
  const pick = (own, envVar) => (String(own || '').trim() || process.env[envVar] || '')
  return {
    ss: { account: pick(settings?.ss_account, 'SS_ACCOUNT'), key: pick(settings?.ss_api_key, 'SS_API_KEY') },
    sanmar: { user: pick(settings?.sanmar_user, 'SANMAR_USER'), pass: pick(settings?.sanmar_pass, 'SANMAR_PASS'), cust: pick(settings?.sanmar_cust, 'SANMAR_CUST') },
    alpha: { account: pick(settings?.alpha_account, 'ALPHA_ACCOUNT'), pass: pick(settings?.alpha_pass, 'ALPHA_PASS') },
  }
}

export function supplierStatus(settings) {
  const c = creds(settings)
  const ss = !!(c.ss.account && c.ss.key)
  const sanmar = !!(c.sanmar.user && c.sanmar.pass)
  const alpha = !!(c.alpha.account && c.alpha.pass)
  return { ss, sanmar, alpha, connected: ss || sanmar || alpha, count: [ss, sanmar, alpha].filter(Boolean).length }
}

/* ==========================================================================================
 * LIVE BLANK COST — the real supplier pull.
 *
 * Two protocols, one shape out:
 *   S&S Activewear  REST v2, Basic auth. VERIFIED LIVE against api.ssactivewear.com.
 *   SanMar / Alpha  PromoStandards Pricing-and-Configuration v1.0.0 SOAP.
 *
 * ⚠️ The S&S lookup CANNOT be `/products/?style=5000` — that endpoint takes S&S's own internal
 * identifiers and answers a real style number with `404 "Requested item(s) were not found"`.
 * The path that works (and the one the Merch Troop portal uses in production) is two hops:
 *   GET /v2/styles/?search=<text>   → pick the best styleID
 *   GET /v2/products/?styleid=<id>  → every colour/size SKU, each with its OWN price
 * Per-size pricing is why this matters beyond accuracy: 2XL upcharges stop being a guessed
 * setting and become the distributor's actual number.
 * ========================================================================================== */

const SS_BASE = process.env.SSACTIVEWEAR_API_BASE || 'https://api.ssactivewear.com/v2'

function ssAuthHeader(c) { return `Basic ${Buffer.from(`${c.account}:${c.key}`).toString('base64')}` }

async function ssJson(pathAndQuery, c, { timeoutMs = 8000 } = {}) {
  const res = await fetch(`${SS_BASE}${pathAndQuery}`, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: { Authorization: ssAuthHeader(c), Accept: 'application/json' },
  })
  const text = await res.text()
  let json; try { json = JSON.parse(text) } catch { json = null }
  if (!res.ok) {
    const msg = json?.errors?.[0]?.message || `${res.status}`
    throw new Error(`S&S ${res.status}: ${String(msg).slice(0, 160)}`)
  }
  return Array.isArray(json) ? json : []
}

const normCode = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
const normNum = (v) => { const c = normCode(v); return /^\d+$/.test(c) ? (c.replace(/^0+/, '') || '0') : c }
const normText = (v) => String(v || '').toLowerCase().replace(/\bgrey\b/g, 'gray').replace(/[^a-z0-9]+/g, ' ').trim()

/**
 * Score a styles-search hit. Style number alone is NOT enough to identify a garment: searching
 * "5000" on S&S returns Bayside 5000 before Gildan 5000, so quoting a Gildan job off a bare
 * number silently prices the wrong blank. Brand is therefore a heavily-weighted term, not a
 * tiebreak.
 */
export function ssStyleHitScore(hit = {}, wantStyle = '', wantBrand = '') {
  const wanted = normCode(wantStyle)
  if (!wanted) return 0
  const style = normCode(hit.styleName), part = normCode(hit.partNumber)
  let score = 0
  if (style && style === wanted) score = 300
  else if (/^\d+$/.test(wanted) && normNum(hit.styleName) === normNum(wantStyle)) score = 260
  else if (part && part === wanted) score = 220
  else if (/^\d+$/.test(wanted) && normNum(hit.partNumber) === normNum(wantStyle)) score = 180
  else if (style.startsWith(wanted) || wanted.startsWith(style)) score = 90
  if (!score) return 0
  const brand = normText(hit.brandName)
  if (wantBrand) {
    const wb = normText(wantBrand)
    if (brand === wb) score += 120
    else if (brand.includes(wb) || wb.includes(brand)) score += 80
    else score -= 90            // right number, wrong house — push it below any brand match
  }
  return score
}

/** Split "Gildan 5000 Heavy Cotton — Black" into the brand and style number a search needs. */
export function parseGarmentText(text) {
  // A phone number and a date are both punctuated runs of digits, and both were read as a style
  // code: "call us at 714-555-1234 about 48 tees" parsed style 714, which is the number a
  // supplier lookup would then have been sent. Neither is ever a style. countableText takes them
  // out; it leaves everything else exactly as typed, so "Gildan 5000" is untouched.
  const raw = countableText(String(text || '')).trim()
  const BRANDS = ['bella+canvas', 'bella canvas', 'bella', 'gildan', 'next level', 'comfort colors', 'independent trading',
    'district', 'port & company', 'port authority', 'sport-tek', 'american apparel', 'champion', 'richardson',
    'yupoong', 'flexfit', 'liberty bags', 'bagedge', 'jerzees', 'hanes', 'alstyle', 'anvil', 'bayside', 'los angeles apparel']
  const lower = raw.toLowerCase()
  const brand = BRANDS.find((b) => lower.includes(b)) || ''
  // Style codes look like 5000 / 3001CVC / PC61 / 18500 — a run of digits, optionally lettered.
  // ⚠️ The leading number in real intake text is the QUANTITY, not a style: "200 Gildan 5000 in
  // Black" parsed to style 200 and would have quoted whatever S&S returns for "200". So scan
  // AFTER the brand when there is one, and otherwise strip a leading "<n> <garment-word>".
  const brandAt = brand ? lower.indexOf(brand) : -1
  const scanFrom = brandAt >= 0 ? raw.slice(brandAt + brand.length)
    : raw.replace(/^\s*\d[\d,]*\s*(?:x\s*)?(?=[a-z])/i, '')
  const QTY_WORD = /^(?:tee|tees|t-?shirt|t-?shirts|shirt|shirts|hoodie|hoodies|crew|crews|hat|hats|cap|caps|bag|bags|tank|tanks|piece|pieces|pcs|units?|of)\b/i
  // After a brand name a number IS the style, even when a garment word follows it
  // ("Gildan 18500 hoodies") — the quantity guard only applies to un-anchored text.
  const pick = (text, guardQty = true) => {
    for (const m of text.matchAll(/\b([A-Za-z]{0,3}\d{2,6}[A-Za-z]{0,4})\b/g)) {
      const code = m[1]
      if (/^(19|20)\d{2}$/.test(code)) continue                       // a year, not a style
      const after = text.slice(m.index + code.length).trimStart()
      if (guardQty && /^\d+$/.test(code) && QTY_WORD.test(after)) continue  // "150 tees" — that's a count
      return code
    }
    return ''
  }
  const style = pick(scanFrom, brandAt < 0) || (brandAt >= 0 ? pick(raw.replace(/^\s*\d[\d,]*\s*(?:x\s*)?(?=[a-z])/i, '')) : '')
  return { brand, style, raw }
}

/** Resolve free text to one S&S style. Returns null rather than guessing when nothing scores. */
export async function ssResolveStyle(text, c, { timeoutMs = 8000 } = {}) {
  const { brand, style } = parseGarmentText(text)
  const query = style || String(text || '').trim()
  if (!query) return null
  const hits = await ssJson(`/styles/?search=${encodeURIComponent(query)}&pageSize=25`, c, { timeoutMs })
  let best = null, bestScore = 0
  for (const h of hits) {
    const s = ssStyleHitScore(h, style || query, brand)
    if (s > bestScore) { best = h; bestScore = s }
  }
  return best ? { ...best, _score: bestScore } : null
}

/**
 * Live S&S lookup. Returns one row per colour/size SKU with that SKU's own cost and stock.
 * `customerPrice` is the shop's NEGOTIATED price, which is exactly why these credentials are
 * per-shop and never platform-wide — one shop must never quote off another's rate card.
 */
export async function lookupSS(styleText, settings, { timeoutMs = 8000 } = {}) {
  const c = creds(settings).ss
  if (!(c.account && c.key)) return null
  const style = await ssResolveStyle(styleText, c, { timeoutMs })
  if (!style) return []
  const rows = await ssJson(`/products/?styleid=${encodeURIComponent(style.styleID)}&pageSize=500`, c, { timeoutMs })
  return rows.map((r) => ({
    source: 'S&S Activewear', sku: r.sku, brand: r.brandName || style.brandName,
    style: style.styleName, name: style.title || r.styleName || style.styleName,
    color: r.colorName, size: r.sizeName,
    cost: Number(r.customerPrice ?? r.piecePrice) || null,
    casePrice: Number(r.casePrice) || null,
    msrp: Number(r.retailPrice) || null,
    stock: Number(r.qty) || 0,
    image: r.colorFrontImage ? `https://cdn.ssactivewear.com/${r.colorFrontImage}` : null,
  }))
}

/* ---------- PromoStandards (SanMar, AlphaBroder) ---------- */

// Defaults are SanMar's published PromoStandards endpoints; a shop can override either in
// settings when their account is provisioned on a different host.
const SANMAR_PPC = process.env.SANMAR_PPC_URL || 'https://ws.sanmar.com:8080/promostandards/PricingAndConfigurationServiceBinding'
const SANMAR_INV = process.env.SANMAR_INV_URL || 'https://ws.sanmar.com:8080/promostandards/InventoryServiceBindingV2final'

const xmlEsc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/**
 * One PromoStandards SOAP round-trip. Envelope shape, SOAPAction and the ErrorMessage contract
 * were verified live against S&S's PromoStandards host (which speaks the identical 1.0.0 spec):
 * a malformed field comes back as <ErrorMessage><code>125</code>… with HTTP 200, so a 200 is NOT
 * success and has to be inspected.
 */
// ⚠️ SSRF guard. `endpoint` can be shop-supplied (sanmar_ppc_url / alpha_ppc_url), so a trial
// account could otherwise point it at 127.0.0.1 or the cloud metadata IP and read the response
// back through the error/parts it returns. Require https, refuse credentials in the URL, and
// reject any host that is an IP literal or a name that isn't a known distributor domain. Hosts a
// real integration needs are all under these vendors; anything else is refused.
const PROMO_HOST_RE = /(^|\.)(sanmar\.com|sanmarcanada\.com|ssactivewear\.com|alphabroder\.com|appareldownload\.com|promostandards\.org)$/i
function assertSafePromoEndpoint(endpoint) {
  let u
  try { u = new URL(String(endpoint)) } catch { throw new Error('Invalid supplier endpoint URL') }
  if (u.protocol !== 'https:') throw new Error('Supplier endpoint must be https')
  if (u.username || u.password) throw new Error('Supplier endpoint must not embed credentials')
  const host = u.hostname.toLowerCase()
  // Block IP literals outright (covers loopback, private, link-local, metadata 169.254.169.254).
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':') || host === 'localhost') {
    throw new Error('Supplier endpoint host is not allowed')
  }
  if (!PROMO_HOST_RE.test(host)) throw new Error('Supplier endpoint host is not an approved distributor')
  return u.toString()
}

export async function psSoap({ endpoint, action, xml, timeoutMs = 10000 }) {
  const safe = assertSafePromoEndpoint(endpoint)
  const res = await fetch(safe, {
    method: 'POST',
    redirect: 'manual',                 // never follow a redirect to an internal host
    signal: AbortSignal.timeout(timeoutMs),
    headers: { 'Content-Type': 'text/xml; charset=utf-8', SOAPAction: action },
    body: xml,
  })
  if (!res.ok) throw new Error(`PromoStandards HTTP ${res.status}`)
  // Bound the streamed body, not just Content-Length (which a remote service may omit).
  const chunks=[];let bytes=0
  for await (const chunk of res.body) {bytes+=chunk.length;if(bytes>4e6)throw new Error('Supplier response exceeds the supported size');chunks.push(chunk)}
  const text=Buffer.concat(chunks).toString('utf8')
  parsePromoXml(text)
  return text
}

function ppcEnvelope({ user, pass, productId }) {
  return `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ns="http://www.promostandards.org/WSDL/PricingAndConfiguration/1.0.0/" xmlns:shar="http://www.promostandards.org/WSDL/PricingAndConfiguration/1.0.0/SharedObjects/"><soapenv:Header/><soapenv:Body><ns:GetConfigurationAndPricingRequest><shar:wsVersion>1.0.0</shar:wsVersion><shar:id>${xmlEsc(user)}</shar:id><shar:password>${xmlEsc(pass)}</shar:password><shar:productId>${xmlEsc(productId)}</shar:productId><shar:currency>USD</shar:currency><shar:fobId>1</shar:fobId><shar:priceType>Net</shar:priceType><shar:localizationCountry>US</shar:localizationCountry><shar:localizationLanguage>en</shar:localizationLanguage><shar:configurationType>Blank</shar:configurationType></ns:GetConfigurationAndPricingRequest></soapenv:Body></soapenv:Envelope>`
}

/** Pull every <PartPrice> out of a PPC response and reduce to one row per part. */
export function parsePpcParts(xmlText) {
  const out = []
  const parts = String(xmlText || '').match(/<(?:\w+:)?Part>[\s\S]*?<\/(?:\w+:)?Part>/gi) || []
  for (const p of parts) {
    const one = (tag) => { const m = p.match(new RegExp(`<(?:\\w+:)?${tag}>([^<]*)</(?:\\w+:)?${tag}>`, 'i')); return m ? m[1].trim() : null }
    const prices = [...p.matchAll(/<(?:\w+:)?PartPrice>[\s\S]*?<\/(?:\w+:)?PartPrice>/gi)].map((m) => {
      const b = m[0]
      const g = (tag) => { const mm = b.match(new RegExp(`<(?:\\w+:)?${tag}>([^<]*)</(?:\\w+:)?${tag}>`, 'i')); return mm ? mm[1].trim() : null }
      return { minQty: Number(g('minQuantity')) || 1, price: Number(g('price')) || null }
    }).filter((x) => x.price != null).sort((a, b) => a.minQty - b.minQty)
    out.push({
      partId: one('partId'), description: one('partDescription'),
      color: one('ColorName') || one('colorName'), size: one('LabelSize') || one('labelSize'),
      breaks: prices, cost: prices.length ? prices[0].price : null,
    })
  }
  return out
}

/**
 * SanMar via PromoStandards. SanMar's productId is the style number ("PC61"), unlike S&S which
 * uses its own SKU space — that difference is the whole reason these are separate functions.
 */
export async function lookupSanMar(styleText, settings, { timeoutMs = 10000 } = {}) {
  const c = creds(settings).sanmar
  if (!(c.user && c.pass)) return null
  const { style } = parseGarmentText(styleText)
  const productId = style || String(styleText || '').trim()
  if (!productId) return []
  const endpoint = settings?.sanmar_ppc_url || SANMAR_PPC
  const xml = await psSoap({ endpoint, action: 'getConfigurationAndPricing', xml: ppcEnvelope({ user: c.user, pass: c.pass, productId }), timeoutMs })
  return parsePpcParts(xml).map((p) => ({
    source: 'SanMar', sku: p.partId, brand: 'SanMar', style: productId,
    name: p.description || productId, color: p.color, size: p.size,
    cost: p.cost, breaks: p.breaks, stock: null, image: null,
  }))
}

/** AlphaBroder speaks the same PPC spec on its own host. */
export async function lookupAlpha(styleText, settings, { timeoutMs = 10000 } = {}) {
  const c = creds(settings).alpha
  if (!(c.account && c.pass)) return null
  const endpoint = settings?.alpha_ppc_url || process.env.ALPHA_PPC_URL
  if (!endpoint) return null   // no guessed host — an unknown endpoint is not a connection
  const { style } = parseGarmentText(styleText)
  const productId = style || String(styleText || '').trim()
  const xml = await psSoap({ endpoint, action: 'getConfigurationAndPricing', xml: ppcEnvelope({ user: c.account, pass: c.pass, productId }), timeoutMs })
  return parsePpcParts(xml).map((p) => ({
    source: 'AlphaBroder', sku: p.partId, brand: 'AlphaBroder', style: productId,
    name: p.description || productId, color: p.color, size: p.size, cost: p.cost, breaks: p.breaks, stock: null, image: null,
  }))
}

/* ---------- PromoStandards Inventory Service v2.0.0 (live stock) ---------- */

/**
 * GetInventoryLevelsRequest envelope for PromoStandards Inventory Service v2.0.0.
 *
 * ⚠️ UNVERIFIED. The Pricing-and-Configuration path above is verified live against S&S's
 * PromoStandards host; this Inventory-v2 envelope follows the published PromoStandards 2.0.0
 * spec (namespaces, wsVersion 2.0.0, id/password/productId) but has NOT been exercised against a
 * live SanMar account — no SanMar credentials exist yet. It is written so that when an account is
 * provisioned it should work as-is, and until then every caller degrades to null/empty (see
 * sanmarInventory / liveInventory) rather than throwing into a quote.
 */
function invEnvelope({ user, pass, productId }) {
  return `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ns="http://www.promostandards.org/WSDL/Inventory/2.0.0/" xmlns:shar="http://www.promostandards.org/WSDL/Inventory/2.0.0/SharedObjects/"><soapenv:Header/><soapenv:Body><ns:GetInventoryLevelsRequest><shar:wsVersion>2.0.0</shar:wsVersion><shar:id>${xmlEsc(user)}</shar:id><shar:password>${xmlEsc(pass)}</shar:password><shar:productId>${xmlEsc(productId)}</shar:productId></ns:GetInventoryLevelsRequest></soapenv:Body></soapenv:Envelope>`
}

/**
 * Walk a GetInventoryLevelsResponse into one row per <PartInventory>, namespace-agnostically
 * (mirrors parsePpcParts). Each part carries a rolled-up quantity plus, when present, the
 * per-<InventoryLocation> warehouse breakdown. The part-level quantityAvailable is read from the
 * section OUTSIDE the InventoryLocationArray so a warehouse figure is never mistaken for the total;
 * if the response omits a part-level total we sum the locations.
 */
export function parseInventoryLevels(xmlText) {
  const out = []
  const parts = String(xmlText || '').match(/<(?:\w+:)?PartInventory>[\s\S]*?<\/(?:\w+:)?PartInventory>/gi) || []
  for (const p of parts) {
    const one = (tag) => { const m = p.match(new RegExp(`<(?:\\w+:)?${tag}>([^<]*)</(?:\\w+:)?${tag}>`, 'i')); return m ? m[1].trim() : null }
    // Per-warehouse breakdown (optional).
    const warehouses = [...p.matchAll(/<(?:\w+:)?InventoryLocation>[\s\S]*?<\/(?:\w+:)?InventoryLocation>/gi)].map((m) => {
      const b = m[0]
      const g = (tag) => { const mm = b.match(new RegExp(`<(?:\\w+:)?${tag}>([^<]*)</(?:\\w+:)?${tag}>`, 'i')); return mm ? mm[1].trim() : null }
      const val = b.match(/<(?:\w+:)?value>([^<]*)<\/(?:\w+:)?value>/i)
      return { id: g('inventoryLocationId'), name: g('inventoryLocationName'), quantity: val ? Number(val[1]) : null }
    })
    // Part-level total = the quantityAvailable that sits outside any InventoryLocationArray.
    const partOnly = p.replace(/<(?:\w+:)?InventoryLocationArray>[\s\S]*?<\/(?:\w+:)?InventoryLocationArray>/gi, '')
    const totalM = partOnly.match(/<(?:\w+:)?quantityAvailable>[\s\S]*?<(?:\w+:)?value>([^<]*)<\/(?:\w+:)?value>[\s\S]*?<\/(?:\w+:)?quantityAvailable>/i)
    let quantity = totalM ? Number(totalM[1]) : null
    if (!Number.isFinite(quantity) && warehouses.length) quantity = warehouses.reduce((s, w) => s + (Number(w.quantity) || 0), 0)
    out.push({
      partId: one('partId'), sku: one('partId'),
      color: one('partColor') || one('ColorName') || one('colorName'),
      size: one('labelSize') || one('LabelSize'),
      quantity: Number.isFinite(quantity) ? quantity : null,
      warehouses: warehouses.length ? warehouses : undefined,
    })
  }
  return out
}

/** Shared PromoStandards Inventory-v2 round-trip. SanMar and AlphaBroder speak the identical spec. */
async function psInventoryLevels({ endpoint, user, pass, productId, source, timeoutMs = 10000 }) {
  const xml = await psSoap({ endpoint, action: 'getInventoryLevels', xml: invEnvelope({ user, pass, productId }), timeoutMs })
  return parseInventoryLevels(xml).map((r) => ({
    source, sku: r.sku || r.partId, partId: r.partId, style: productId,
    color: r.color, size: r.size, quantity: r.quantity, warehouses: r.warehouses,
  }))
}

/**
 * Live SanMar inventory via PromoStandards Inventory Service v2.0.0 getInventoryLevels.
 * Returns null when SanMar creds are absent, [] when there is nothing to ask about, and — because
 * SanMar is UNVERIFIED (no live credentials exist) — null on ANY error so a supplier hiccup can
 * never throw into a quote. productId is the style number, exactly as lookupSanMar does it.
 */
export async function sanmarInventory(styleText, settings, { timeoutMs = 10000 } = {}) {
  try {
    const c = creds(settings).sanmar
    if (!(c.user && c.pass)) return null
    const { style } = parseGarmentText(styleText)
    const productId = style || String(styleText || '').trim()
    if (!productId) return []
    const endpoint = settings?.sanmar_inv_url || SANMAR_INV
    return await psInventoryLevels({ endpoint, user: c.user, pass: c.pass, productId, source: 'SanMar', timeoutMs })
  } catch { return null }   // unverified endpoint — degrade to nothing, never throw
}

/** AlphaBroder speaks the same Inventory-v2 spec on its own host. No guessed host — see lookupAlpha. */
export async function alphaInventory(styleText, settings, { timeoutMs = 10000 } = {}) {
  try {
    const c = creds(settings).alpha
    if (!(c.account && c.pass)) return null
    const endpoint = settings?.alpha_inv_url || process.env.ALPHA_INV_URL
    if (!endpoint) return null   // an unknown endpoint is not a connection
    const { style } = parseGarmentText(styleText)
    const productId = style || String(styleText || '').trim()
    if (!productId) return []
    return await psInventoryLevels({ endpoint, user: c.account, pass: c.pass, productId, source: 'AlphaBroder', timeoutMs })
  } catch { return null }
}

/**
 * Unified live inventory: try every connected distributor for on-hand stock, in the same order and
 * shape as lookupLive. S&S already returns stock through lookupSS (REST) — its behavior is left
 * untouched and simply mapped into the { source, sku, color, size, quantity } inventory shape;
 * SanMar / AlphaBroder answer via PromoStandards Inventory v2. Always resolves (never rejects): an
 * unconnected or erroring supplier yields empty rows so a quote is never blocked on stock.
 */
export async function liveInventory(style, settings, { timeoutMs = 8000, limit = 40 } = {}) {
  const st = supplierStatus(settings)
  const errors = []
  if (st.ss) {
    try {
      const r = await lookupSS(style, settings, { timeoutMs })
      if (r?.length) {
        const rows = r.map((x) => ({ source: 'S&S Activewear', sku: x.sku, color: x.color, size: x.size, quantity: Number(x.stock) || 0 }))
        return { source: 'S&S Activewear', live: true, rows: limit > 0 ? rows.slice(0, limit) : rows }
      }
    } catch (e) { errors.push(`S&S: ${e.message}`) }
  }
  if (st.sanmar) {
    try { const r = await sanmarInventory(style, settings, { timeoutMs }); if (r?.length) return { source: 'SanMar', live: true, rows: limit > 0 ? r.slice(0, limit) : r } }
    catch (e) { errors.push(`SanMar: ${e.message}`) }
  }
  if (st.alpha) {
    try { const r = await alphaInventory(style, settings, { timeoutMs }); if (r?.length) return { source: 'AlphaBroder', live: true, rows: limit > 0 ? r.slice(0, limit) : r } }
    catch (e) { errors.push(`AlphaBroder: ${e.message}`) }
  }
  return { source: null, live: false, rows: [], errors: errors.length ? errors : undefined }
}

/**
 * Unified lookup: try every connected distributor, fall back to the local catalog. Always
 * returns { source, products[] } so the UI never sees a blank screen.
 */
export async function lookupLive(style, settings, { timeoutMs = 8000, limit = 40 } = {}) {
  const st = supplierStatus(settings)
  const errors = []
  if (st.ss) {
    try { const r = await lookupSS(style, settings, { timeoutMs }); if (r?.length) return { source: 'S&S Activewear', live: true, products: limit > 0 ? r.slice(0, limit) : r } }
    catch (e) { errors.push(`S&S: ${e.message}`) }
  }
  if (st.sanmar) {
    try { const r = await lookupSanMar(style, settings, { timeoutMs }); if (r?.length) return { source: 'SanMar', live: true, products: limit > 0 ? r.slice(0, limit) : r } }
    catch (e) { errors.push(`SanMar: ${e.message}`) }
  }
  if (st.alpha) {
    try { const r = await lookupAlpha(style, settings, { timeoutMs }); if (r?.length) return { source: 'AlphaBroder', live: true, products: limit > 0 ? r.slice(0, limit) : r } }
    catch (e) { errors.push(`AlphaBroder: ${e.message}`) }
  }
  const q = String(style || '').toLowerCase()
  const rows = all('SELECT * FROM garments WHERE lower(style) LIKE ? OR lower(name) LIKE ? OR lower(brand) LIKE ? OR lower(sku) LIKE ?',
    `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`)
  return { source: 'catalog', live: false, products: rows, errors: errors.length ? errors : undefined }
}

const PO_COLORS = ['black', 'white', 'navy', 'heather', 'charcoal', 'red', 'royal', 'forest', 'maroon', 'sand', 'gold', 'orange', 'green', 'blue', 'purple', 'pink', 'gray', 'grey', 'ash', 'natural', 'kelly', 'cardinal', 'brown', 'teal']
/**
 * The colour of the BLANK — not the colour of the ink.
 *
 * This used to be `PO_COLORS.find(c => text.includes(c))`, which returns the first colour in the
 * ARRAY rather than the first in the TEXT. The estimate writes the blank and the imprint on one
 * line, so the ink spec won and a whole run was ordered in the wrong colour with no warning
 * anywhere — a colour *was* found, so `if (!color)` never fired:
 *
 *   "Gildan 5000 Tee — White — 3/0 Front (black, red, navy ink)" ordered BLACK
 *   "Gildan 5000 Tee — Navy (white ink)"                         ordered WHITE
 *   "Comfort Colors 1717 — Sand — 1/0 left chest (black ink)"    ordered BLACK
 *
 * Two rules, both about WHERE the colour lives rather than which colours exist:
 *  1. Parentheses are an ink spec. Never read a blank's colour out of them.
 *  2. The garment's colour sits after the style, in the "Style — Colour" shape the estimate
 *     writes and that `buildPurchaseOrder` already splits on. Scan that segment first; fall back
 *     to the whole string when it names none, so "Black Gildan 5000 — 3/0 front" still resolves
 *     rather than trading a wrong order for a missing one.
 * Within a scope the EARLIEST colour in the text wins, so "Charcoal Heather" is charcoal.
 */
const scanColor = (scope) => {
  let best = null
  for (const c of PO_COLORS) {
    const m = new RegExp(`\\b${c}\\b`).exec(scope)
    if (m && (best === null || m.index < best.at)) best = { color: c, at: m.index }
  }
  return best?.color || ''
}
const colorFrom = (text) => {
  const raw = String(text || '').toLowerCase().replace(/\([^)]*\)/g, ' ') // rule 1: ink is not the blank
  const dash = raw.indexOf('—')
  return (dash >= 0 && scanColor(raw.slice(dash + 1))) || scanColor(raw) // rule 2: colour segment first
    || bareColor(text) // rule 3: "Gildan 5000 T-shirt (Black) — 1/0 Front", nothing else in the brackets
}
/** The guided estimate used to write the garment color in brackets after the style, and every order
 *  built from one came back "no garment color". A bracket holding a color and not one other word is
 *  the blank; "(white ink)" and "(2 color front)" are still the print. */
const bareColor = (text) => {
  const inside = /\(([^()]*)\)\s*(?:—|$)/.exec(String(text || ''))?.[1]?.trim().toLowerCase()
  const found = inside ? scanColor(inside) : ''
  return found && found.toLowerCase() === inside ? found : ''
}

/**
 * THE split-shipment safeguard. Verbatim from SanMar's spec: "Submitting multiple lines for the
 * same product can result in inventory being sourced from a warehouse with insufficient stock."
 * So before any PO leaves the building, collapse to exactly one line per (sku|style, color, size)
 * with the quantities summed. This function is the single place that guarantee lives — pure and
 * unit-testable so it can never silently regress.
 */
export function consolidatePoLines(lines) {
  const map = new Map()
  for (const l of lines || []) {
    const qty = Number(l.qty) || 0
    if (qty <= 0) continue
    const key = `${String(l.sku || l.style || '').toUpperCase()}|${String(l.color || '').toLowerCase()}|${String(l.size || '').toUpperCase()}`
    const cur = map.get(key)
    if (cur) cur.qty += qty
    else map.set(key, { sku: l.sku || null, style: l.style || '', color: l.color || '', size: l.size || '', qty, unit_cost: l.unit_cost ?? null })
  }
  return [...map.values()]
}

/**
 * Emit a supplier PO for a job's garments — consolidated by (style,color,size) so it can't
 * split-ship. When no account is connected we return the PO document for the shop to place manually.
 */
export function buildPurchaseOrder(job, sizes, garmentText, settings, exact = null) {
  const match = costFor(garmentText)
  // `exact` is what the quote resolved against the distributor's live catalog: the SKU for each
  // size, and the distributor's own name for the colour. When every ordered size has one, the PO
  // names the precise blanks instead of a style-level code.
  const skus = exact?.skus && typeof exact.skus === 'object' ? exact.skus : null
  const color = (skus && exact.color) || colorFrom(garmentText)
  const style = (String(garmentText || '').split('—')[0].trim()) || match?.name || ''
  const raw = Object.entries(sizes || {}).filter(([, q]) => Number(q) > 0)
    .map(([size, qty]) => ({ sku: skus?.[String(size).toUpperCase()] || match?.sku || null, style, color, size, qty: Number(qty), unit_cost: match?.cost ?? null }))
  const exactSkus = !!skus && raw.length > 0 && raw.every((l) => skus[String(l.size).toUpperCase()])
  const lines = consolidatePoLines(raw) // one row per (sku,color,size); summed — never split-ships
  const total = lines.reduce((s, l) => s + l.qty * (l.unit_cost || 0), 0)
  const st = supplierStatus(settings)
  const warnings = []
  // `!match` was too narrow: an approximate hit is not a match, and it used to arrive carrying a
  // real SKU and matched:true, so the shop saw no warning at all before ordering the wrong blank.
  if (skus && !exactSkus) warnings.push('Some sizes on this line have no distributor SKU yet — open the quote, check stock, and save it again.')
  if (!exactSkus && (!match || !match.matched)) {
    warnings.push(match
      ? `No catalog SKU matched "${style}" — costed as ${match.name} for planning only. Set the exact style before submitting.`
      : 'No catalog SKU matched — set the exact style before submitting.')
  }
  if (!color) warnings.push('No garment color detected — confirm the color on the order.')
  return {
    job: job.job_number, garment: garmentText, color: color || null,
    lines,
    total_units: lines.reduce((s, l) => s + l.qty, 0),
    est_cost: Math.round(total * 100) / 100,
    supplier: st.ss ? 'S&S Activewear' : st.sanmar ? 'SanMar' : st.alpha ? 'AlphaBroder' : null,
    status: 'manual_required',
    // This builder resolves style-level catalog codes, not supplier size/color identifiers.
    // Even a single-size run must not send an unverified style code as an order identifier.
    submission_ready: false,
    // True when every line carries the distributor's own SKU for its size and colour, resolved
    // from live stock on the quote. Placing the order is still the shop's act — see the note.
    exact_skus: exactSkus,
    sku_source: exactSkus ? (exact.source || null) : null,
    submission_note: exactSkus
      ? `Each line carries the ${exact.source || 'distributor'} SKU for its size and color, taken from live stock on the quote. Download this PO and enter those SKUs in the supplier portal, then record the supplier confirmation here. This software does not place the order for you.`
      : st.ss
      ? 'Exact supplier SKUs for each size and color are not connected to this PO. Download it and place the order in the supplier portal, then record the supplier confirmation here.'
      : 'Download this PO and place the order with your supplier. Record it here only after the supplier has confirmed the order. This software does not submit SanMar or AlphaBroder orders.',
    warnings,
  }
}

/**
 * The purchase order for a WHOLE job — every garment on it, not just the first one.
 *
 * buildPurchaseOrder above takes one style and one grid, which is all a job used to carry: the
 * convert step merged every line's sizes into a single flat grid and kept the first line's
 * description as `garment`. A tees-and-hoodies order therefore bought the tee style for the
 * whole quantity and never ordered the hoodies at all — the shop found out on press day.
 *
 * `lines` is jobs.line_sizes: [{ description, garment, sizes }], one entry per sized quote line.
 * Each is costed against its OWN style, then consolidated together, so two styles stay two
 * groups (consolidatePoLines keys on sku|style + colour + size) and the no-split-shipment
 * guarantee is unchanged. Warnings are prefixed with the garment they belong to, because
 * "No catalog SKU matched" is useless when a PO covers three styles.
 */
const exactOf = (l) => (l?.skus ? { skus: l.skus, color: l.sku_color || '', source: l.sku_source || '' } : null)
export function buildJobPurchaseOrder(job, lines, settings) {
  const sized = (lines || []).filter((l) => l && l.sizes && Object.values(l.sizes).some((n) => Number(n) > 0))
  if (sized.length <= 1) {
    const one = sized[0]
    return buildPurchaseOrder(job, one?.sizes || {}, one?.description || one?.garment || '', settings, exactOf(one))
  }
  const parts = sized.map((l) => buildPurchaseOrder(job, l.sizes, l.description || l.garment, settings, exactOf(l)))
  const merged = consolidatePoLines(parts.flatMap((p) => p.lines))
  return {
    ...parts[0],
    garment: parts.map((p) => p.garment).filter(Boolean).join(' + '),
    color: null, // multiple garments, multiple colours — the per-line `color` is the truth
    lines: merged,
    exact_skus: parts.every((p) => p.exact_skus),
    sku_source: parts.every((p) => p.exact_skus) ? (parts[0].sku_source || null) : null,
    submission_note: parts.every((p) => p.exact_skus) ? parts[0].submission_note : parts.find((p) => !p.exact_skus).submission_note,
    total_units: merged.reduce((s, l) => s + l.qty, 0),
    est_cost: Math.round(merged.reduce((s, l) => s + l.qty * (l.unit_cost || 0), 0) * 100) / 100,
    warnings: parts.flatMap((p, i) => p.warnings.map((w) => `${parts[i].garment || `line ${i + 1}`}: ${w}`)),
  }
}

/**
 * Submit a PO to the connected distributor. S&S Activewear has a real REST write path
 * (POST /v2/orders/); SanMar (SubmitPO) and AlphaBroder are PromoStandards SOAP and stay a
 * documented connect-time seam. `dryRun` validates + consolidates without sending, so the UI
 * can preview exactly what would be ordered. Never sends unconsolidated lines.
 */
/**
 * Has this purchase order already gone out to the distributor?
 *
 * Submitting places a REAL, chargeable order, so the resubmit guard has to ask this question and
 * not "is the status exactly 'submitted'?". That narrower test let two real double-orders through:
 *
 *   · status is only written AFTER the awaited submit, so two clicks a second apart both read
 *     'draft' and both sent. The guard could not stop the case it was written for.
 *   · receivePurchaseOrder overwrites status with 'partial' or 'received' — which is exactly when
 *     a manager hits Submit again to chase a short delivery, silently re-ordering the whole run.
 *
 * A missing receipt does not prove failure. In-flight and uncertain records remain fenced
 * across process death; a manager can record the existing supplier confirmation after review.
 */
export function poAlreadySent(po) {
  // A crashed/expired request may already have reached the supplier. Time is not evidence
  // that another chargeable order is safe. This is a retry fence, not a success verdict.
  return ['submitting', 'submission_uncertain', 'submitted', 'placed_manually', 'partial', 'received', 'closed'].includes(String(po?.status || ''))
}

export async function submitPurchaseOrder(po, settings, { dryRun = false, poNumber } = {}) {
  const lines = consolidatePoLines(po.lines) // re-consolidate defensively — the guarantee, again
  const st = supplierStatus(settings)
  const handoff = {
    ok: false, pending: true, code: 'po_manual_required', supplier: po.supplier || null, lines,
    note: po.submission_note || 'Place the order with the supplier, then record their confirmation here. Nothing was submitted.'
  }
  if (!dryRun && po.submission_ready === false) return handoff
  if (!lines.length) throw new Error('Nothing to order')
  if (lines.some((l) => !l.sku)) throw new Error('Every line needs a distributor SKU — match the exact style first')

  // And every line needs its OWN SKU. consolidatePoLines keys on (sku|style, colour, size) so a
  // size run correctly stays four rows — but the shipped catalogue is style-level (G500 is "Gildan
  // 5000", not "Gildan 5000 White M"), so all four rows carry the same one. The S&S body below is
  // `{identifier, qty}` and has no size or colour field at all, so a 226-piece S/M/L/XL run left
  // the building as four identical lines of "G500": 226 pieces of one unknown size, charged, while
  // the local PO record still showed a correct grid so nothing looked wrong until the boxes came.
  //
  // A per-size distributor SKU only exists on a live lookup, which this synchronous builder does
  // not have, so the honest move is to refuse. It is the same rule the brand fallbacks follow one
  // screen up: a visible dead end is recoverable, a confidently wrong order is not. The PO
  // DOCUMENT is untouched — it has always carried size and colour per line — so "download it and
  // place it by hand" is a real answer, and it is the one the message gives.
  const cells = new Map()
  for (const l of lines) {
    const k = String(l.sku).toUpperCase()
    if (!cells.has(k)) cells.set(k, new Set())
    cells.get(k).add(`${String(l.color || '').toLowerCase()}|${String(l.size || '').toUpperCase()}`)
  }
  const collision = [...cells.entries()].find(([, set]) => set.size > 1)
  if (collision) {
    throw new Error(`SKU ${collision[0]} covers ${collision[1].size} different size/colour cells — the distributor needs one SKU per size and colour, and this order would arrive as ${collision[1].size} lots of the same item. Match the exact sizes against the distributor, or download the PO and place it by hand.`)
  }
  if (dryRun) return { ok: true, dry_run: true, supplier: po.supplier, lines, total_units: lines.reduce((s, l) => s + l.qty, 0) }
  if (!st.ss) return handoff

  if (st.ss) {
    const c = creds(settings).ss
    const auth = Buffer.from(`${c.account}:${c.key}`).toString('base64')
    const body = {
      // S&S order shape: one line per SKU with total qty — consolidation already guarantees that.
      poNumber: poNumber || po.job || `PSC-${Date.now()}`,
      shippingAddress: { customerNumber: c.account },
      lines: lines.map((l) => ({ identifier: l.sku, qty: l.qty })),
    }
    // SS_BASE, not a hardcoded host: every read path in this file already honours
    // SSACTIVEWEAR_API_BASE, so a self-hoster pointing it at a sandbox to rehearse the flow got
    // sandbox reads — and a real, chargeable order on submit. The one call that spends money was
    // the one call that ignored the setting.
    //
    // And a timeout, for the same reason the reads have one. Node's fetch has no default, so a
    // stalled connection left POST /api/jobs/:id/po/submit hanging forever. The manager reloads,
    // clicks Submit again, and if the first request had already landed at S&S that is two
    // shipments of the same blanks, billed.
    let res, data
    try {
      res = await fetch(`${SS_BASE}/orders/`, {
        method: 'POST',
        signal: AbortSignal.timeout(20000),
        redirect: 'error',
        headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      // Error text can contain credentials supplied to the provider. Never echo it into
      // activity, the purchase record or the browser, and never call an uncertain send failed.
      if (!res.ok) { await res.body?.cancel(); throw new Error('Provider did not confirm') }
      const reader = res.body?.getReader()
      if (!reader) throw new Error('Missing response body')
      const bytes=Buffer.alloc(1024*1024); let length=0
      try {
        while (true) {
          const {done,value}=await reader.read(); if(done)break
          if(length+value.byteLength>bytes.length)throw new Error('Response too large')
          bytes.set(value,length);length+=value.byteLength
        }
        data=JSON.parse(bytes.subarray(0,length).toString('utf8'))
      } finally { await reader.cancel().catch(()=>{}); reader.releaseLock() }
    } catch {
      throw Object.assign(new Error('The supplier has not confirmed the outcome. Check your supplier order history before placing anything again.'), {code:'po_submission_uncertain',expose:true})
    }
    // A success status without a usable supplier receipt still has an unknown outcome.
    const orderId = data?.orderNumber || data?.orderId || data?.id || null
    if (!['string','number'].includes(typeof orderId) || !/^[A-Za-z0-9][A-Za-z0-9._/-]{0,119}$/.test(String(orderId))) {
      throw Object.assign(new Error('S&S answered without an order number. The outcome is unknown; check your S&S order history before placing anything again.'), {code:'po_submission_uncertain',expose:true})
    }
    return { ok: true, supplier: 'S&S Activewear', order_id: orderId, lines }
  }

}

/* ==========================================================================================
 * blankCost — the one function quoting calls.
 *
 * Order: fresh cache → live distributor → seeded catalog → the shop's default. Every layer
 * returns the SAME shape with a `source`, so an estimate can always say where its cost came
 * from instead of presenting a guess as a fact.
 *
 * Two design constraints drove this:
 *  1. A quote must not wait on a distributor. The live call is capped hard, and any timeout or
 *     error falls through to the catalog rather than failing the estimate.
 *  2. A 200-piece order must not make 200 API calls. Results are cached per style for 12 hours,
 *     which also means the second quote of the day for a house blank is instant.
 * ========================================================================================== */

const BLANK_TTL_MS = 12 * 60 * 60 * 1000

function cacheKey(text) { return normText(text).slice(0, 120) }

function cacheRead(key) {
  const row = get('SELECT payload, updated_at FROM blank_cache WHERE key = ?', key)
  if (!row) return null
  const age = Date.now() - new Date(row.updated_at + 'Z').getTime()
  if (!(age >= 0) || age > BLANK_TTL_MS) return null
  try { return JSON.parse(row.payload) } catch { return null }
}

function cacheWrite(key, rows) {
  run(`INSERT INTO blank_cache (key, payload, updated_at) VALUES (?,?,?)
       ON CONFLICT(key) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`,
    key, JSON.stringify(rows), now())
}

/** Pick the SKU matching the wanted colour/size, else the cheapest base-size row. */
export function pickSku(rows, { color, size } = {}) {
  if (!rows?.length) return null
  const wantC = normText(color), wantS = normText(size)
  const priced = rows.filter((r) => Number(r.cost) > 0)
  if (!priced.length) return null
  let pool = priced
  if (wantC) { const m = pool.filter((r) => normText(r.color) === wantC); if (m.length) pool = m
    else { const p = pool.filter((r) => normText(r.color).includes(wantC)); if (p.length) pool = p } }
  if (wantS) { const m = pool.filter((r) => normText(r.size) === wantS); if (m.length) return m[0] }
  // No size asked for: quote the base size, which is the cheapest — never an accidental 4XL.
  return pool.slice().sort((a, b) => a.cost - b.cost)[0]
}

/** Per-size costs for one style, so size upcharges come from the distributor, not a setting. */
export function sizeCosts(rows, { color } = {}) {
  const out = {}
  const wantC = normText(color)
  for (const r of rows || []) {
    if (!(Number(r.cost) > 0) || !r.size) continue
    if (wantC && normText(r.color) !== wantC) continue
    const k = String(r.size).toUpperCase()
    if (out[k] == null || r.cost < out[k]) out[k] = r.cost
  }
  return out
}

/**
 * Resolve a blank cost for free text like "200 Gildan 5000 in Black".
 * Never throws — a supplier outage degrades the source, not the quote.
 */
export async function blankCost(garmentText, settings, { color = '', size = '', timeoutMs = 6000, allowLive = true } = {}) {
  const fallback = Number(settings?.default_garment_cost) > 0 ? Number(settings.default_garment_cost) : 3.2
  const key = cacheKey(garmentText)
  const parsed = parseGarmentText(garmentText)
  let rows = null, source = null, live = false, error = null

  if (key) {
    const cached = cacheRead(key)
    if (cached?.rows?.length) { rows = cached.rows; source = cached.source; live = true }
  }

  if (!rows && allowLive && key && supplierStatus(settings).connected) {
    try {
      const r = await lookupLive(garmentText, settings, { timeoutMs, limit: 0 })
      if (r?.live && r.products?.length) {
        rows = r.products; source = r.source; live = true
        cacheWrite(key, { source: r.source, rows })
      }
    } catch (e) { error = e.message }
  }

  if (rows?.length) {
    const hit = pickSku(rows, { color, size })
    if (hit) {
      return { cost: Number(hit.cost), source, live: true, sku: hit.sku, stock: hit.stock,
        name: [hit.brand, hit.style].filter(Boolean).join(' ') || hit.name, color: hit.color, size: hit.size,
        image: hit.image || null, sizeCosts: sizeCosts(rows, { color }), matched: true, error }
    }
  }

  // `matched` was hardcoded true here, so even an explicitly approximate catalogue guess came back
  // to ROI and the PO as a confirmed blank. Carry what costFor actually decided.
  const cat = costFor(garmentText)
  if (cat) return { cost: cat.cost, source: 'catalog', live: false, sku: cat.sku, name: cat.name, matched: cat.matched !== false, approximate: !!cat.approximate, basis: cat.basis || 'catalog', error }

  return { cost: fallback, source: 'default', live: false, sku: null,
    name: [parsed.brand, parsed.style].filter(Boolean).join(' ') || null, matched: false, error }
}

/** Human line for an estimate: "Gildan 5000 · $3.42 live from S&S Activewear · 1,035 in stock". */
export function blankCostLabel(b) {
  if (!b) return ''
  const bits = [b.name || 'Blank', shopFormat().money(b.cost)]
  if (b.live) bits.push(`live from ${b.source}`)
  else if (b.source === 'catalog') bits.push(b.basis === 'yours' ? 'your price' : b.basis === 'approximate' ? 'approximate — not this exact blank' : 'catalog estimate')
  else bits.push('your default — connect a supplier for live cost')
  if (b.stock > 0) bits.push(`${b.stock.toLocaleString()} in stock`)
  return bits.join(' · ')
}


/* ==========================================================================================
 * PO persistence + receiving. A built PO (from buildPurchaseOrder) becomes a real record with
 * lines; goods are received per size cell; shortages fall out of ordered − received.
 * ========================================================================================== */

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100

const poError = (message, code, status=400) => Object.assign(new Error(message), {code,status,expose:true})
const poManifest = po => JSON.stringify({job:po.job,po_number:po.po_number,supplier:po.supplier||'',lines:consolidatePoLines(po.lines).map(l=>({sku:l.sku,style:l.style,color:l.color,size:l.size,qty:l.qty,unit_cost:l.unit_cost}))})
export function purchaseOrderPlacement(po) {
  if (po?.manual_confirmation) return 'confirmed_manual'
  if (po?.order_id && po?.submitted_at) return 'confirmed_supplier'
  if (po?.status === 'submitting') return 'submitting'
  if (po?.status === 'submission_uncertain' || po?.status === 'failed') return 'unknown'
  if (po && ['placed_manually','submitted','partial','received','closed'].includes(po.status)) return 'unverified_legacy'
  return 'manual_required'
}

/** The preview and acknowledgement use the same persisted ordered quantities, never current
 * job edits masquerading as an old PO. The digest binds a stale browser to exactly this review. */
export function purchaseOrderReview(job, lines, settings) {
  const built=buildJobPurchaseOrder(job,lines,settings)
  built.po_number=`PSC-${job.job_number}`
  const prior=get('SELECT id FROM purchase_orders WHERE job_id=? AND po_number=? ORDER BY id DESC LIMIT 1',job.id,built.po_number)
  const stored=prior ? getPurchaseOrder(prior.id) : null
  const po=stored ? {...built,supplier:stored.supplier,lines:stored.lines.map(l=>({sku:l.sku,style:l.style,color:l.color,size:l.size,qty:l.qty_ordered,unit_cost:l.unit_cost})),total_units:stored.ordered,est_cost:stored.est_cost} : built
  return {...po,purchase_order:stored,placement_state:purchaseOrderPlacement(stored),review_key:createHash('sha256').update(poManifest(po)).digest('hex')}
}

/** Record a manager's supplier confirmation; this function never orders goods. */
export function confirmManualPurchaseOrder(job, review, body, actor='Manager') {
  return tx(()=>{
    if(body?.confirmed!==true)throw poError('Confirm that you checked the supplier order and its quantities.','po_confirmation_required')
    const supplier=typeof body.supplier==='string'?body.supplier.trim():''
    const reference=typeof body.reference==='string'?body.reference.trim():''
    if(!supplier || supplier.length>100 || !reference || reference.length>120 || /[\u0000-\u001f\u007f]/.test(supplier+reference))throw poError('Enter the supplier and their order or confirmation reference.','po_confirmation_reference')
    if(body.review_key!==review.review_key)throw poError('This purchase order changed. Reopen it and review the quantities.','po_review_conflict',409)
    const found=get('SELECT id FROM purchase_orders WHERE job_id=? AND po_number=? ORDER BY id DESC LIMIT 1',job.id,review.po_number)
    const current=found ? getPurchaseOrder(found.id) : null
    if(current){
      const actual={...review,supplier:current.supplier,lines:current.lines.map(l=>({sku:l.sku,style:l.style,color:l.color,size:l.size,qty:l.qty_ordered,unit_cost:l.unit_cost}))}
      if(poManifest(actual)!==poManifest(review))throw poError('This purchase order changed. Reopen it and review the quantities.','po_review_conflict',409)
    }
    if(current?.manual_confirmation){
      if(current.manual_confirmation.supplier!==supplier || current.manual_confirmation.reference!==reference || current.manual_confirmation.manifest!==poManifest(review))throw poError('This PO already has a different recorded confirmation.','po_confirmation_conflict',409)
      return {ok:true,already:true,purchase_order:current}
    }
    if(current?.order_id && current?.submitted_at)throw poError('This PO already has a supplier submission receipt.','po_already_submitted',409)
    if(current?.status==='submitting'){
      const stamp=Date.parse(String(current.updated_at||'').replace(' ','T')+'Z')
      if(!Number.isFinite(stamp) || Date.now()-stamp<5*60*1000)throw poError('A supplier submission may still be running. Wait for it to finish, then check the supplier order history.','po_submitting',409)
    }
    if(!review.lines.length)throw poError('This job has no sized quantities to order.','po_empty')
    const po=current || insertPurchaseOrder(job,review,{status:'manual_required'})
    run('INSERT INTO po_manual_confirmations(po_id,supplier,reference,manifest,recorded_by,confirmed_at) VALUES(?,?,?,?,?,?)',po.id,supplier,reference,poManifest(review),String(actor||'Manager').slice(0,120),now())
    // Receiving history and a short-close stay intact. Recording placement does not count stock.
    run("UPDATE purchase_orders SET status=CASE WHEN status IN ('partial','received','closed') THEN status ELSE 'placed_manually' END,updated_at=? WHERE id=?",now(),po.id)
    return {ok:true,already:false,purchase_order:getPurchaseOrder(po.id)}
  })
}

/** Persist a built PO (and its consolidated lines) as one atomic record. Returns the stored PO. */
export function createPurchaseOrder(job, po, { status } = {}) {
  return tx(() => insertPurchaseOrder(job,po,{status}))
}
function insertPurchaseOrder(job, po, {status} = {}) {
    const poId = Number(run(
      `INSERT INTO purchase_orders (job_id, po_number, supplier, status, total_units, est_cost, notes, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      job?.id ?? null, po.po_number || `PO-${job?.job_number || 'X'}`, po.supplier || null,
      status || po.status || 'draft', po.total_units || 0, r2(po.est_cost), '', now(), now()).lastInsertRowid)
    for (const l of po.lines || []) {
      run(`INSERT INTO po_lines (po_id, sku, style, color, size, qty_ordered, qty_received, unit_cost)
           VALUES (?,?,?,?,?,?,?,?)`,
        poId, l.sku || null, l.style || null, l.color || null, l.size || null,
        Number(l.qty) || 0, 0, l.unit_cost ?? null)
    }
    return getPurchaseOrder(poId)
}

/** One PO with its lines and per-line shortage, plus a rolled-up receiving state. */
export function getPurchaseOrder(poId) {
  const po = get('SELECT * FROM purchase_orders WHERE id = ?', poId)
  if (!po) return null
  const lines = all('SELECT * FROM po_lines WHERE po_id = ? ORDER BY id', poId).map((l) => ({
    ...l, short: Math.max(0, (l.qty_ordered || 0) - (l.qty_received || 0)),
  }))
  const ordered = lines.reduce((a, l) => a + (l.qty_ordered || 0), 0)
  const received = lines.reduce((a, l) => a + (l.qty_received || 0), 0)
  const manual_confirmation=get('SELECT * FROM po_manual_confirmations WHERE po_id=?',poId)||null
  return { ...po, lines, ordered, received, short: Math.max(0, ordered - received),manual_confirmation,
    placement_state:purchaseOrderPlacement({...po,manual_confirmation}),fully_received: ordered > 0 && received >= ordered }
}

/** All POs for a job (newest first), each rolled up. */
export function purchaseOrdersForJob(jobId) {
  return all('SELECT id FROM purchase_orders WHERE job_id = ? ORDER BY id DESC', jobId)
    .map((r) => getPurchaseOrder(r.id))
}

/**
 * Receive quantities against a PO. `receipts` is [{ line_id, qty }]. Clamps each line so received
 * never exceeds ordered (a mis-scan can't create negative shortage), recomputes PO status
 * (draft/submitted → partial → received), and returns the updated PO.
 */
export function receivePurchaseOrder(poId, receipts, { by } = {}) {
  const po = get('SELECT * FROM purchase_orders WHERE id = ?', poId)
  if (!po) return null
  tx(() => {
    for (const r of receipts || []) {
      // A row the UI failed to build, or any caller posting a sparse array, arrives as null — and
      // `r.line_id` on null threw, so the receiving screen answered a bare 500 on the one action
      // that books goods in. Skip what is not a receipt; book what is.
      if (!r || typeof r !== 'object') continue
      const line = get('SELECT * FROM po_lines WHERE id = ? AND po_id = ?', Number(r.line_id), poId)
      if (!line) continue
      const add = Number(r.qty) || 0
      if (!add) continue
      const capped = Math.max(0, Math.min((line.qty_ordered || 0), (line.qty_received || 0) + add))
      run('UPDATE po_lines SET qty_received = ? WHERE id = ?', capped, line.id)
    }
    const rolled = getPurchaseOrder(poId)
    // A negative `add` walks a mis-receipt back — the clamp above has always allowed it, and the
    // receiving dialog now sends it. So the status has to be able to walk back too. It used to
    // fall through to `po.status`, which was read BEFORE the correction: an order emptied back to
    // zero still said 'received', the card still printed "✓ Fully received" over nothing, and
    // short-close still 409'd on it. The shop was out of exits a second time.
    //
    // It must never fall back to 'draft'. 'draft' is not in poAlreadySent(), so the idempotency
    // guard on /po/submit would wave a second REAL, chargeable order through. An order that has
    // been placed stays placed: 'submitted' if the distributor confirmed it, 'placed_manually'
    // if a human typed it into the portal.
    const status = rolled.fully_received ? 'received'
      : rolled.received > 0 ? 'partial'
      : ['received', 'partial'].includes(po.status) ? (po.submitted_at ? 'submitted' : 'placed_manually')
      : po.status
    run('UPDATE purchase_orders SET status = ?, updated_at = ? WHERE id = ?', status, now(), poId)
  })
  return getPurchaseOrder(poId)
}
