/**
 * Per-job ROI — "clear profit on every job."
 *
 * The research finding this whole product is built around: shops discover they underpriced
 * months later, never from a report, because no tool shows per-job margin. This is that
 * report. For every job it lays revenue against real cost — blank cost from the garment
 * catalog (live once S&S/SanMar is connected), labor at the shop's true press time and
 * utilization, screens and spoilage — and flags the money-losers.
 */
import { all, get, round2, getSettings } from './db.mjs'
import { sizeTotal, lineQty, lineAmount, pressMinutes, margin, marginVerdict } from '../public/js/shared/pricing.js'
import { costFor } from './suppliers.mjs'
import { colorsFromItems } from './capacity.mjs'
// The shop's real cost model for the five decorations that are not screen print — vendor cost
// matrices, service margins and the patch price breaks. It was written for the browser price
// calculator and, until this round, `grep -rn servicecost` over the whole repo returned exactly
// one importer: public/js/views/quote.js. Nothing server-side had ever read it. It is pure
// arithmetic with no DOM and no dependencies, so this is not a new runtime dependency.
import { servicePerPiece, SERVICE_METHODS } from '../public/js/shared/servicecost.js'

const parse = (s, f) => { try { return JSON.parse(s) } catch { return f } }

// Timestamps are stored UTC as "YYYY-MM-DD HH:MM:SS" — parse with an explicit Z or ages go negative.
const utcMs = (s) => new Date(`${String(s).replace(' ', 'T')}Z`).getTime()

// A single interval longer than one shift is not a press run — it's a job someone forgot to scan
// out on Friday. DISCARD it rather than clamping: a clamp still injects 10 invented hours of cost,
// and clamping per-interval means the invented total is unbounded.
const SHIFT_CAP_MIN = 600

/**
 * Measured production time from shop-floor SCANS: the summed wall-clock minutes the job spent in
 * the 'production' stage (scan in → scan out). This is what turns ROI from a formula into a
 * measurement — press operators never type anything; they scan a ticket.
 *
 * Only `source = 'scan'` rows count. Board drags write job_scans rows too (so the timeline is
 * complete), but a card dragged across a kanban column is not evidence a press ran: counting it
 * would silently turn "someone tidied the board on Monday" into hours of labor cost on the job.
 *
 * Returns { minutes, open, suspect } — `open` is time in an unclosed production interval (the job
 * is on the press right now), `suspect` counts discarded over-long intervals so the UI can say so.
 */
export function laborActualMinutes(jobId, { now = Date.now(), scans: prefetched = null } = {}) {
  // `scans` lets the shop-wide sweep pass this job's rows in from one query instead of running
  // one per job — see shopRoi(). Same rows, same order.
  const scans = prefetched || all("SELECT from_stage, to_stage, created_at FROM job_scans WHERE job_id = ? AND source = 'scan' ORDER BY created_at, id", jobId)
  let enteredAt = null
  let minutes = 0
  let suspect = 0
  for (const s of scans) {
    if (s.to_stage === 'production') enteredAt = s.created_at
    else if (enteredAt && s.from_stage === 'production') {
      const mins = (utcMs(s.created_at) - utcMs(enteredAt)) / 60000
      if (mins > 0 && mins <= SHIFT_CAP_MIN) minutes += mins
      else if (mins > SHIFT_CAP_MIN) suspect += 1
      enteredAt = null
    }
  }
  // Still on the press: report it separately so a live job shows progress without booking cost.
  let open = 0
  if (enteredAt) {
    const mins = (now - utcMs(enteredAt)) / 60000
    if (mins > 0 && mins <= SHIFT_CAP_MIN) open = mins
    else if (mins > SHIFT_CAP_MIN) suspect += 1
  }
  return { minutes: Math.round(minutes), open: Math.round(open), suspect }
}

/** Cost + revenue for one job. Uses its estimate's line items when present for accuracy. */
/**
 * `pre` is the shop-wide sweep's prefetch — the estimates, invoices, sibling runs and press scans
 * for EVERY job, in four queries instead of four per job. shopRoi() runs over every job a shop has
 * ever had, so per-job lookups were 60,003 statements and 18.7 seconds of a blocked event loop on
 * a five-year shop, with /health failing while it ran. Omitted (the single-job /api/roi/:id route)
 * everything falls back to its own query, unchanged.
 */
