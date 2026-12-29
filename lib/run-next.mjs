/**
 * Run Next: what can this shop print right now, in what order, and what is each blocked job
 * waiting for?
 *
 * Every shop tool can show jobs by due date. The question on the floor is different: a job due
 * tomorrow with no blanks is not next. This reads what the shop already records (art approval,
 * purchase orders, money, dates) and splits the board into ready, blocked and running, then orders
 * the ready ones so jobs that share a garment and method follow each other when their dates allow.
 *
 * Pure and read-only. It never moves a job.
 */
const DONE = new Set(['complete', 'shipping', 'qc'])
const RUNNING = new Set(['production'])
const day = (s) => (s ? Math.round(Date.parse(`${String(s).slice(0, 10)}T12:00:00Z`) / 864e5) : null)
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

export function gates(j) {
  const list = []
  const add = (key, state, label, fix, href) => list.push({ key, state, label, fix, href })
  const jobHref = `#/jobs/${j.id}`
  const art = j.art_approved_at && j.art_count > 0 && j.art_status === 'approved'
  if (art) add('art', 'ok', 'Art approved')
  else if (!j.art_count) add('art', 'stop', j.art_approved_at ? 'Approved, but no proof is on file' : 'No art yet', 'Add the art', `#/studio?job=${j.id}`)
  else if (j.art_status === 'sent') add('art', 'stop', 'Waiting for the customer to approve', 'Nudge them', jobHref)
  else if (j.art_status === 'rejected') add('art', 'stop', 'Customer asked for changes', 'Fix the art', `#/studio?job=${j.id}`)
  else add('art', 'stop', 'Proof not sent', 'Send the proof', jobHref)

  if (art && j.release_needed) add('release', 'stop', 'Print files not signed off', 'Check and release them', jobHref)

  if (!(j.pieces > 0)) add('count', 'stop', 'No sizes or quantity', 'Add the sizes', jobHref)
  if (j.po_ordered > 0) {
    const short = Math.max(0, j.po_short)
    if (!short && j.po_received < j.pieces) add('blanks', 'ask', `${j.po_received} blanks in for ${j.pieces} pieces`, 'Check the count', jobHref)
    else if (!short) add('blanks', 'ok', 'Blanks are in')
    else add('blanks', 'stop', j.po_received > 0 ? `${short} blank${short === 1 ? '' : 's'} short` : `${short} blanks on order`, 'Check the order', '#/purchasing')
  } else if (j.customer_supplied) add('blanks', 'ask', 'The customer is bringing the garments', 'Check they are in', jobHref)
  else add('blanks', 'ask', 'No blanks order recorded', 'Order or confirm blanks', jobHref)

  if (j.payment_review) add('hold', 'stop', 'On hold for a payment review', 'See the invoice', `#/invoices/${j.invoice_id}`)
  // An unpaid bill never blocks the press here. Whether to print on an unpaid job is the owner's call.
  if (j.invoice_status && j.invoice_status !== 'paid') {
    const paid = Number(j.amount_paid) || 0
    if (!(paid > 0)) add('money', 'ask', 'Nothing paid yet', 'Ask for a deposit', `#/invoices/${j.invoice_id}`)
    else add('money', 'ok', 'Deposit paid')
  } else if (j.invoice_status === 'paid') add('money', 'ok', 'Paid')
  return list
}

export function runNext(jobs, { today, minutesOf = () => 0 }) {
  const now = day(today)
  const ready = [], blocked = [], running = []
  for (const j of jobs) {
    if (DONE.has(j.stage)) continue
    const g = gates(j)
    const due = day(j.due_date)
    const row = {
      id: j.id, job_number: j.job_number, title: j.title, customer: j.company || j.contact_name || '', stage: j.stage,
      due_date: j.due_date || null, days_left: due == null ? null : due - now, rush: !!j.rush, pieces: j.pieces || 0,
      garment: j.garment || '', decoration: j.decoration || '', assigned_to: j.assigned_to || '', minutes: Math.round(minutesOf(j) || 0),
      gates: g, waiting: g.filter((x) => x.state === 'stop'), ask: g.filter((x) => x.state === 'ask'),
    }
    if (RUNNING.has(j.stage)) running.push(row)
    else if (row.waiting.length) blocked.push(row)
    else ready.push(row)
  }
  const urgency = (r) => (r.rush ? -3 : 0) + (r.days_left == null ? 60 : r.days_left)
  const byDate = (a, b) => urgency(a) - urgency(b) || a.id - b.id
  ready.sort(byDate); blocked.sort((a, b) => byDate(a, b) || a.waiting.length - b.waiting.length); running.sort(byDate)

  // Same method and garment back to back saves a changeover. A job may only jump ahead of one that
  // has at least two spare days after today, so grouping can never make an urgent job late.
  const queue = [...ready], order = []
  while (queue.length) {
    const prev = order.at(-1)
    let k = 0
    if (prev && norm(prev.garment) && urgency(queue[0]) > 2) {
      const twin = queue.findIndex((r) => norm(r.garment) === norm(prev.garment) && norm(r.decoration) === norm(prev.decoration))
      if (twin > 0 && queue.slice(0, twin).every((r) => urgency(r) > 2)) k = twin
    }
    const [r] = queue.splice(k, 1)
    const same = prev && norm(prev.garment) && norm(r.garment) === norm(prev.garment) && norm(r.decoration) === norm(prev.decoration)
    order.push({ ...r, same_setup: !!same })
  }
  const waitingOn = {}
  for (const r of blocked) for (const g of r.waiting) (waitingOn[g.key] ||= []).push(r.id)
  return {
    ready: order, blocked, running,
    totals: {
      ready: order.length, confirm_blanks: order.filter((r) => r.ask.some((g) => g.key === 'blanks')).length, blocked: blocked.length, running: running.length,
      ready_pieces: order.reduce((t, r) => t + r.pieces, 0), ready_minutes: order.reduce((t, r) => t + r.minutes, 0),
      saved_changeovers: order.filter((r) => r.same_setup).length,
    },
    waiting_on: Object.fromEntries(Object.entries(waitingOn).map(([k, v]) => [k, v.length])),
  }
}

/**
 * The one thing to do next on a single job, in the same words Run Next uses, for the job page.
 * Read-only advice: it never moves the job, and the shop can ignore it.
 */
export function nextStep(j) {
  if (!j) return null
  const owed = j.invoice_id && !['paid', 'void'].includes(j.invoice_status)
  const say = (label, fix = '', href = '', state = 'go') => ({ state, label, fix, href })
  if (j.stage === 'complete') return owed ? say('Finished, but the invoice is still open', 'Open the invoice', `#/invoices/${j.invoice_id}`, 'ask') : null
  if (j.stage === 'shipping') return say('Ready to go out. Record the shipment or the pickup', 'Record it', `#/production/jobs/${j.id}?shipping=1`)
  if (j.stage === 'qc') return say('Count and check it, then move it to Shipping')
  const g = gates(j), stop = g.find((x) => x.state === 'stop'), blanks = g.find((x) => x.key === 'blanks' && x.state === 'ask')
  if (stop) return { state: 'stop', key: stop.key, label: stop.label, fix: stop.fix, href: stop.href }
  if (RUNNING.has(j.stage)) return say('On the press. Move it to QC when it is printed')
  if (blanks) return { state: 'ask', key: 'blanks', label: blanks.label, fix: blanks.fix, href: blanks.href }
  return say('Cleared to print. Move it to Production when it goes on the press')
}
