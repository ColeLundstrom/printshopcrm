/**
 * CSV import — "your data is not the moat." Shops leave competitors because leaving means losing
 * their customer list; this makes coming IN just as easy. Parses a customer export from Printavo,
 * shopVOX, DecoNetwork, QuickBooks, a spreadsheet — whatever — and maps its columns onto contacts.
 *
 * The parser is RFC-4180-ish: quoted fields, embedded commas, embedded newlines, doubled quotes,
 * and CRLF. No dependency — it reads the bytes.
 */
import { shopFormat } from './db.mjs'
import { postalAddress } from './addresses.mjs'
import { IMPORT_PRESETS, detectImportPreset, presetMapping, normHeader } from './import-presets.mjs'

/** Parse CSV text into an array of row objects keyed by the (lowercased, trimmed) header. */
export function parseCsv(text) {
  const rows = parseRows(String(text || ''))
  if (!rows.length) return []
  const headers = rows[0].map((h) => String(h || '').trim().toLowerCase())
  return rows.slice(1)
    .filter((r) => r.some((c) => String(c).trim() !== '')) // drop blank lines
    .map((r) => { const o = {}; headers.forEach((h, i) => { if (h) o[h] = (r[i] ?? '').trim() }); return o })
}

/** Split raw CSV into a grid of cells, honoring quotes/escapes/newlines. */
function parseRows(text) {
  const rows = []
  let row = [], field = '', inQuotes = false
  const s = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (inQuotes) {
      if (ch === '"') { if (s[i + 1] === '"') { field += '"'; i++ } else inQuotes = false }
      else field += ch
    } else if (ch === '"' && field === '') inQuotes = true // a quote only opens a field at its start
    else if (ch === '"') field += ch                       // mid-field quote (e.g. 5'6") is a literal
    else if (ch === ',') { row.push(field); field = '' }
    else if (ch === '\n') { row.push(field); rows.push(row); row = []; field = '' }
    else field += ch
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row) }
  return rows
}

// Header synonyms across the common services. First match wins.
const COLS = {
  name: ['name', 'customer', 'customer name', 'contact', 'contact name', 'full name', 'client', 'client name'],
  first: ['first name', 'firstname', 'first', 'given name'],
  last: ['last name', 'lastname', 'last', 'surname', 'family name'],
  email: ['email', 'e-mail', 'email address', 'primary email', 'contact email'],
  phone: ['phone', 'phone number', 'telephone', 'mobile', 'cell', 'cell phone', 'primary phone', 'contact phone'],
  company: ['company', 'company name', 'organization', 'organisation', 'business', 'business name', 'account', 'account name'],
  notes: ['notes', 'note', 'description', 'comments'],
  tags: ['tags', 'tag', 'group', 'groups', 'labels', 'category', 'type'],
  billing_address: ['billing_address', 'billing address', 'billing address 1', 'billing address1', 'billing street', 'address', 'address 1', 'street address', 'street'],
  billing_address_line2: ['billing address 2', 'billing address2', 'address 2', 'address2', 'suite'],
  billing_city: ['billing city', 'city'],
  billing_region: ['billing state', 'billing province', 'state', 'province', 'region'],
  billing_postal_code: ['billing zip', 'billing zip code', 'billing postal code', 'zip', 'zip code', 'postal code', 'postcode'],
  billing_country: ['billing country', 'country'],
  shipping_address: ['shipping_address', 'shipping address', 'shipping address 1', 'shipping address1', 'shipping street', 'ship to address'],
  shipping_address_line2: ['shipping address 2', 'shipping address2', 'ship to address 2'],
  shipping_city: ['shipping city', 'ship to city'],
  shipping_region: ['shipping state', 'shipping province', 'ship to state'],
  shipping_postal_code: ['shipping zip', 'shipping zip code', 'shipping postal code', 'ship to zip'],
  shipping_country: ['shipping country', 'ship to country'],
  // What a customer's tax and credit standing was in the system the shop is leaving. These three
  // were detection signatures for the Printavo / YoPrint presets and nothing else: a resale
  // customer arrived taxable (and was taxed on the next quote) and a Net 30 account arrived Net 15
  // (and was chased two weeks early).
  tax_exempt: ['tax_exempt', 'tax exempt', 'tax exempt?', 'is tax exempt', 'exempt', 'non taxable', 'nontaxable'],
  tax_exempt_id: ['tax_exempt_id', 'tax exempt id', 'tax exempt number', 'resale number', 'resale no', 'resale certificate', 'resale certificate number', 'tax resale no', 'exemption certificate', 'reseller permit'],
  payment_term: ['payment_term', 'payment term', 'payment terms', 'terms', 'default payment term', 'net terms', 'payment term days', 'net days'],
}
// Collapse embedded newlines/tabs/control chars to a single space. A name/company/phone never
// legitimately spans lines, so a multi-line value is a malformed-CSV artifact (e.g. a stray quote
// merged several rows) — flatten it so the damage stays bounded and visible in the import preview.
const clean = (v) => String(v ?? '').replace(/[\u0000-\u001F]+/g, ' ').replace(/\s{2,}/g, ' ').trim()
const pick = (row, keys) => { for (const k of keys) if (row[k] != null && String(row[k]).trim() !== '') return clean(row[k]); return '' }
function contactPostal(row, kind) {
  const raw = key => {
    for (const alias of COLS[key]) if (row[alias] != null && String(row[alias]).trim()) return String(row[alias])
    return ''
  }
  const city = raw(kind + '_city'), region = raw(kind + '_region'), postal = raw(kind + '_postal_code')
  const locality = [city, [region, postal].filter(Boolean).join(' ')].filter(Boolean).join(', ')
  return postalAddress([raw(kind + '_address'), raw(kind + '_address_line2'), locality, raw(kind + '_country')].filter(Boolean).join('\n'), kind === 'billing' ? 'Billing address' : 'Shipping address')
}