export function jobRoi(job, settings = getSettings(), garmentRows = null, pre = null, { gross = false } = {}) {
  const shopRate = Number(settings.shop_hourly_rate) || 75
  const util = Math.max(0.05, (Number(settings.utilization_pct) || 30) / 100)
  const spoil = 1 + (Number(settings.spoilage_pct) || 2) / 100
  const screenCost = 8 // our cost to burn/reclaim a screen
  const press = settings.press_type === 'manual' ? 'manual' : 'auto'

  // When `pre` is present its maps are loaded from the whole table, so a miss means the row really
  // does not exist — falling back to a query there would put the per-job cost straight back for
  // every job that has no invoice yet, which is most of an active shop's board.
  const est = !job.estimate_id ? null
    : pre ? (pre.estimates.get(job.estimate_id) || null) : get('SELECT * FROM estimates WHERE id = ?', job.estimate_id)
  const inv = job.invoice_id
    ? (pre ? (pre.invoicesById.get(job.invoice_id) || null) : get('SELECT * FROM invoices WHERE id = ?', job.invoice_id))
    : job.estimate_id
      ? (pre ? (pre.invoicesByEstimate.get(job.estimate_id) || null) : get('SELECT * FROM invoices WHERE estimate_id = ?', job.estimate_id))
      : null
  const items = est ? parse(est.items, []) : []

  // Revenue is what the customer agreed to, BEFORE sales tax.
  //
  // This used to read invoices.amount_due (or estimates.total), both of which are tax-inclusive —
  // amount_due is copied straight off estimates.total at conversion. Sales tax is money the shop
  // collects and remits; counting it as revenue inflated every margin on the screen by roughly the
  // tax rate. At 7.75% a job with $1,000 of work and $600 of cost reported 44.3% margin when it
  // actually made 40.0%, and the target-margin flag called it healthy against a 45% floor it was
  // five points under. The estimate editor's own margin guard already uses the pre-tax subtotal,
  // so the quote screen and the ROI report were disagreeing about the same job.
  //
  // The estimate is authoritative when there is one: the invoice is locked to it, and an estimate
  // cannot be edited once converted. Fall back to amount_due only for an invoice with no estimate
  // behind it, where no tax split was ever recorded.
  const grossValue = round2(
    est ? (Number(est.subtotal) || Number(est.total) || 0) : inv ? Number(inv.amount_due) || 0 : 0,
  )
  // A credit issued against the invoice is revenue the shop gave back. Half a run misprinted and
  // credited still showed the full sale here — a $4,000 job with a $2,000 credit read 50% margin
  // on work that barely broke even.
  let credited = 0
  // `gross` is for lib/costing.mjs, which allocates credits across runs itself.
  if (inv && !gross) {
    if (pre?.credits) credited = pre.credits.get(inv.id) || 0
    else { try { credited = (get('SELECT COALESCE(SUM(subtotal_cents),0) AS c FROM invoice_credits WHERE invoice_id=? AND cancelled_at IS NULL', inv.id)?.c || 0) / 100 } catch { credited = 0 } }
  }
  const orderValue = round2(Math.max(0, grossValue - credited))

  // An order is worth what it is worth, ONCE.
  //
  // Revenue and cost both come off the ESTIMATE, and shopRoi() sums per JOB — so an order split
  // into two production runs was sold twice. That is not an edge case: the shipped seed does it
  // (JOB-1001, 300 spirit tees, and JOB-1008, the coach polos add-on, both claim EST-1001's
  // $2,726), so a brand-new shop's Profitability page opened on $17,823.50 of revenue against
  // $15,097.50 of real work — and the documented void → re-issue recovery adds another run to the
  // same estimate every time it is used, inflating it further each round.
  //
  // Each run carries its share of the order, by the pieces it actually makes. The highest-numbered
  // run absorbs the rounding remainder, so the split sums to the order to the cent rather than
  // leaving stray pennies on the shop's books.
  // One query per job is one full sweep of the jobs table per job when this is not prefetched —
  // shopRoi() hands the whole map down, the same way it already hands down the garment catalog.
  const runs = !job.estimate_id ? []
    : pre ? (pre.runs.get(job.estimate_id) || [])
      : all('SELECT id, sizes FROM jobs WHERE estimate_id = ? ORDER BY id', job.estimate_id)
  const runPieces = (j) => sizeTotal(parse(j.sizes, {}))
  let share = 1, revenue = orderValue
  if (runs.length > 1) {
    const totalPieces = runs.reduce((s, j) => s + runPieces(j), 0)
    // No size grid anywhere (a board-typed job, an old import) — an even split is the only
    // defensible answer, and it is still exactly right in total.
    const shareOf = (j) => (totalPieces > 0 ? runPieces(j) / totalPieces : 1 / runs.length)
    share = shareOf(job)
    const parts = runs.map((j) => round2(orderValue * shareOf(j)))
    revenue = runs[runs.length - 1].id === job.id
      ? round2(orderValue - parts.slice(0, -1).reduce((s, n) => s + n, 0))
      : parts[runs.findIndex((j) => j.id === job.id)]
  }

  let garment = 0, labor = 0, screensCost = 0, decoCost = 0, pieces = 0, colors = 0, matched = true
  // Where the blank cost came from, worst case across the job's lines. `blank_matched` alone could
  // not tell a real catalog hit from a brand-and-type guess: costFor() answers both with a number,
  // and a "Nike Dri-FIT polo" costed as a Port Authority K500 read "catalog cost" on the job.
  const BASIS_RANK = { live: 0, quoted: 1, yours: 2, catalog: 3, approximate: 4, default: 5 }
  let basis = null
  const seen = (b) => { if (basis == null || BASIS_RANK[b] > BASIS_RANK[basis]) basis = b }
  const up = (() => { try { return JSON.parse(settings.size_upcharges) } catch { return {} } })()

  /**
   * What this line's decoration actually costs the shop.
   *
   * Profitability booked press-time labour for EVERY job and no consumable cost at all, because
   * this file never contained the word "decoration". Five of the seven methods in the shipped
   * price book — DTF, UV DTF, embroidery, patch and laser — have no press, no screens and a real
   * per-piece material cost, and all of it was invisible. Measured on a 500-piece DTF order at
   * $8.00/pc: the shop spends $4,182.00 and LOSES $182.00, and the screen reported $2,005.50
   * profit at 50.1% margin, "Healthy", with `losers: 0` and the page headline reading
   * "Every job is profitable."
   *
   * Returns null for screen print, whose press-time model below is correct and unchanged.
   * The print-size defaults must match quote.js's, or the calculator and this screen disagree
   * about the same order.
   */
  const decorationCostFor = (it, qty) => {
    const method = it?.decoration || job.decoration || 'Screen Print'
    if (!SERVICE_METHODS.includes(method)) return null
    const svc = servicePerPiece(method, qty, {
      widthIn: it?.print_w, heightIn: it?.print_h,
      patchSizeIn: it?.patch_size, liveEmbroidery: !!it?.live_embroidery,
    })
    if (!svc) return null
    // Laser has no material cost line, only a sell tier. quote.js:130 halves the sell price for
    // exactly this case; use the same fallback so the two screens agree.
    const per = svc.cost != null ? svc.cost : round2((svc.sell || 0) * 0.5)
    return { method, cost: round2(qty * per), fee: svc.fee || 0 }
  }

  if (items.length) {
    // The screen-setup line states the job's worst-case colour count, so resolve it once up front
    // and let it stand in for any garment line whose own description is silent about colours.
    const jobColors = colorsFromItems(items)
    for (const it of items) {
      const qty = lineQty(it)
      // A decorated line with a plain piece count ("500 pcs, sizes to come", or an API order that
      // sent qty with no grid) is production all the same. Gating on the size grid alone costed it
      // at $0 — a 500-piece run reported a 100% margin. A gang-sheet line is one priced sheet, not
      // a garment, and a setup line is handled below.
      const flatProduction = !it.sizes && qty > 0 && !!(it.decoration || it.matrix?.name)
        && !/screen|setup|gang sheet/i.test(it.description || '')
      if (it.sizes || flatProduction) {
        // A garment line: blank cost × qty (+ spoilage), plus press labor for its colors.
        // garment_cost -> blank_cost -> read the text, which is the precedence lineBlankCost()
        // defines in public/js/shared/pricing.js. This read `it.garment_cost` alone, so it honoured
        // only the Price Calculator. lib/quickquote.mjs stamps `blank_cost` instead — and that is
        // the LIVE distributor price it just looked up, on every line Autopilot, the Slack
        // quick-quote, the receptionist and the assistant write. Ignoring it sent those jobs to the
        // catalogue for a different, usually cheaper number: a 300-piece run quoted off a live
        // $6.42 blank was costed at the catalogue's $4.10 and reported a 48% "Healthy" margin on a
        // job actually running at 31.9%, under the shop's own 45% floor.
        const stamped = Number(it.garment_cost) > 0 ? Number(it.garment_cost)
          : Number(it.blank_cost) > 0 ? Number(it.blank_cost)
          : 0
        // …and say where it came from. Every stamped cost used to be labelled "live distributor
        // cost", including the catalog guess and the shop default a shop with no supplier gets.
        const src = Number(it.garment_cost) > 0 ? '' : String(it.blank_source || '')
        const from = !src ? 'quoted' : ['catalog', 'default'].includes(src) ? src : 'live'
        const c = stamped > 0 ? { cost: stamped, matched: true, basis: from } : costFor(it.description, garmentRows)
        if (!c) matched = false
        if (!it.matrix?.customerSupplied) seen(c ? (c.basis || 'catalog') : 'default')
        if(!it.matrix?.customerSupplied)garment += round2(qty * (c?.cost || estimateBlank(it)) * spoil)
        const lineColors = colorsOf(it, jobColors)
        colors = Math.max(colors, lineColors)
        pieces += qty
        // A DTF transfer, a patch or a stitched cap does not go on a press, so press minutes are
        // the wrong model for it AND the material it consumes was being costed at zero. Book the
        // decoration; book press labour only for the method the press formula describes.
        const deco = decorationCostFor(it, qty)
        if (deco) decoCost += round2(deco.cost + deco.fee)
        else labor += (pressMinutes(qty, lineColors, press) / 60) * (shopRate / util)
      } else if (/screen|setup/i.test(it.description || '')) {
        // Screen-setup line: our material cost to make those screens.
        screensCost += round2((Number(it.qty) || 0) * screenCost)
      }
      // Fee/labor lines (booth, digitizing) are close to pass-through; leave them out of cost.
    }
  } else {
    // No estimate items — estimate from the job's own size grid.
    pieces = sizeTotal(parse(job.sizes, {}))
    const sep = parse(job.separation, null)
    colors = sep ? Math.max(1, sep.colors || 1) : 1
    const c = costFor(job.garment, garmentRows)
    if (!c) matched = false
    seen(c ? (c.basis || 'catalog') : 'default')
    garment = round2(pieces * (c?.cost || 4) * spoil)
    // Same rule on the no-estimate path, which reads the job's own decoration column directly.
    const deco = decorationCostFor(null, pieces)
    if (deco) {
      decoCost = round2(deco.cost + deco.fee)
      screensCost = 0                    // there are no screens on a DTF or embroidery job
    } else {
      labor = (pressMinutes(pieces, colors, press) / 60) * (shopRate / util)
      screensCost = round2((sep?.screens || colors) * screenCost)
    }
  }

  // The costs above are the whole ORDER's, because they are derived from the estimate's items.
  // Give this run its share of them, the same share its revenue got, so margin is unchanged and
  // the totals stop double-counting. Measured labor below is already per-job and is NOT scaled.
  if (share !== 1) {
    garment = round2(garment * share)
    labor *= share
    screensCost = round2(screensCost * share)
    decoCost = round2(decoCost * share)
    pieces = Math.round(pieces * share)
  }

  // Planned labor comes from the press-time formula. When the floor has actually scanned the job
  // through production, the MEASURED minutes replace it — but only when the measurement is
  // plausible: a scan pair covering under a quarter of the modelled press time is someone testing
  // the scanner, not a run, and substituting it would hand the job a fake 90% margin.
  //
  // The measured hour still carries the shop's overhead loading (shopRate / util), same as the
  // modelled one. Dropping the divisor was mixing two different dollars-per-hour in one total.
  const plannedLabor = labor
  const plannedMinutes = pressMinutes(pieces, colors || 1, press)
  const measured = laborActualMinutes(job.id, pre ? { scans: pre.scans.get(job.id) || [] } : {})
  const credible = measured.minutes > 0 && (plannedMinutes <= 0 || measured.minutes >= plannedMinutes * 0.25)
  if (credible) labor = (measured.minutes / 60) * (shopRate / util)

  const cost = round2(garment + labor + screensCost + decoCost)
  const m = margin(revenue, cost)
  const hours = round2(pressMinutes(pieces, colors || 1, press) / 60)
  return {
    job_id: job.id, job_number: job.job_number, title: job.title, stage: job.stage, status: job.status,
    pieces, colors, revenue, cost,
    breakdown: { garment: round2(garment), labor: round2(labor), screens: screensCost, decoration: round2(decoCost) },
    labor_planned: round2(plannedLabor),
    labor_planned_minutes: Math.round(plannedMinutes),
    labor_actual_minutes: measured.minutes,
    labor_open_minutes: measured.open,
    labor_suspect_intervals: measured.suspect,
    labor_measured: credible,
    profit: m.profit, margin: m.margin, verdict: marginVerdict(m.margin),
    value_per_hour: hours > 0 ? Math.round(revenue / hours) : 0,
    blank_matched: matched,
    blank_basis: basis,
  }
}

