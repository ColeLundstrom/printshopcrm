import { api, $, esc, money, fmtDate, setPage, toast, on, modal, closeModal, empty, copyText, routeToken, routeIsCurrent } from '../core.js'
import { sizeKeys } from '../shared/pricing.js'

/**
 * Blanks to order: every job that still needs garments, added up into one list to buy from.
 *
 * Tick the jobs going on this order and the totals follow. When the supplier has confirmed it,
 * record it once and each job gets its own purchase order to receive against. Nothing here places
 * an order: the shop does that with its supplier, and this remembers it.
 */
let data = null, off = new Set(), approvedOnly = false

/** One row per style and color, sizes added up across the jobs that are ticked. */
export function totalUp(jobs) {
  const rows = new Map()
  for (const j of jobs) for (const l of j.lines) {
    // No color on the line: two jobs may well want two different shirts, so they stay two rows.
    const key = `${(l.style || '').trim().toLowerCase()}|${l.color ? l.color.trim().toLowerCase() : `?${(l.note || j.job_number).toLowerCase()}`}`
    if (!rows.has(key)) rows.set(key, { style: l.style || 'Style not set', color: l.color || '', note: l.color ? '' : l.note || '', sizes: {}, qty: 0, cost: 0, priced: true, jobs: new Set() })
    const r = rows.get(key)
    r.sizes[l.size] = (r.sizes[l.size] || 0) + l.qty
    r.qty += l.qty; r.jobs.add(j.job_number)
    if (l.unit_cost == null) r.priced = false; else r.cost += l.qty * l.unit_cost
  }
  return [...rows.values()].sort((a, b) => b.qty - a.qty || a.style.localeCompare(b.style))
}
const visible = () => data.jobs.filter((j) => !approvedOnly || j.art_approved)
const picked = () => visible().filter((j) => !off.has(j.id))
const sizeText = (r) => sizeKeys(r.sizes).map((s) => `${r.sizes[s]} ${s}`).join(' / ')
// A sheet opened in Excel must never run a style name somebody typed.
const cell = (v) => { const s = String(v ?? ''); return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"` }
export const toCsv = (rows) => ['Style,Color,Size,Quantity,Jobs', ...rows.flatMap((r) => sizeKeys(r.sizes).map((s) => [cell(r.style), cell(r.color || r.note), cell(s), r.sizes[s], cell([...r.jobs].join(' '))].join(',')))].join('\r\n') + '\r\n'

export async function toOrderView() {
  setPage('Blanks to order', '<a class="btn ghost" href="#/purchasing">Purchase orders</a>')
  const nav = routeToken()
  const d = await api.get('/api/purchasing/to-order')
  if (!routeIsCurrent(nav)) return
  data = d
  draw()
}

function draw() {
  const list = visible(), hidden = data.jobs.length - list.length
  if (!data.jobs.length && !data.unsized.length) {
    $('#view').innerHTML = empty('cart', 'No blanks to order', 'Every job heading for the press has its garments ordered. New jobs show up here by themselves.', '<a class="btn ghost" href="#/purchasing">See purchase orders</a>')
    return
  }
  $('#view').innerHTML = `<div class="to">
    <div class="to-top"><h1>${data.jobs.length} job${data.jobs.length === 1 ? ' needs' : 's need'} blanks</h1>
      <p>Pick the jobs going on this order. The list to buy adds itself up.</p></div>
    <div class="to-cols">
      <section aria-labelledby="to-jobs"><div class="to-h"><h2 id="to-jobs">Jobs</h2><label class="to-only"><input type="checkbox" id="to-approved" ${approvedOnly ? 'checked' : ''}> Approved art only${hidden ? ` (${hidden} hidden)` : ''}</label></div>
        <ul class="to-list">${list.map((j) => `<li><label><input type="checkbox" data-job="${j.id}" ${off.has(j.id) ? '' : 'checked'} aria-label="Include ${esc(j.job_number)}">
            <span><strong>${esc(j.title || j.job_number)}</strong>${j.rush ? ' <span class="pill red">Rush</span>' : ''}
            <span class="to-m">${esc(j.customer)} · ${j.pieces} pcs${j.due_date ? ` · due ${esc(fmtDate(j.due_date))}` : ''}</span>
            ${j.art_approved ? '' : '<span class="to-warn">Art not approved yet</span>'}</span></label>
            <a href="#/jobs/${j.id}" aria-label="Open ${esc(j.job_number)}">${esc(j.job_number)}</a></li>`).join('') || '<li class="dim">No job here has approved art yet.</li>'}</ul>
        ${data.unsized.length ? `<p class="to-note"><strong>${data.unsized.length} more job${data.unsized.length === 1 ? ' has' : 's have'} no sizes yet:</strong> ${data.unsized.slice(0, 12).map((j) => `<a href="#/jobs/${j.id}">${esc(j.job_number)}</a>`).join(', ')}${data.unsized.length > 12 ? '…' : ''}</p>` : ''}
        ${data.truncated ? '<p class="to-note">Showing the 300 jobs due first.</p>' : ''}
        <p class="to-note">Customer bringing their own garments? Mark it under Job margin on the job and it leaves this list.</p>
      </section>
      <section aria-labelledby="to-buy" id="to-buy-box"></section>
    </div></div>`
  $('#to-approved').onchange = (e) => { approvedOnly = e.target.checked; draw() }
  on($('.to-list'), '[data-job]', (_e, t) => { const id = +t.dataset.job; if (t.checked) off.delete(id); else off.add(id); drawBuy() }, 'change')
  drawBuy()
}

function drawBuy() {
  const jobs = picked(), rows = totalUp(jobs), pieces = rows.reduce((n, r) => n + r.qty, 0)
  const priced = rows.length > 0 && rows.every((r) => r.priced), cost = rows.reduce((n, r) => n + r.cost, 0)
  $('#to-buy-box').innerHTML = `<div class="to-h"><h2 id="to-buy">What to buy</h2><span role="status">${pieces} pieces${priced ? ` · about ${money(cost)}` : ''}</span></div>
    ${rows.length ? `<ul class="to-buy">${rows.map((r) => `<li><div><strong>${esc(r.style)}</strong>${r.color ? ` <span>${esc(r.color)}</span>` : r.note ? ` <span>${esc(r.note)}</span>` : ` <a class="to-warn" href="#/jobs/${jobs.find((j) => r.jobs.has(j.job_number))?.id}">Check the color on ${esc([...r.jobs][0])}</a>`}</div><b>${r.qty}</b>
      <div class="to-sizes">${sizeKeys(r.sizes).map((s) => `<span><i>${esc(s)}</i>${r.sizes[s]}</span>`).join('')}</div></li>`).join('')}</ul>
    <div class="to-act">${data.can_manage ? '<button type="button" class="btn primary" id="to-record">I ordered these</button>' : ''}<button type="button" class="btn ghost" id="to-copy">Copy list</button><button type="button" class="btn ghost" id="to-csv">Download CSV</button></div>
    <p class="to-note">Order them with your supplier, then press “I ordered these” to put the order on ${jobs.length === 1 ? 'the job' : `all ${jobs.length} jobs`} at once. Costs are your saved blank prices, not a supplier quote.</p>`
    : '<p class="dim">Tick a job to see what it needs.</p>'}`
  if (!rows.length) return
  $('#to-copy').onclick = () => copyText(rows.map((r) => `${r.style}${r.color || r.note ? ` ${r.color || r.note}` : ''}: ${sizeText(r)} (${r.qty})`).join('\n'), 'List copied')
  $('#to-csv').onclick = () => {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([toCsv(rows)], { type: 'text/csv' })); a.download = 'blanks-to-order.csv'
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  if ($('#to-record')) $('#to-record').onclick = () => record(jobs, pieces)
}

function record(jobs, pieces) {
  modal({
    title: 'I ordered these',
    body: `<p style="margin-top:0">${pieces} pieces for ${jobs.length} job${jobs.length === 1 ? '' : 's'}: ${esc(jobs.slice(0, 8).map((j) => j.job_number).join(', '))}${jobs.length > 8 ? ` and ${jobs.length - 8} more` : ''}.</p>
      <div class="field"><label for="to-supplier">Supplier</label><input class="input" id="to-supplier" maxlength="100" placeholder="S&amp;S Activewear" autocomplete="off"></div>
      <div class="field"><label for="to-ref">Their order number</label><input class="input" id="to-ref" maxlength="120" placeholder="From the supplier’s confirmation" autocomplete="off"></div>
      <label style="display:flex;gap:8px;align-items:flex-start"><input type="checkbox" id="to-sure" style="width:auto"><span>The supplier confirmed these garments, colors, sizes and quantities.</span></label>
      <p class="dim" style="font-size:12px">This records the order. It does not place one.</p><div id="to-err" role="alert" style="color:var(--red);font-size:13px"></div>`,
    footer: '<button class="btn ghost" data-close>Cancel</button><button class="btn" id="to-save">Record the order</button>',
    onMount: (bg) => {
      const btn = $('#to-save', bg), say = (m) => { $('#to-err', bg).textContent = m }
      btn.onclick = async () => {
        if (!$('#to-supplier', bg).value.trim() || !$('#to-ref', bg).value.trim()) return say('Fill in the supplier and their order number.')
        if (!$('#to-sure', bg).checked) return say('Check the box once the supplier has confirmed it.')
        btn.disabled = true
        try {
          const r = await api.post('/api/purchasing/to-order', { confirmed: true, supplier: $('#to-supplier', bg).value, reference: $('#to-ref', bg).value, jobs: jobs.map((j) => ({ id: j.id, review_key: j.review_key })) })
          closeModal(); approvedOnly = false; toast(`Order recorded on ${r.jobs} job${r.jobs === 1 ? '' : 's'}`); toOrderView()
        } catch (e) { say(e.message); btn.disabled = false }
      }
    },
  })
}