/** yes / true / 1 / y / x / exempt → true; no / false / 0 / taxable → false; anything else → null (say nothing). */
export function parseExempt(v) {
  const t = String(v ?? '').trim().toLowerCase()
  if (!t) return null
  if (/^(y|yes|true|t|1|x|exempt|tax exempt|non-?taxable|resale)$/.test(t)) return true
  if (/^(n|no|false|f|0|taxable|not exempt)$/.test(t)) return false
  return null
}
/**
 * An export's payment terms → one of this app's four (lib/payment-terms.mjs), or '' when it names
 * something the app has no equivalent for (Net 60, 2/10 Net 30). Blank is "not said", and the
 * contact then keeps the default — never a guess at the nearest term.
 */
export function parsePaymentTerm(v) {
  const t = String(v ?? '').trim().toLowerCase().replace(/[_\-]+/g, ' ')
  if (!t) return ''
  if (/^(due on receipt|due upon receipt|on receipt|upon receipt|cod|cash on delivery|prepaid|pre paid|immediate|due now|net 0|0|0 days)$/.test(t)) return 'due_on_receipt'
  const m = /^(?:net\s*)?(\d{1,3})(?:\s*days?)?$/.exec(t)
  if (m && ['15', '30', '45'].includes(m[1])) return `net_${m[1]}`
  return ''
}

/**
 * Map one parsed row onto a contact. Combines First/Last when there's no single Name column, and
 * falls back to the company as the name (a B2B export often has only a business). Returns null when
 * there's nothing usable to name the record (contacts require a name).
 */
