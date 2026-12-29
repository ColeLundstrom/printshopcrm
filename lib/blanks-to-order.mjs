import { all, tx } from './db.mjs'
import { purchaseOrderReview, confirmManualPurchaseOrder } from './suppliers.mjs'

/**
 * What still has to be bought, across every job.
 *
 * The purchasing screen lists purchase orders that already exist, so the question a buyer opens it
 * with ("what do I need to order today?") had no answer anywhere: they opened each job, one at a
 * time, and added the sizes up on paper. This reads the same per-job purchase order the job page
 * shows, for every job that has not reached the press and has no order recorded.
 */
export const MAX_BLANK_JOBS = 300

// A PO row that was only ever a draft has bought nothing. Anything further along, or anything a
// manager confirmed with the supplier, counts as ordered, and so does one with an unknown outcome:
// that belongs under "Check with the supplier", never on a list that invites a second order.
const ORDERED = `EXISTS (SELECT 1 FROM purchase_orders p LEFT JOIN po_manual_confirmations m ON m.po_id=p.id
  WHERE p.job_id=j.id AND (m.po_id IS NOT NULL OR COALESCE(p.status,'draft') NOT IN ('draft','manual_required','cancelled')))`

const text = (v) => String(v || '').trim()
/**
 * The shop's own words for a line whose color could not be read. "Athletic gold, 2 color front" is
 * typed in the quote's Detail box, and guessing which of those words is the shirt is how somebody
 * buys 300 of the wrong one. Show the words, and never add two such lines together.
 */
function lineNotes(j, single) {
  let items = []; try { items = JSON.parse(j.est_items || '[]') } catch { /* an unreadable quote has no notes */ }
  const said = new Map((Array.isArray(items) ? items : []).filter((i) => i?.sizes).map((i) => [text(i.description).split('—')[0].trim().toLowerCase(), text(i.detail)]))
  const own = single ? text(j.garment).split('—').slice(1).join('—').trim() : ''
  return (style) => (own || said.get(text(style).toLowerCase()) || '').slice(0, 120)
}

export function blanksToOrder({ jobLines, settings }) {
  const rows = all(`SELECT j.*,c.name AS contact_name,c.company,
      (SELECT status FROM art_versions a WHERE a.job_id=j.id ORDER BY version DESC,id DESC LIMIT 1) AS art_status,
      (SELECT e.items FROM estimates e WHERE e.id=j.estimate_id) AS est_items
    FROM jobs j LEFT JOIN contacts c ON c.id=j.contact_id LEFT JOIN costing_jobs k ON k.job_id=j.id
    WHERE j.status='active' AND j.stage IN ('new','art_approval','prepress') AND COALESCE(k.customer_supplied,0)=0 AND NOT ${ORDERED}
    ORDER BY j.due_date IS NULL OR j.due_date='',j.due_date,j.rush DESC,j.id LIMIT ?`, MAX_BLANK_JOBS + 1)
  const jobs = [], unsized = []
  for (const j of rows.slice(0, MAX_BLANK_JOBS)) {
    const po = purchaseOrderReview(j, jobLines(j), settings)
    const base = { id: j.id, job_number: j.job_number, title: j.title, customer: j.company || j.contact_name || '',
      due_date: j.due_date || null, rush: !!j.rush, stage: j.stage, art_approved: !!j.art_approved_at && (j.art_status || 'approved') === 'approved' }
    if (!po.lines.length) { unsized.push(base); continue }
    const noteOf = lineNotes(j, new Set(po.lines.map((l) => l.style)).size === 1)
    jobs.push({ ...base, review_key: po.review_key, pieces: po.total_units, est_cost: po.est_cost || 0,
      lines: po.lines.map(({ sku, style, color, size, qty, unit_cost }) => ({ sku, style, color, size, qty, unit_cost, ...(color ? {} : { note: noteOf(style) }) })),
      warnings: po.warnings || [] })
  }
  return { jobs, unsized, truncated: rows.length > MAX_BLANK_JOBS }
}

const bad = (message, code, status = 400) => Object.assign(new Error(message), { status, code, expose: true })

/**
 * One supplier order that covers several jobs: record it once and every job gets its own purchase
 * order, ready to receive against. All of them or none. It records what the shop already ordered
 * and never places an order itself.
 */
export function recordOrderForJobs({ body, findJob, jobLines, settings, actor }) {
  const picked = body?.jobs
  if (!Array.isArray(picked) || !picked.length) throw bad('Choose at least one job.', 'no_jobs')
  if (picked.length > MAX_BLANK_JOBS) throw bad(`Record ${MAX_BLANK_JOBS} jobs or fewer at a time.`, 'too_many_jobs')
  const ids = picked.map((p) => Number(p?.id))
  if (ids.some((id) => !Number.isSafeInteger(id) || id < 1) || new Set(ids).size !== ids.length) throw bad('Choose each job once.', 'bad_jobs')
  return tx(() => picked.map((p, i) => {
    const job = findJob(ids[i])
    if (!job) throw bad('One of those jobs no longer exists. Refresh the list.', 'job_not_found', 404)
    const review = purchaseOrderReview(job, jobLines(job), settings)
    try {
      const result = confirmManualPurchaseOrder(job, review, { confirmed: body.confirmed, supplier: body.supplier, reference: body.reference, review_key: p.review_key }, actor)
      return { job, already: result.already, purchase_order: result.purchase_order }
    } catch (e) {
      // Say which job stopped it: with nine ticked, "this purchase order changed" helps nobody.
      if (e.expose && e.status !== 400) e.message = `${job.job_number}: ${e.message}`
      throw e
    }
  }))
}