/**
 * Ink colours one line runs — read through the SAME definition the scheduler uses.
 *
 * This read `it.locations` and `it.detail`, and no quote this app has ever written carries either
 * field, so every garment line fell through to 1 and every job on the profitability page was
 * costed at a single colour. The capacity engine had exactly this bug and it was fixed there
 * (colorsFromItems, lib/capacity.mjs) — but only there, so the two screens then disagreed about
 * the same job: a 300-piece 4/0-front + 2/0-back run booked 132 press-minutes on the schedule and
 * 57 in its cost, and the margin came out 78.3% on work that was nowhere near it. Cost and hours
 * have to tell one story, so colour now has one definition, the way tax does.
 *
 * Per line first, because a job can run a 6-colour front on tees and a 1-colour left chest on
 * caps and they do not cost the same. When the line's own description states nothing, the job-wide
 * count stands in — that is what the screen-setup line on the estimate was billed for.
 */
const colorsOf = (it, jobWide = 0) => colorsFromItems([it]) || jobWide || 1
// If we can't match a blank, assume our cost is ~40% of the per-piece sell price — conservative.
const estimateBlank = (it) => round2((Number(it.unit_price) || 0) * 0.4)

/** Shop-wide profitability across all jobs (optionally only completed). */
export function shopRoi({ completedOnly = false } = {}) {
  const settings = getSettings()
  const jobs = all(`SELECT * FROM jobs ${completedOnly ? "WHERE stage='complete'" : ''} ORDER BY id DESC`)
  const { garmentRows, pre } = loadRoiContext()
  const rows = jobs.map((j) => jobRoi(j, settings, garmentRows, pre)).filter((r) => r.revenue > 0)
  const revenue = round2(rows.reduce((s, r) => s + r.revenue, 0))
  const cost = round2(rows.reduce((s, r) => s + r.cost, 0))
  const profit = round2(revenue - cost)
  const sorted = [...rows].sort((a, b) => b.margin - a.margin)
  // "Watch" means actual risk — below the shop's own target margin — not merely the lowest-ranked
  // of an otherwise-healthy list. A warning that flags a 49% job trains people to ignore warnings.
  const target = Number(settings.target_margin_pct) || 45
  const belowTarget = sorted.filter((r) => r.margin < target).sort((a, b) => a.margin - b.margin)
  return {
    jobs: rows,
    totals: {
      revenue, cost, profit,
      margin: revenue > 0 ? Math.round((profit / revenue) * 1000) / 10 : 0,
      count: rows.length,
      losers: rows.filter((r) => r.margin < 0).length,
      thin: rows.filter((r) => r.margin >= 0 && r.margin < 25).length,
      below_target: belowTarget.length,
      target,
    },
    best: sorted.slice(0, 3),
    worst: belowTarget.slice(0, 8), // only jobs genuinely under target — empty when everything's healthy
  }
}