export function mapContactRow(row) {
  let name = pick(row, COLS.name)
  if (!name) {
    const fn = pick(row, COLS.first), ln = pick(row, COLS.last)
    name = `${fn} ${ln}`.trim()
  }
  const company = pick(row, COLS.company)
  if (!name) name = company // B2B export with only a business name
  if (!name) return null
  const billing = contactPostal(row, 'billing'), shipping = contactPostal(row, 'shipping')
  const exempt = parseExempt(pick(row, COLS.tax_exempt))
  // A resale number on file is the exemption, unless the export explicitly says "not exempt".
  const exemptId = exempt === false ? '' : pick(row, COLS.tax_exempt_id).slice(0, 80)
  const term = parsePaymentTerm(pick(row, COLS.payment_term))
  return {
    name: name.slice(0, 120),
    email: pick(row, COLS.email).slice(0, 160).toLowerCase(),
    // Spreadsheets and Square's export prefix a number with an apostrophe to keep "+1…" as text.
    // Left on, the phone check refused the whole customer (issue #35). It marks text; it is not a digit.
    phone: pick(row, COLS.phone).replace(/^'+(?=[+(\d])/, '').slice(0, 40),
    company: (company && company !== name) ? company.slice(0, 120) : '',
    notes: pick(row, COLS.notes).slice(0, 500),
    tags: pick(row, COLS.tags).replace(/[;|]/g, ',').split(',').map((t) => t.trim()).filter(Boolean).slice(0, 6).join(','),
    ...(billing ? { billing_address: billing } : {}),
    ...(shipping ? { shipping_address: shipping } : {}),
    // Only when the file says so: an absent or unreadable cell leaves the shop's defaults alone.
    ...(exempt === true || exemptId ? { tax_exempt: exempt === false ? 0 : 1 } : {}),
    ...(exemptId ? { tax_exempt_id: exemptId } : {}),
    ...(term ? { payment_term: term } : {}),
  }
}

/** Which of the recognized fields a header set actually provides — for the UI's column preview. */
export function detectColumns(headers) {
  const h = (headers || []).map((x) => String(x).toLowerCase().trim())
  const has = (keys) => keys.some((k) => h.includes(k))
  return {
    name: has(COLS.name) || (has(COLS.first) && has(COLS.last)) || has(COLS.first) || has(COLS.company),
    email: has(COLS.email), phone: has(COLS.phone), company: has(COLS.company),
    tags: has(COLS.tags), notes: has(COLS.notes),
    ...(has(COLS.tax_exempt) || has(COLS.tax_exempt_id) ? { tax_exempt: true } : {}),
    ...(has(COLS.payment_term) ? { payment_term: true } : {}),
    ...(Object.entries(COLS).some(([key, aliases]) => key.startsWith('billing_') && has(aliases)) ? { billing_address: true } : {}),
    ...(Object.entries(COLS).some(([key, aliases]) => key.startsWith('shipping_') && has(aliases)) ? { shipping_address: true } : {}),
  }
}

// ─── Order / estimate history import ────────────────────────────────────────
// Printavo, YoPrint, shopVOX, DecoNetwork, Printful, a spreadsheet — same idea as contacts, but
// the record is an order line. "Your data is not the moat": a shop can bring its whole quote/order
// history in, so switching TO us costs nothing. These are PURE — they parse + normalize only; the
// caller does the DB inserts (preview first, then commit).

// Header synonyms for order columns. Each list is ordered MOST AUTHORITATIVE FIRST, and that
// order is what decides when one file carries two headers that both resolve to the same field.
//
// It used to be decided by the order of the COLUMNS in the file, which is not something the shop
// exporting the file knows it is choosing. `subtotal` and `total` are both synonyms for `total`,
// and a Printavo / shopVOX / QuickBooks export writes `Subtotal, Sales Tax, Total` in that order
// — so the pre-tax figure won, and a $3,003.94 order was imported as a $3,003.94-less-tax
// invoice of $2,775.00, raised unpaid, chased by A/R aging, the customer statement, the
// Outstanding KPI, the dunning email and the QuickBooks export. Reordering the same three columns
// imported the same order at the right number. A shop migrating a year of open receivables at
// 8.25% brought in $60,000 of A/R as $55,427 and had no screen that would ever ask for the rest,
// and no undo but a hand re-import. `unit_price` and `customer_name` had the same latency.
const ORDER_COLS = {
  customer_name: ['customer', 'customer name', 'customer full name', 'client', 'client name', 'contact', 'contact name', 'company', 'company name', 'account', 'account name', 'name', 'bill to', 'customer company'],
  customer_email: ['email', 'e-mail', 'email address', 'customer email', 'contact email', 'client email'],
  order_number: ['order #', 'order number', 'order no', 'order', 'invoice #', 'invoice number', 'invoice no', 'invoice', 'visual id', 'quote #', 'quote number', 'quote', 'estimate #', 'estimate number', 'so #', 'sales order', 'sales order #', 'job #', 'job number', 'job', 'id', '#', 'num', 'txn number', 'txn #'],
  date: ['date', 'order date', 'created', 'created date', 'created at', 'invoice date', 'quote date', 'estimate date', 'issued', 'issue date'],
  status: ['status', 'order status', 'payment status', 'stage', 'state', 'production status', 'workflow', 'workflow status', 'invoice status'],
  garment: ['product', 'style', 'garment', 'item', 'style number', 'style #', 'style name', 'description', 'line item', 'product name', 'item name'],
  quantity: ['qty', 'quantity', 'total qty', 'total quantity', 'pieces', 'units'],
  unit_price: ['unit price', 'price', 'unit cost', 'price each', 'each', 'rate', 'unit'],
  // `subtotal` and `tax` are fields of their own (below). They used to be read as the total, or not
  // read at all: an export with no Total column still falls back to subtotal + tax at the fold.
  total: ['total', 'amount', 'order total', 'invoice total', 'grand total', 'line total', 'total price', 'total amount', 'total with tax', 'value'],
  subtotal: ['subtotal', 'sub total', 'order subtotal', 'subtotal amount', 'pre tax total', 'total before tax', 'net total', 'total untaxed'],
  tax: ['sales tax', 'tax', 'tax total', 'total tax', 'tax amount', 'sales tax amount', 'vat', 'gst'],
  // What had actually been collected, and what was still owed. Without these every part-paid and
  // deposit-paid order arrived as fully unpaid, and the migrating shop's open A/R was overstated
  // by every dollar its customers had already handed over.
  amount_paid: ['amount paid', 'paid', 'payments', 'total paid', 'paid amount', 'payment total', 'total payments', 'paid to date', 'deposit paid', 'deposit received'],
  balance: ['amount outstanding', 'balance due', 'balance', 'amount due', 'outstanding', 'outstanding balance', 'balance remaining', 'remaining balance', 'open balance'],
  decoration: ['decoration', 'imprint', 'print type', 'method', 'process', 'service', 'print method', 'decoration type'],
  due_date: ['due', 'due date', 'customer due date', 'production due date', 'due on', 'in hands', 'in-hands', 'in hand date', 'in hands date', 'ship date', 'delivery date', 'needed by', 'deadline'],
  payment_due_date: ['payment due date', 'payment due', 'invoice due date', 'invoice due', 'payment due on', 'net due date'],
  po_number: ['po number', 'po #', 'po', 'customer po', 'purchase order', 'purchase order number', 'purchase order #', 'po no'],
  title: ['nickname', 'title', 'job name', 'order name', 'order nickname', 'job title', 'project', 'project name', 'order title'],
  notes: ['notes', 'note', 'production notes', 'production note', 'comments', 'memo', 'internal notes', 'details'],
}
// The same synonyms with separators folded (order_number, order-number and "Order Number" are one
// header). Exact spelling is tried first so the ranks above keep their meaning; this is the
// fallback that lets a snake_case export map at all.
const ORDER_COLS_NORM = Object.fromEntries(Object.entries(ORDER_COLS).map(([field, syns]) => [field, syns.map(normHeader)]))

// Size columns. Header (lowercased) → canonical size key. Covers the common apparel run.
const SIZE_ALIASES = {
  xs: 'XS', s: 'S', sm: 'S', small: 'S', m: 'M', md: 'M', medium: 'M', l: 'L', lg: 'L', large: 'L',
  xl: 'XL', 'x-large': 'XL', 'xlarge': 'XL',
  '2xl': '2XL', xxl: '2XL', '2x': '2XL', '2xlarge': '2XL',
  '3xl': '3XL', xxxl: '3XL', '3x': '3XL',
  '4xl': '4XL', xxxxl: '4XL', '4x': '4XL',
  '5xl': '5XL', '5x': '5XL', '6xl': '6XL', '6x': '6XL',
  ost: 'OSFA', osfa: 'OSFA', 'one size': 'OSFA',
}

/** Coerce a money string ("$1,234.56", "(1,200.00)", "1.200,50") to a Number, or null. */
export function coerceMoney(v) {
  if (v == null) return null
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  let s = String(v).trim()
  if (s === '') return null
  const negative = /^\(.*\)$/.test(s) || /-/.test(s) // (1,200) or -1,200 → negative
  s = s.replace(/[^0-9.,]/g, '') // strip currency symbols, spaces, parens, minus
  if (s === '') return null
  // Decide the decimal separator. If both present, the last one is the decimal.
  const lastComma = s.lastIndexOf(','), lastDot = s.lastIndexOf('.')
  if (lastComma > -1 && lastDot > -1) {
    if (lastComma > lastDot) s = s.replace(/\./g, '').replace(',', '.') // 1.200,50 → 1200.50
    else s = s.replace(/,/g, '') // 1,200.50 → 1200.50
  } else if (lastComma > -1) {
    // Only commas: decimal if it looks like a cents group — a single comma with exactly two
    // digits after it. The integer part is NOT bounded at three: a thousands group is always
    // exactly three digits, so ",\d\d" at the end of the string can never be one, whatever comes
    // before it. Requiring \d{1,3} meant "1234,56" — an ordinary four-figure European total —
    // had its comma stripped and imported as $123,456.00, a hundred times the real number.
    if (/^\d+,\d{2}$/.test(s)) s = s.replace(',', '.')
    else s = s.replace(/,/g, '')
  } else if (lastDot > -1) {
    // Only dots. A European thousands group ("1.200" = twelve hundred, "1.200.000") has 3-digit
    // groups; anything else is a decimal point. Without this, 1.200 imported as $1.20.
    //
    // But nobody writes a thousands group with a leading zero, so "0.750" — how a three-decimal
    // unit price comes out of plenty of exports — is seventy-five cents and never seven hundred
    // and fifty dollars. It was importing as the latter: a thousandfold error on a per-piece
    // price, multiplied by the quantity on every line it touched.
    if (/^[1-9]\d{0,2}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '')
  }
  const n = Number(s)
  if (!Number.isFinite(n)) return null
  return negative ? -Math.abs(n) : n
}

/** Coerce a date string to ISO "YYYY-MM-DD", or null if it can't be understood. */
export function coerceDate(v) {
  if (v == null) return null
  const s = String(v).trim()
  if (s === '') return null
  // Already ISO (optionally with time) — take the date part.
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (m) return isoOrNull(+m[1], +m[2], +m[3])
  // MM/DD/YYYY or MM-DD-YYYY or M/D/YY (US-first, the dominant format in these exports).
  m = s.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})/)
  if (m) {
    let [, mo, da, yr] = m.map(Number)
    if (yr < 100) yr += yr < 70 ? 2000 : 1900
    // If the first field can't be a month but the second can, it's D/M/Y.
    if (mo > 12 && da <= 12) [mo, da] = [da, mo]
    return isoOrNull(yr, mo, da)
  }
  // "Jan 5, 2026" / "5 January 2026" and similar — lean on Date. A string with no zone is parsed
  // as LOCAL midnight, so read it back with the local getters: the UTC date of a local parse is
  // the day before anywhere east of UTC (TZ=Asia/Tokyo imported "Jan 5" as 2026-01-04). Only a
  // string that names its own zone is read back in UTC.
  const t = Date.parse(s)
  if (!Number.isNaN(t)) {
    const d = new Date(t)
    if (/\b(?:GMT|UTC|Z)\b|[+-]\d{2}:?\d{2}\s*$/i.test(s)) return isoOrNull(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())
    return isoOrNull(d.getFullYear(), d.getMonth() + 1, d.getDate())
  }
  return null
}
function isoOrNull(y, mo, da) {
  if (!(y >= 1000 && y <= 9999 && mo >= 1 && mo <= 12 && da >= 1)) return null
  // The real length of that month: "day <= 31" let 02/30 and 04/31 through, into a DATE column
  // that then sorts between real dates and never equals today.
  if (da > new Date(Date.UTC(y, mo, 0)).getUTCDate()) return null
  return `${y}-${String(mo).padStart(2, '0')}-${String(da).padStart(2, '0')}`
}

/**
 * Whole-number quantity. Must parse as a NUMBER first and then round: stripping the punctuation
 * turned "24.00" — the way QuickBooks, Printavo and Excel all export a quantity — into 2400, so a
 * 24-piece order imported as a 2,400-piece order.
 */
const coerceInt = (v) => {
  const cleaned = String(v ?? '').replace(/[^0-9.\-]/g, '')
  // An absent/blank cell must stay null, NOT 0 — callers use null to mean "not supplied" and fall
  // back to the size grid. Number('') is 0, which silently defeated that.
  if (cleaned === '' || cleaned === '-' || cleaned === '.') return null
  const n = Number(cleaned)
  return Number.isFinite(n) ? Math.round(n) : null
}

// Build a lookup from a header list → resolved field, honoring caller-supplied aliases first.
function resolveOrderHeaders(headers, headerAliases) {
  const norm = (x) => String(x ?? '').trim().toLowerCase()
  const overrides = {}
  for (const [header, field] of Object.entries(headerAliases || {})) overrides[norm(header)] = field
  const fieldOf = {}, sizeOf = {}
  for (const raw of headers) {
    const h = norm(raw)
    if (!h) continue
    // rank -1: a caller-supplied alias is an explicit instruction and outranks every synonym.
    if (overrides[h]) { fieldOf[h] = { field: overrides[h], rank: -1 }; continue }
    if (SIZE_ALIASES[h]) { sizeOf[h] = SIZE_ALIASES[h]; continue }
    let found = false
    for (const [field, syns] of Object.entries(ORDER_COLS)) {
      const rank = syns.indexOf(h)
      if (rank >= 0) { fieldOf[h] = { field, rank }; found = true; break }
    }
    if (found) continue
    // `norm` only trimmed and lowercased, while the customer importer folded separators. So a
    // snake_case order export (order_number, customer_name, grand_total — YoPrint's shape) mapped
    // one column out of twelve and still answered ok:true: two "Imported customer" contacts, two
    // $0 paid invoices and two finished jobs for orders that were neither.
    const folded = normHeader(raw)
    if (!folded) continue
    const size = SIZE_ALIASES[folded] || SIZE_ALIASES[folded.replace(/^(size|qty|quantity) /, '')]
    if (size) { sizeOf[h] = size; continue }
    for (const [field, syns] of Object.entries(ORDER_COLS_NORM)) {
      const rank = syns.indexOf(folded)
      if (rank >= 0) { fieldOf[h] = { field, rank }; break }
    }
  }
  return { fieldOf, sizeOf }
}