/** Shared read snapshot for bulk cost models; no per-job SQL in a shop sweep. */
export function loadRoiContext() {
  const garmentRows = all('SELECT * FROM garments')   // load the catalog ONCE for the whole sweep
  // Which runs share an order, in ONE query rather than one per job. Same reason as the catalog:
  // this sweep runs over every job the shop has ever had.
  const group = (rows, key) => {
    const m = new Map()
    for (const r of rows) { const list = m.get(r[key]); if (list) list.push(r); else m.set(r[key], [r]) }
    return m
  }
  const byId = (rows) => new Map(rows.map((r) => [r.id, r]))
  // Four queries for the whole shop, not four per job. This sweep runs over every job a shop has
  // ever had: per-job lookups cost 60,003 statements and blocked the event loop for 18.7 seconds
  // on a five-year shop, with /health failing while it ran — a page nobody can wait for.
  const invoices = all('SELECT * FROM invoices ORDER BY id')
  const pre = {
    estimates: byId(all('SELECT * FROM estimates')),
    invoicesById: byId(invoices),
    credits: (() => { try { return new Map(all('SELECT invoice_id, COALESCE(SUM(subtotal_cents),0)/100.0 AS amount FROM invoice_credits WHERE cancelled_at IS NULL GROUP BY invoice_id').map((r) => [r.invoice_id, r.amount])) } catch { return new Map() } })(),
    invoicesByEstimate: new Map(invoices.filter((i) => i.estimate_id != null).reverse().map((i) => [i.estimate_id, i])),
    runs: group(all('SELECT id, sizes, estimate_id FROM jobs WHERE estimate_id IS NOT NULL ORDER BY id'), 'estimate_id'),
    scans: group(all("SELECT job_id, from_stage, to_stage, created_at FROM job_scans WHERE source = 'scan' ORDER BY job_id, created_at, id"), 'job_id'),
  }
  return { settings: getSettings(), garmentRows, pre }
}