/**
 * Map parsed rows (from parseCsv) onto normalized order objects. Tolerant of column-name variants
 * and messy cells — NEVER throws; malformed rows are skipped and described in `warnings`.
 *
 * @param {Array<Object>} rows - row objects keyed by lowercased header (parseCsv output).
 * @param {{ headerAliases?: Object }} [opts] - map of exact header → field name to force a mapping.
 * @returns {{ orders: Array, warnings: Array<{row:number, message:string}> }}
 */
export function mapOrderRows(rows, opts = {}) {
  const list = Array.isArray(rows) ? rows : []
  const warnings = []
  const orders = []
  if (!list.length) return { orders, warnings }
  const headers = Object.keys(list[0] || {})
  const { fieldOf, sizeOf } = resolveOrderHeaders(headers, opts.headerAliases)
  const hasSizeCols = Object.keys(sizeOf).length > 0

  list.forEach((row, i) => {
    try {
      // Skip fully-empty rows.
      if (!row || !Object.values(row).some((v) => String(v ?? '').trim() !== '')) return
      const vals = {}       // field → the value from its best-ranked header
      const ranks = {}      // field → the synonym rank that value came from
      const sizes = {}
      let sizeQty = 0
      for (const [h, cell] of Object.entries(row)) {
        const val = clean(cell)
        if (sizeOf[h]) {
          const n = coerceInt(cell)
          if (n && n > 0) { sizes[sizeOf[h]] = (sizes[sizeOf[h]] || 0) + n; sizeQty += n }
          continue
        }
        // Best synonym wins, not leftmost column. `Total` (rank 0) beats `Subtotal` (rank 6)
        // wherever both appear, whichever way round the file lists them.
        const f = fieldOf[h]
        if (f && val !== '' && (ranks[f.field] === undefined || f.rank < ranks[f.field])) {
          vals[f.field] = val
          ranks[f.field] = f.rank
        }
      }

      const nonNeg = (v) => { const n = coerceMoney(v); return n != null && n >= 0 ? n : null }
      const subtotalIn = nonNeg(vals.subtotal), taxIn = nonNeg(vals.tax)
      // No Total column: subtotal + tax is the best figure the file has (a bare Subtotal as before).
      const total = coerceMoney(vals.total) ?? (subtotalIn != null ? Math.round((subtotalIn + (taxIn || 0)) * 100) / 100 : null)
      const unit_price = coerceMoney(vals.unit_price)
      let quantity = coerceInt(vals.quantity)
      if (quantity == null && hasSizeCols && sizeQty > 0) quantity = sizeQty // derive qty from sizes

      const order = {
        customer_name: (vals.customer_name || '').slice(0, 160) || null,
        customer_email: (vals.customer_email || '').toLowerCase().slice(0, 200) || null,
        order_number: (vals.order_number || '').slice(0, 80) || null,
        date: coerceDate(vals.date),
        status: (vals.status || '').slice(0, 60) || null,
        garment: (vals.garment || '').slice(0, 200) || null,
        sizes,
        quantity,
        unit_price,
        total,
        decoration: (vals.decoration || '').slice(0, 120) || null,
        due_date: coerceDate(vals.due_date),
        notes: (vals.notes || '').slice(0, 1000) || null,
        subtotal: subtotalIn,
        tax: taxIn,
        amount_paid: nonNeg(vals.amount_paid),
        balance: nonNeg(vals.balance),
        payment_due_date: coerceDate(vals.payment_due_date),
        po_number: (vals.po_number || '').slice(0, 80) || null,
        title: (vals.title || '').slice(0, 200) || null,
      }

      // A usable order needs SOMETHING identifying — a customer, an order number, or money/qty.
      if (!order.customer_name && !order.customer_email && !order.order_number && order.total == null && order.subtotal == null && order.quantity == null && !order.garment) {
        warnings.push({ row: i + 1, message: 'no recognizable order fields; skipped' })
        return
      }
      if (vals.total != null && total == null) warnings.push({ row: i + 1, message: `unparseable total "${vals.total}"` })
      if (vals.date != null && order.date == null) warnings.push({ row: i + 1, message: `unparseable date "${vals.date}"` })
      orders.push(order)
    } catch (err) {
      warnings.push({ row: i + 1, message: `row failed: ${err && err.message ? err.message : String(err)}` })
    }
  })

  return { orders, warnings }
}

/**
 * Pre-import preview stats over the output of mapOrderRows (accepts the {orders,warnings} result or
 * a bare orders array). Pure — no side effects.
 * @returns {{ orders:number, customers:number, totalValue:number, skipped:number, warnings:Array }}
 */
export function summarizeImport(mapped) {
  const orders = Array.isArray(mapped) ? mapped : (mapped && mapped.orders) || []
  const warnings = (mapped && !Array.isArray(mapped) && mapped.warnings) || []
  const customers = new Set()
  let totalValue = 0
  for (const o of orders) {
    const key = (o.customer_email && o.customer_email.trim()) || (o.customer_name && o.customer_name.trim().toLowerCase())
    if (key) customers.add(key)
    if (typeof o.total === 'number' && Number.isFinite(o.total)) totalValue += o.total
  }
  return {
    orders: orders.length,
    customers: customers.size,
    totalValue: Math.round(totalValue * 100) / 100,
    skipped: warnings.filter((w) => /skipped/.test(w.message)).length,
    warnings,
  }
}

/**
 * What to tell a shop whose import stopped part-way through.
 *
 * Both CSV importers commit in batches on purpose — 200 orders and 500 contacts at a time, with a
 * yield between them so /health answers and other shops keep loading while a big file lands.
 * server.mjs says so in as many words: "Whole-file atomicity is what we give up." Neither loop
 * caught a failing batch, so a write failure walked up to the terminal error handler, which is
 * written for single-statement routes and answers with a fixed sentence: "…so nothing was saved."
 *
 * Measured on a volume filled mid-run: the shop is told nothing was saved while 11,609 orders and
 * $2,927,727.03 of payment history sit committed and durable on its books.
 *
 * The damage is what the shop does next. They are migrating off their old system, they believe the
 * sentence, and they re-export "to be safe". The orders importer dedupes on
 * `csv:<sha1 of the whole file>:<row>` — so a fresh export one byte different is a different file,
 * every order imports again, and DELETE /api/contacts/:id then refuses every one of those
 * customers with has_financials. There is no way back out.
 *
 * The importer knows what it wrote; the generic handler cannot. So the count is reported from
 * here, with the cause, and with the caller's own resume instruction — which differs by route and
 * must not be guessed at: an orders file is recognised on re-upload, a customer list is recognised
 * only for rows that carry an email address.
 */
export function interruptedImportReport({ written = 0, total = 0, noun = 'row', resume = '', err } = {}) {
  const msg = String(err?.message || '')
  const full = err?.errcode === 13 || err?.code === 'ENOSPC' || /disk is full|database or disk is full|no space/i.test(msg)
  const readOnly = err?.errcode === 8 || err?.code === 'EROFS' || err?.code === 'EACCES'
    || /readonly database|read-only file system/i.test(msg)
  const checkpointBacklog = err?.code === 'import_checkpoint_backlog'
  const checkpointRestore = err?.code === 'import_checkpoint_restore_failed'
  const cause = full
    ? ' because the disk holding this shop’s data filled up — old files under data/backups are the usual cause'
    : readOnly
      ? ' because this shop’s data directory became read-only — check that it still belongs to the account the service runs as'
      : checkpointBacklog
        ? ' because an active database reader is keeping too much import history pending. Let any running export or backup finish, then retry'
        : checkpointRestore
          ? ' because database maintenance could not restore its normal settings. Ask the server operator to check the database and restart the service before retrying'
          : ` — ${msg.slice(0, 160)}`
  const n = (c) => `${shopFormat().number(c)} ${noun}${c === 1 ? '' : 's'}`
  const landed = written > 0
    ? `The ${n(written)} already written ${written === 1 ? 'is' : 'are'} on the books — nothing has been lost.`
    : 'Nothing was written.'
  return {
    code: full ? 'import_stopped_disk_full' : readOnly ? 'import_stopped_readonly' : checkpointBacklog ? 'import_checkpoint_backlog' : checkpointRestore ? 'import_checkpoint_restore_failed' : 'import_interrupted',
    imported: written,
    of: total,
    error: `The import stopped after ${n(written)} of ${shopFormat().number(total)}${cause}. ${landed}${resume ? ` ${resume}` : ''}`,
  }
}

const CANCELLED = /cancel|void|refund|charge ?back|declined|rejected/

/**
 * What an order's status in the export means for the money, in the default (lenient) import.
 *
 * Returns 'paid' | 'unpaid' | 'quote' | 'cancelled', or null when the status says nothing the
 * importer can act on safely. It used to be a two-way test: anything that did not look unpaid or
 * like a quote was PAID — so Cancelled, Refunded, Open, Not Paid and Payment Due all landed as
 * paid invoices with payment rows, counted as revenue and lifetime value for money that never
 * arrived (or was handed back). Now:
 *   · cancelled / voided / refunded orders are skipped — neither received nor owed;
 *   · open, due, pending, not paid and the old unpaid words are unpaid;
 *   · only an explicit settled word (paid, complete, delivered, shipped, closed…) is paid — and a
 *     BLANK status, which is the documented lenient behaviour for exports with no status column;
 *   · anything else needs a human (null), and the import names it instead of guessing.
 */
export function importOrderStatus(value, { statusColumn = false } = {}) {
  const s = String(value || '').trim().toLowerCase()
  // Blank means "history" only for a file that has no status column at all — the documented
  // lenient shape (customer, date, product, qty, price). In a file that HAS one, a blank cell is
  // an order nobody stated the payment of, and calling it paid in full invented revenue.
  if (!s) return statusColumn ? null : 'paid'
  if (/partial(ly)? refund/.test(s)) return null // part of the money stayed; the balance needs a human
  if (CANCELLED.test(s)) return 'cancelled'
  // Before `quote`: "Quote Approved" (Printavo's own wording) is an accepted ORDER. Read as an open
  // quote it lost its deposit and its invoice. An accepted order with nothing said about money is owed.
  if (/approved|accepted|\bwon\b|confirmed/.test(s) && !/pending approval|awaiting approval|not approved|unapproved/.test(s)) return 'unpaid'
  if (/quote|estimate|draft|pending approval|awaiting approval/.test(s)) return 'quote'
  // "Partial" says some money arrived and not how much. It used to land unpaid with $0 received.
  // With an amount-paid or balance column the amounts decide (importPaymentState); without one
  // the import names it rather than guess in either direction.
  if (/partial|deposit/.test(s)) return null
  if (/unpaid|not paid|non-?payment|invoiced|awaiting|balance|overdue|\bopen\b|\bdue\b|pending|outstanding/.test(s)) return 'unpaid'
  if (/paid|settled|payment received/.test(s)) return 'paid'
  // Completed, delivered, shipped, closed, picked up: the JOB is finished. That is production, not
  // payment — plenty of finished orders are still owed — so these no longer read as paid in full.
  return null
}

/**
 * How an imported order stands, from its status AND the money columns beside it.
 *
 * The amounts are the better evidence: a file that says $1,000 of $2,165 was paid has answered the
 * question a status word can only hint at. So when an order carries an amount paid (or a balance,
 * from which paid = total − balance) that decides between paid / partial / unpaid, in both modes.
 * A cancelled order stays skipped and an open quote stays a quote whatever the columns say.
 *
 * @returns {{ kind: 'paid'|'partial'|'unpaid'|'quote'|'cancelled'|null, paid: number|null }}
 */
export function importPaymentState(order, { strict = false, statusColumn = false } = {}) {
  const base = strict ? strictImportStatus(order?.status) : importOrderStatus(order?.status, { statusColumn })
  if (base === 'cancelled' || base === 'quote') return { kind: base, paid: null }
  const total = Number(order?.total)
  const has = (v) => v != null && Number.isFinite(Number(v))
  if (total > 0 && (has(order?.amount_paid) || has(order?.balance))) {
    const raw = has(order.amount_paid) ? Number(order.amount_paid) : total - Number(order.balance)
    const paid = Math.round(Math.min(total, Math.max(0, raw)) * 100) / 100
    if (paid >= total - 0.005) return { kind: 'paid', paid: Math.round(total * 100) / 100 }
    if (paid <= 0.005) return { kind: 'unpaid', paid: 0 }
    return { kind: 'partial', paid }
  }
  return { kind: base, paid: null }
}

/** Strict migration mode never treats production completion or a blank status as payment. */
export function strictImportStatus(value) {
  const s=String(value || '').trim().toLowerCase()
  if (/partial(ly)? refund/.test(s)) return null
  if (CANCELLED.test(s)) return 'cancelled' // skipped: neither received nor owed
  if (/partial|deposit/.test(s)) return null // without an amount-paid or balance column the allocation is unknown
  if (/approved|accepted|\bwon\b|confirmed/.test(s) && !/pending approval|awaiting approval|not approved|unapproved/.test(s)) return null // an accepted order, payment not stated
  if (/unpaid|invoiced|awaiting payment|balance|overdue/.test(s)) return 'unpaid'
  if (/quote|estimate|draft|pending approval/.test(s)) return 'quote'
  if (/^(paid|fully paid|settled|payment received)$/.test(s)) return 'paid'
  return null
}


/** Describe editable field → source-column mappings without writing any records. */
/** Number columns that versions before 2.0 could not read, so those files were recorded row by row. */
export const LATE_NUMBER_HEADERS = new Set(['num', 'txn number', 'txn #'].map(normHeader))
export const isLateNumberHeader = (h) => LATE_NUMBER_HEADERS.has(normHeader(h))

export function importMapping(rows, kind, supplied) {
  const synonyms = kind === 'contacts' ? COLS : ORDER_COLS
  const headers = Object.keys(rows[0] || {})
  let mapping = supplied
  if (typeof mapping === 'string') {
    try { mapping = JSON.parse(mapping) } catch { throw new Error('Column mapping must be valid JSON.') }
  }
  if (mapping != null && (typeof mapping !== 'object' || Array.isArray(mapping))) throw new Error('Column mapping must be an object.')
  for (const [field, header] of Object.entries(mapping || {})) {
    if (!Object.hasOwn(synonyms, field)) throw new Error('Unknown import field: ' + field)
    if (header !== null && (typeof header !== 'string' || !headers.includes(header))) throw new Error('Mapped column is missing: ' + field)
  }
  // Customer exports from Printavo / YoPrint are recognised from the header row and pre-select
  // that preset's columns. Order history keeps the generic synonyms (no preset yet).
  const detected = kind === 'contacts' ? detectImportPreset(headers) : detectImportPreset([])
  const presets = kind === 'contacts'
    ? IMPORT_PRESETS.map(p => ({ id: p.id, label: p.label, mapping: presetMapping(p.id, headers, synonyms) }))
    : [{ id: 'generic', label: 'Generic', mapping: presetMapping('generic', headers, synonyms) }]
  const suggested = presets.find(p => p.id === detected.id).mapping
  const resolved = Object.fromEntries(Object.keys(synonyms).map(field => [field,
    mapping && Object.hasOwn(mapping, field) ? mapping[field] : suggested[field]
  ]))
  return { headers, fields: Object.keys(synonyms), mapping: resolved, preset: detected.id, detected, presets,
    examples: Object.fromEntries(headers.map(h => [h, String(rows[0]?.[h] || '').slice(0, 100)])) }
}

/** Explicit selections suppress synonyms, including a deliberate “Do not import”. */
export function applyImportMapping(rows, kind, supplied) {
  if (supplied == null) return rows // Preserve established automatic fallback behavior for API callers.
  const { mapping } = importMapping(rows, kind, supplied)
  const synonyms = kind === 'contacts' ? COLS : ORDER_COLS
  return rows.map(row => {
    const out = Object.create(null)
    // Keep recognized apparel-size columns when mapping order fields.
    if (kind === 'orders') for (const h of Object.keys(row)) if (Object.hasOwn(SIZE_ALIASES, h)) out[h] = row[h]
    for (const [field, header] of Object.entries(mapping)) if (header !== null) out[synonyms[field][0]] = row[header]
    return out
  })
}
