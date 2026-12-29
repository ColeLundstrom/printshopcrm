import { api, store, $, $$, el, esc, icon, money, fmtDate, relTime, pill, setPage, empty, toast, undoable, go, on, modal, closeModal, confirmModal, formData, dueClass, dueLabel, daysOut, initials, onceClick, routeToken, routeIsCurrent } from '../core.js'
import { SIZES, sizeSummary, sizeKeys } from '../shared/pricing.js'
import { contactForm } from './contacts.js'
import { mountArtProduction } from '../art-production.js'
import { statusOptions, statusChip, statusValue, stageOfChoice, saveJobStatus } from '../shared/job-status.js'

// Theme tokens, not dark-palette hex: the light theme redefines every one of these.
const STAGE_COLOR = { new: 'var(--txt-3)', art_approval: 'var(--amber)', prepress: 'var(--violet)', production: 'var(--blue)', qc: 'var(--accent)', shipping: 'var(--accent)', complete: 'var(--line-2)' }
const DECORATIONS = ['Screen Print', 'DTF Transfer', 'Embroidery', 'UV DTF', 'Vinyl', 'Patch', 'Laser', 'Promo']

/**
 * The decoration options for a job, INCLUDING whatever this job already says.
 *
 * jobs.decoration is not limited to the eight above. Convert writes the matrix NAME when a line
 * was priced off one of the shop's own sheets — estimates.js deliberately blanks the line's
 * decoration there, because "a line priced off the shop's own sheet says what it is in the matrix
 * headings" — so a mug job carries "Mug Printing". The select listed only the eight, so the
 * browser fell back to the first option and the field silently read "Screen Print"; formData()
 * always sends it, and PUT /api/jobs/:id takes it. Changing only the due date rewrote the
 * decoration, and the work ticket, the pick ticket, the packing slip and Floor Mode then all told
 * the floor to screen print a job that is not screen printed. No warning, no undo, and the true
 * value was left on no screen anywhere.
 *
 * misc.js already ships this shape for a custom AI model: carry the stored value as its own
 * selected option rather than pretending the list is exhaustive.
 */
const decoOptions = (cur) => {
  const list = cur && !DECORATIONS.includes(cur) ? [cur, ...DECORATIONS] : DECORATIONS
  return list.map((d) => `<option ${d === (cur || 'Screen Print') ? 'selected' : ''}>${esc(d)}</option>`).join('')
}

const boardState = { filter: 'all', assignee: 'all', status: '' }

export async function boardView() {
  setPage('Job Board', `<a class="btn ghost" href="#/job-statuses">Statuses</a><a class="btn ghost" href="#/calendar">Calendar</a><button class="btn primary" id="new-job">+ New job</button>`)
  // The Job Board is the shared screen. A realtime 'board' event re-runs this whole function
  // (app.js handleRealtime), and so does every filter chip and the assignee select — and the
  // render below is `#view`.innerHTML, which destroys whatever had focus. A keyboard user tabbing
  // across job cards, or sitting on the assignee select they just used, was thrown back to the top
  // of the document every time anyone anywhere in the shop moved a card.
  // The identifiers to come back to are already in the markup: an id, a job's data-id, or a
  // filter chip's data-f.
  const a = document.activeElement
  const keep = a && $('#view')?.contains(a)
    ? (a.id ? `#${a.id}` : a.dataset?.id ? `.jcard[data-id="${a.dataset.id}"]` : a.dataset?.f ? `[data-f="${a.dataset.f}"]` : null)
    : null
  // runRouter() paints the loading skeleton on entry; a realtime re-run keeps #board on screen.
  const nav = routeToken()
  const d = await api.get(`/api/board?filter=${boardState.filter}&assignee=${encodeURIComponent(boardState.assignee)}&status=${encodeURIComponent(boardState.status)}`)
  // The user left while this was in flight (a realtime repaint, then a sidebar click): painting
  // now would put the board over the screen they went to and throw on #new-job.
  if (!routeIsCurrent(nav)) return
  // Somebody deleted the status this board was filtered on: an empty board with nothing selected
  // reads as "all the jobs are gone". Fall back to everything.
  const statuses = d.statuses || []
  if (boardState.status && !statuses.some((s) => String(s.id) === boardState.status)) { boardState.status = ''; return boardView() }

  const chip = (k, label, n) => `<button type="button" data-f="${k}" class="${boardState.filter === k ? 'on' : ''}" aria-pressed="${boardState.filter === k}">${label}${n != null ? ` <span>${n}</span>` : ''}</button>`

  $('#view').innerHTML = `<div class="boardbar">
      <div class="tabs" id="bfilter" role="group" aria-label="Filter the board">
        ${chip('all', 'All', d.counts.all)}${chip('week', 'This week')}${chip('rush', 'Rush', d.counts.rush)}
        ${chip('late', 'Late', d.counts.late)}${chip('unpaid', 'Unpaid', d.counts.unpaid)}
      </div>
      <select class="input" id="bassign" aria-label="Show jobs assigned to" style="max-width:170px">
        <option value="all">Everyone</option>
        ${d.assignees.map((a) => `<option ${a === boardState.assignee ? 'selected' : ''}>${esc(a)}</option>`).join('')}
      </select>
      ${statuses.length ? `<select class="input" id="bstatus" aria-label="Show jobs with status" style="max-width:190px">
        <option value="">Any status</option>
        ${statuses.map((s) => `<option value="${s.id}" ${String(s.id) === boardState.status ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
      </select>` : ''}
      <div class="sp"></div>
      <span class="dim" style="font-size:12px">${d.columns.reduce((t, c) => t + c.pieces, 0)} pieces on the floor</span>
    </div>
    <nav class="col-jump" id="col-jump" aria-label="Board columns">${d.columns.map((c, i) => `<button type="button" data-jump="${c.key}"${i ? '' : ' aria-current="true"'}>${esc(c.label)}<b>${c.jobs.length}</b></button>`).join('')}</nav>
    <div class="board" id="board">
    ${d.columns.map((c) => `<div class="col" data-stage="${c.key}">
      <div class="col-h"><div class="bar" style="background:${STAGE_COLOR[c.key]}"></div>
        <div class="nm">${esc(c.label)}</div>
        ${c.pieces ? `<span class="pcs" title="${c.pieces} pieces in this stage">${c.pieces >= 1000 ? `${(c.pieces / 1000).toFixed(1)}k` : c.pieces} pc</span>` : ''}
        <div class="ct">${c.jobs.length}</div></div>
      <div class="col-b" data-drop="${c.key}">${c.jobs.map((j) => card(j, d.stages, statuses)).join('') || '<div class="col-empty">Drop a job here</div>'}</div>
    </div>`).join('')}
  </div>`

  on($('#bfilter'), '[data-f]', (_e, t) => { boardState.filter = t.dataset.f; boardView() })
  $('#bassign').onchange = (e) => { boardState.assignee = e.target.value; boardView() }
  if ($('#bstatus')) $('#bstatus').onchange = (e) => { boardState.status = e.target.value; boardView() }
  wireColumnJump()
  if (keep) { const back = $(keep); if (back) { back.focus?.(); back.scrollIntoView?.({ block: 'nearest' }) } }

  wireDnd()
  on($('#board'), '.jcard', (e, t) => {
    if (dragEndedAt && Date.now() - dragEndedAt < 250) return // a drag, not a click
    if (!e.target.closest('[data-nodrag]')) go(`/jobs/${t.dataset.id}`)
  })
  on($('#board'), '[data-move]', async (_e, t) => {
    try { await saveJobStatus({ id: t.dataset.move, stage: t.dataset.stage }, t.value); toast('Status updated') }
    catch (err) { toast(err.message, true) }
    boardView()
  }, 'change')
  $('#new-job').onclick = () => jobForm(null, boardView)
  if (new URLSearchParams(location.hash.split('?')[1] || '').get('new')) { history.replaceState(null, '', location.hash.split('?')[0]); jobForm(null, boardView) }
}

/** Phone: name the columns across the top, and keep the lit one in step with the one on screen. */
let jumpTo = null
function wireColumnJump() {
  const nav = $('#col-jump'), board = $('#board')
  if (!nav || !board) return
  const cols = [...board.children]
  const light = (key) => { for (const b of nav.children) b.toggleAttribute('aria-current', false); const b = [...nav.children].find((x) => x.dataset.jump === key); if (b) { b.setAttribute('aria-current', 'true'); nav.scrollTo?.({ left: b.offsetLeft - 60 }) } }
  on(nav, '[data-jump]', (_e, t) => { jumpTo = t.dataset.jump; board.scrollTo({ left: cols.find((c) => c.dataset.stage === jumpTo).offsetLeft - board.offsetLeft }); light(jumpTo) })
  board.addEventListener('scroll', () => {
    if (!nav.offsetParent) return
    const x = board.scrollLeft + board.clientWidth / 2
    const at = cols.find((c) => { const l = c.offsetLeft - board.offsetLeft; return x >= l && x < l + c.offsetWidth })
    if (at && at.dataset.stage !== jumpTo) { jumpTo = at.dataset.stage; light(jumpTo) }
  }, { passive: true })
  // A realtime repaint rebuilds the board; put a phone back on the column it was reading.
  if (jumpTo && nav.offsetParent) { const c = cols.find((x) => x.dataset.stage === jumpTo); if (c) { board.scrollLeft = c.offsetLeft - board.offsetLeft; light(jumpTo) } }
}

function card(j, stages = [], statuses = []) {
  const late = daysOut(j.due_date) < 0
  const artPill = j.art_status === 'sent' ? '<span class="pill amber">proof sent</span>'
    : j.art_status === 'approved' ? '<span class="pill green">art ok</span>'
    : j.art_status === 'rejected' ? '<span class="pill red">changes</span>'
    : j.art_count ? '<span class="pill gray">art</span>' : ''
  return `<div class="jcard ${j.rush ? 'rush' : ''}" data-id="${j.id}">
    ${j.rush ? '<div class="rushb">RUSH</div>' : ''}
    <div class="jn">${esc(j.job_number)}</div>
    <div class="ti">${esc(j.title)}</div>
    <div class="cn">${esc(j.contact_name || '—')}</div>
    ${j.pieces ? `<div class="jpc"><strong>${j.pieces}</strong> pc${j.garment ? ` · ${esc(String(j.garment).split('—')[0].trim())}` : ''}</div>` : ''}
    <div class="ft">
      <span class="due ${dueClass(j.due_date)}">${late ? `${icon('alert', 'ico ico-inline')} ` : ''}${esc(dueLabel(j.due_date))}</span>
      <div class="sp"></div>
      ${artPill}
      ${j.invoice_status === 'paid' ? '<span class="pill green">paid</span>' : j.invoice_status === 'partial' ? '<span class="pill blue">deposit paid</span>' : j.invoice_status ? '<span class="pill gray">unpaid</span>' : ''}
      ${j.assigned_to ? `<span class="jassign">${esc(j.assigned_to)}</span>` : ''}
    </div>
    ${stages.length ? `<label class="jmove${statuses.length ? '' : ' touch-only'}" data-nodrag>${j.shop_status ? statusChip(j.shop_status) : `<span class="jmove-none">${statuses.length ? 'Set status' : 'Move'}</span>`}
      <select data-move="${j.id}" data-stage="${esc(j.stage)}" aria-label="Status of ${esc(j.job_number)}">${statusOptions(stages, statuses, j)}</select></label>` : ''}
  </div>`
}

let dragEndedAt = 0

/**
 * Columns tile horizontally, so the drop target is whichever column's x-range holds
 * the pointer — no elementFromPoint (the floating ghost sits under the cursor) and no
 * requirement to be inside the column's height, so a drop below a short column still lands.
 */
function columnAt(x) {
  const cols = $$('.col')
  const hit = cols.find((c) => { const r = c.getBoundingClientRect(); return x >= r.left && x <= r.right })
  if (hit) return hit
  // Past the ends of the board: clamp to the nearest column.
  return cols.reduce((best, c) => {
    const r = c.getBoundingClientRect()
    const d = Math.min(Math.abs(x - r.left), Math.abs(x - r.right))
    return !best || d < best.d ? { c, d } : best
  }, null)?.c
}

/**
 * Pointer-event drag, not HTML5 dragstart/drop: this one also works on touch
 * (the native DnD API does not fire on phones at all) and degrades to a plain
 * click when the pointer barely moves.
 */
let st = null

function wireDnd() {
  $('#board').addEventListener('pointerdown', (e) => {
    const card = e.target.closest('.jcard')
    if (!card || e.button !== 0 || e.target.closest('[data-nodrag]')) return
    // A finger scrolls; it does not drag. columnAt() picks the target column purely from clientX,
    // so a sideways swipe to scroll a 7-column board used to commit a stage change — the job moved
    // because somebody looked at it. Tapping the card opens the job, where the stage select is.
    if (e.pointerType === 'touch') return
    const r = card.getBoundingClientRect()
    st = { card, id: card.dataset.id, from: card.closest('.col'), x0: e.clientX, y0: e.clientY,
      ox: e.clientX - r.left, oy: e.clientY - r.top, w: r.width, moved: false, ghost: null, col: null }
  })

  // #board is replaced on every render, but window is not — bind the move/up pair once
  // or each revisit stacks another copy of these listeners.
  if (wireDnd.bound) return
  wireDnd.bound = true

  window.addEventListener('pointermove', (e) => {
    if (!st) return
    if (!st.moved) {
      if (Math.hypot(e.clientX - st.x0, e.clientY - st.y0) < 5) return // tolerate a shaky click
      st.moved = true
      const g = st.card.cloneNode(true)
      g.className = 'jcard ghost'
      g.style.width = `${st.w}px`
      document.body.appendChild(g)
      st.ghost = g
      st.card.classList.add('drag')
      document.body.classList.add('dragging')
    }
    e.preventDefault()
    st.ghost.style.left = `${e.clientX - st.ox}px`
    st.ghost.style.top = `${e.clientY - st.oy}px`
    const col = columnAt(e.clientX)
    st.col = col
    $$('.col').forEach((c) => c.classList.toggle('over', c === col))
  })

  window.addEventListener('pointerup', async () => {
    if (!st) return
    const s = st
    st = null
    s.ghost?.remove()
    s.card.classList.remove('drag')
    document.body.classList.remove('dragging')
    $$('.col').forEach((c) => c.classList.remove('over'))
    if (!s.moved) return
    dragEndedAt = Date.now()
    const col = s.col
    // A realtime repaint while the card was held replaced every column and card, so the nodes this
    // drag started with are detached. Comparing nodes then called a same-column drop a move (a
    // no-op PATCH) and appended a second copy of the card. The board on screen is already the
    // server's; abandon the drag. And compare stages, not elements.
    if (!s.card.isConnected || !s.from.isConnected) return
    if (!col || col.dataset.stage === s.from.dataset.stage) return
    const stage = col.dataset.stage
    const fromCol = s.from
    const fromStage = fromCol.dataset.stage
    col.querySelector('.col-b').appendChild(s.card)
    recount()
    // Commit the move to the server NOW, not on a 6-second timer. The old code deferred the write
    // behind the undo window, and that write was lost entirely if the tab closed, the laptop shut,
    // or an emailed link was clicked inside those six seconds — the board said "Moved to
    // Production" and the job was back in Prepress on the next load. Undo issues the reverse move
    // instead, so the server always holds what the operator last saw.
    api.patch(`/api/jobs/${s.id}/stage`, { stage })
      .then(() => { if (stage === 'complete') boardView() })
      .catch((err) => { toast(err.message, true); boardView() })
    undoable(`Moved to ${col.querySelector('.nm').textContent}`, {
      undo: async () => {
        const live = fromCol.isConnected && s.card.isConnected
        if (live) { fromCol.querySelector('.col-b').appendChild(s.card); recount() }
        try { await api.patch(`/api/jobs/${s.id}/stage`, { stage: fromStage }); if (!live) boardView() } catch (err) { toast(err.message, true); boardView() }
      },
    })
  })
}

/* After a drag (or its undo) the columns are edited in place, so the count AND the empty-column
 * placeholder have to follow the cards: a column that just lost its last job showed a bare dashed
 * nothing, and the column a job landed in kept "Drop a job here" above the card. */
export const recount = () => $$('.col').forEach((c) => {
  const n = c.querySelectorAll('.jcard').length
  c.querySelector('.ct').textContent = n
  const body = c.querySelector('.col-b'), hint = body?.querySelector('.col-empty')
  if (n && hint) hint.remove()
  else if (!n && body && !hint) body.insertAdjacentHTML('beforeend', '<div class="col-empty">Drop a job here</div>')
})

/* ---------- job form ---------- */

export async function jobForm(job, after) {
  const { contacts } = await api.get('/api/contacts')
  // The garment is what the purchase order buys. A job typed onto the board had no field for it
  // anywhere in the product, so its PO came back with no SKU and no cost and could never be
  // submitted. The datalist is the shop's own catalogue, and the style number has to stay ahead
  // of the first em-dash because that is what costFor() reads.
  const { garments = [] } = await api.get('/api/products').catch(() => ({ garments: [] }))
  modal({
    title: job ? `Edit ${job.job_number}` : 'New job',
    body: `<div class="field"><label>Customer *</label>${job || contacts.length
        ? `<select class="input" name="contact_id" ${job ? 'disabled' : ''}>
            ${job ? '' : '<option value="">Choose a customer…</option>'}
            ${contacts.map((c) => `<option value="${c.id}" ${c.id === job?.contact_id ? 'selected' : ''}>${esc(c.name)}${c.company ? ` — ${esc(c.company)}` : ''}</option>`).join('')}</select>`
        : `<div class="dim" style="font-size:13px">No customers yet — every job belongs to one.</div>
          <button class="btn ghost sm" id="add-contact" style="margin-top:7px">+ Add your first customer</button>`}</div>
      <div class="field"><label>Job title *</label><input class="input" name="title" value="${esc(job?.title || '')}" placeholder="200 tees — 2 color front"></div>
      <div class="grid2">
        <div class="field"><label>Decoration</label><select class="input" name="decoration">
          ${decoOptions(job?.decoration)}</select></div>
        <div class="field"><label>Quantities</label><input class="input" name="quantities" value="${esc(job?.quantities || '')}" placeholder="24 S / 60 M / 80 L / 36 XL"></div>
      </div>
      <div class="field"><label>Garment</label>
        <input class="input" name="garment" list="garment-styles" value="${esc(job?.garment || '')}"
               placeholder="Gildan 5000 Heavy Cotton Tee — Black">
        <datalist id="garment-styles">${garments.map((g) => `<option value="${esc([g.brand, g.style, g.name].filter(Boolean).join(' '))}">`).join('')}</datalist>
        <div class="dim" style="font-size:11.5px;margin-top:4px">What the purchase order buys. Keep the style number first.</div></div>
      <div class="grid2">
        <div class="field"><label>Due date</label><input class="input" name="due_date" type="date" value="${esc(job?.due_date || '')}"></div>
        <div class="field"><label>Assigned to</label><input class="input" name="assigned_to" value="${esc(job?.assigned_to || '')}" placeholder="Press 1 / Marco"></div>
      </div>
      <div class="field"><label for="job-shipping-address">Shipping address</label><textarea class="input" id="job-shipping-address" name="shipping_address" rows="4" maxlength="600">${esc(job?.shipping_address || '')}</textarea>
        <div class="dim" style="font-size:12px;margin-top:4px">Up to 8 lines. Prints on the packing slip. Saved for this job; invoice addresses are edited separately.</div></div>
      <div class="field"><label>Notes</label><textarea class="input" name="notes" placeholder="Ink colors, placement, packing…">${esc(job?.notes || '')}</textarea></div>
      <label class="row" style="gap:7px;cursor:pointer"><input type="checkbox" name="rush" ${job?.rush ? 'checked' : ''}> <span style="font-size:13px">Rush job</span></label>`,
    footer: `<button class="btn ghost" data-close>Cancel</button><button class="btn" id="save">${job ? 'Save' : 'Create job'}</button>`,
    onMount: (bg) => {
      if (!job) $('[name="contact_id"]', bg)?.addEventListener('change', event => {
        const contact = contacts.find(c => c.id === +event.target.value)
        $('#job-shipping-address', bg).value = contact?.shipping_address || contact?.billing_address || ''
      })
      // Opening the customer form closes this modal, so reopen the job form once it saves —
      // it refetches contacts, which now includes the one just created.
      $('#add-contact', bg)?.addEventListener('click', () => contactForm(null, () => jobForm(job, after)))
      onceClick($('#save', bg), job ? 'Saving…' : 'Creating…', async () => {
        const d = formData(bg)
        if (!d.title?.trim()) return toast('Job title is required', true)
        if (!job && !d.contact_id) return toast(contacts.length ? 'Choose a customer for this job first' : 'Add a customer first', true)
        if (job) d.contact_id = job.contact_id
        try {
          const saved = job ? await api.put(`/api/jobs/${job.id}`, d) : await api.post('/api/jobs', d)
          closeModal()
          toast(job ? 'Job saved' : `Job ${saved.job_number} created`)
          after?.(saved)
        } catch (e) {
          // "24 S / 60 M" cannot be re-split across two styles, and guessing would put the wrong
          // count against the wrong garment on a real purchase order — so the server refuses, and
          // hands back the per-garment split instead. Its advice ("edit it on the estimate") does
          // not work once the estimate is invoiced, which is the ordinary case, so this is the
          // screen that actually does it rather than a sentence that sends the shop nowhere.
          if (e.data?.code === 'multi_garment_quantities') return splitForm(job, e.data.lines || [], d, after)
          toast(e.message, true)
        }
      })
    },
  })
}

/**
 * Correct the size split per garment, on the job.
 *
 * The only route into an order that is already invoiced and part-paid: the estimate refuses
 * (invoiced), the invoice edits nothing but a due date, and voiding refuses to walk over recorded
 * cash. This edits what actually gets printed and bought.
 */
function splitForm(job, lines, rest, after) {
  // Every size any garment on the job uses, so a shop can move pieces BETWEEN sizes, plus the
  // standard run of sizes so it can add one that was not quoted.
  // Union of every size actually on a line (sizeKeys keeps ones SIZES has never heard of) plus
  // the everyday columns, so a 6XL or a tall never vanishes from the grid it is counted in.
  const onLines = [...new Set(lines.flatMap((l) => sizeKeys(l.sizes)))]
  const cols = [...SIZES.filter((s) => onLines.includes(s) || ['S', 'M', 'L', 'XL', '2XL'].includes(s)),
    ...onLines.filter((s) => !SIZES.includes(s))]
  // The garment is an INPUT, not a caption. This is the only screen that can post a corrected
  // line, and on a two-garment job it is the only place the exact style can be named — which is
  // what the purchase order spends money on. A quote line says "Tee" because it was written for a
  // customer to read; the distributor needs "Gildan 5000".
  const rowOf = (l, i) => `<tr><td style="padding:4px 8px"><input class="input" data-garment="${i}"
        value="${esc(l.garment || l.description || '')}" placeholder="Gildan 5000 Heavy Cotton"
        style="width:190px;padding:5px;font-size:12.5px"></td>
      ${cols.map((sz) => `<td style="padding:4px"><input class="input" data-line="${i}" data-size="${esc(sz)}" type="number" min="0" step="1"
        style="width:64px;padding:5px;text-align:center" value="${Number(l.sizes?.[sz]) > 0 ? Number(l.sizes[sz]) : ''}"></td>`).join('')}</tr>`
  modal({
    title: `Size split — ${job?.job_number || 'job'}`,
    body: `<div class="dim" style="font-size:12.5px;margin-bottom:9px">
        This order covers ${lines.length} garments, so one combined grid cannot say which pieces belong to which style.
        Set each garment's own counts — this is what the purchase order buys and what the work ticket prints.</div>
      <div style="overflow:auto"><table style="width:100%;border-collapse:collapse">
        <thead><tr><th style="text-align:left;padding:6px 8px;font-size:11.5px" class="dim">Garment</th>
          ${cols.map((sz) => `<th class="dim" style="padding:6px 4px;font-size:11.5px">${esc(sz)}</th>`).join('')}</tr></thead>
        <tbody>${lines.map(rowOf).join('')}</tbody></table></div>
      <div class="dim" style="font-size:12px;margin-top:9px" id="split-total"></div>`,
    footer: `<button class="btn ghost" data-close>Cancel</button><button class="btn" id="split-save">Save split</button>`,
    onMount: (bg) => {
      const read = () => lines.map((l, i) => {
        const style = $(`[data-garment="${i}"]`, bg)?.value?.trim() || l.garment || l.description || ''
        return {
          description: style,
          garment: style,
          sizes: Object.fromEntries($$(`[data-line="${i}"]`, bg)
            .map((inp) => [inp.dataset.size, Math.trunc(Number(inp.value) || 0)])
            .filter(([, n]) => n > 0)),
        }
      })
      const total = () => read().reduce((t, l) => t + Object.values(l.sizes).reduce((a, n) => a + n, 0), 0)
      const paint = () => { $('#split-total', bg).textContent = `${total()} pieces across ${lines.length} garments` }
      $$('input[data-line]', bg).forEach((inp) => inp.addEventListener('input', paint))
      paint()
      $('#split-save', bg).onclick = async () => {
        const line_sizes = read()
        if (!total()) return toast('Every garment came to zero pieces — a job has to make something', true)
        try {
          // `rest` carries the rest of the job form (title, due date, notes) so the edit that
          // provoked this is not lost; `quantities` is dropped because the split replaces it.
          const { quantities, ...keep } = rest || {}
          const saved = await api.put(`/api/jobs/${job.id}`, { ...keep, line_sizes })
          closeModal()
          toast('Size split saved')
          after?.(saved)
        } catch (e) { toast(e.message, true) }
      }
    },
  })
}

/* ---------- job detail ---------- */

export async function jobDetailView(id) {
  const nav = routeToken()
  const [j, roi] = await Promise.all([api.get(`/api/jobs/${id}`), api.get(`/api/roi/${id}`).catch(() => null)])
  if (!routeIsCurrent(nav)) return
  const STAGES = [['new', 'New'], ['art_approval', 'Art Approval'], ['prepress', 'Prepress'], ['production', 'Production'], ['qc', 'QC'], ['shipping', 'Shipping'], ['complete', 'Complete']]
  const statuses = j.statuses || [], next = j.next_step
  const grid = (() => { try { return JSON.parse(j.sizes || '{}') } catch { return {} } })()
  const sizes = sizeKeys(grid).map((s) => [s, grid[s]])
  const total = sizes.reduce((s, [, n]) => s + n, 0)
  // Screens/inks recorded on jobs that were separated before that tool was removed. Read-only:
  // the data still feeds capacity and costing, so it stays visible rather than silently vanishing.
  const sep = (() => { try { return j.separation ? JSON.parse(j.separation) : null } catch { return null } })()

  // Explain the due date rather than just showing it. A projected date that's later than
  // what the customer was promised is the single most useful thing on this page.
  const sc = j.schedule || {}
  const slip = sc.slip || 0
  const sched = !sc.gated ? `<div class="schednote"><span class="dim">Fixed due date — not gated on art approval.</span></div>`
    : sc.projected ? `<div class="schednote ${slip > 0 ? 'risk' : ''}">
        <div><strong>${j.turnaround_days} working days from art approval</strong></div>
        <div class="dim">Proof isn't approved yet. Approve today and it lands <strong style="color:var(--amber)">${fmtDate(sc.due)}</strong>${slip > 0
          ? ` — <span style="color:var(--red)">${slip} working day${slip === 1 ? '' : 's'} past the promised ${fmtDate(j.due_date)}</span>` : ''}.</div>
      </div>`
    : !sc.approvedOn
      // A job moved past art approval with no proof on it: there is no approval and no date, and
      // this used to read "Art approved —" beside "0 versions".
      ? `<div class="schednote"><div><strong>No approved proof on this job</strong></div>
        <div class="dim">${j.art?.length ? 'The proof has not been approved yet.' : 'No proof has been uploaded.'} ${sc.due ? `Due ${fmtDate(sc.due)}.` : ''}</div></div>`
      : `<div class="schednote ok"><div><strong>Art approved ${fmtDate(sc.approvedOn)}</strong></div>
        <div class="dim">${j.turnaround_days} working days from approval → due ${fmtDate(sc.due)}.</div></div>`

  setPage(j.title, `<a class="btn ghost" href="#/production/jobs/${id}">Production tasks</a>${window.__me?.can_manage===false?'':`<a class="btn ghost" href="#/costing/jobs/${id}">Job margin</a>`}<button class="btn ghost" id="edit">Edit</button><button class="btn" id="upload-btn">+ Upload art</button>`,
    `<a href="#/board">Board</a> /`)

  $('#view').innerHTML = `${next ? `<div class="next-step ${next.state}"><span>Next</span><strong>${esc(next.label)}</strong>
      ${next.fix ? `<a class="btn" id="next-do" href="${esc(next.href)}">${esc(next.fix)}</a>` : ''}</div>` : ''}<div class="cols">
    <div class="stack">
      <div class="card"><div class="card-b">
        <div class="row" style="margin-bottom:14px">
          <div><div class="mono">${esc(j.job_number)}</div>
            <div style="font-size:19px;font-weight:700;letter-spacing:-.3px;margin:2px 0 4px">${esc(j.title)}</div>
            <a class="muted" href="#/contacts/${j.contact_id}" style="font-size:13px">${esc(j.contact_name || '')}${j.company ? ` · ${esc(j.company)}` : ''} →</a></div>
          <div class="sp"></div>
          ${j.rush ? '<span class="pill red">RUSH</span>' : ''}
        </div>
        <div class="field" style="margin:0"><label for="stage">Status</label>
          <select class="input" id="stage">${statusOptions(STAGES.map(([key, label]) => ({ key, label })), statuses, j)}</select>
          ${window.__me?.can_manage === false ? '' : `<a class="dim" href="#/job-statuses" style="font-size:12px;display:inline-block;margin-top:6px">${statuses.length ? 'Edit your statuses' : 'Add your own statuses'} →</a>`}</div>
        ${sched}
      </div></div>

      <div class="card"><div class="card-h"><h3>Art & Proofs</h3><div class="spacer"></div>
        <span class="dim" style="font-size:12px">${j.art.length} version${j.art.length === 1 ? '' : 's'}</span><a class="btn ghost sm" href="#/jobs/${id}/mockup">Create mockup</a></div>
        <div class="card-b" id="art-list">
          <div class="drop" id="drop">Drop a new customer proof here or click to upload — PNG, JPG, WebP, SVG or PDF. A new version requires a new approval. Keep machine files in Prepared production files.</div>
          <input type="file" id="file" hidden accept="image/png,image/jpeg,image/webp,image/svg+xml,application/pdf">
          ${j.art.length ? `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:12px;margin-top:14px">
            ${j.art.map((a) => `<div class="card" style="background:var(--panel-2)">
              ${(a.mime || '').startsWith('image/') ? `<img class="art-thumb" src="${esc(a.url || `/uploads/${a.filename}`)}" alt="v${a.version}">`
                : `<div class="art-thumb" style="display:grid;place-items:center;font-size:26px">◈</div>`}
              <div style="padding:10px">
                <div class="row"><strong style="font-size:12.5px">v${a.version}</strong><div class="sp"></div>${pill(a.status)}${a.id!==j.art[0]?.id?'<span class="tag">Superseded</span>':''}</div>
                <div class="dim" style="font-size:11px;margin-top:3px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(a.original_name || '')}</div>
                ${a.notes ? `<div class="muted" style="font-size:11.5px;margin-top:5px;font-style:italic">"${esc(a.notes)}"</div>` : ''}
                <div class="wrap-row" style="margin-top:8px">
                  ${/* A rejected proof was a dead end. The customer clicks "Request changes", and
                        the action row collapsed to Open + Delete: Send was gated on 'draft' and the
                        proof link on 'sent'. Uploading a corrected v2 is the normal path and works
                        — but if the customer rings back to say v1 is fine after all, or the
                        rejection was a mis-click on their phone, there was nothing on any screen
                        that could put it back in front of them. The server has always allowed both;
                        only these two conditions stopped it. */''}
                  ${a.id===j.art[0]?.id && (a.status === 'draft' || a.status === 'rejected') ? `<button class="btn sm" data-send="${a.id}">${a.status === 'rejected' ? 'Send it again' : 'Send for approval'}</button>` : ''}
                  ${a.status !== 'draft' ? `<a class="btn ghost sm" href="${esc(a.share_url)}" target="_blank">Proof link</a>` : ''}
                  ${a.id===j.art[0]?.id && a.status === 'sent' ? `<button class="btn ghost sm" data-decide="${a.id}" data-v="${a.version}">Approved by phone</button>` : ''}
                  <a class="btn ghost sm" href="${esc(a.url || `/uploads/${a.filename}`)}" target="_blank">Open</a>
                  <button class="btn ghost sm" data-delart="${a.id}" data-v="${a.version}" data-st="${a.status}">Delete</button>
                </div>
              </div></div>`).join('')}</div>` : ''}
        </div>
      </div>

      <details id="job-advanced"${store.get('psc-job-advanced') === '1' ? ' open' : ''}>
        <summary class="fold-sum fold-bar">Advanced: production files &amp; technical review</summary>
        <div style="margin-top:var(--sp-5)">
      <section id="art-production" class="card" aria-label="Production files and review"><div class="card-h"><h3>Production files & review</h3></div><div class="card-b" role="status">Loading file review…</div></section>
        </div>
      </details>

      <div class="card"><div class="card-h"><h3>Job Details</h3><div class="spacer"></div>
        <button class="btn ghost sm" id="print-ticket">Work ticket</button></div><div class="card-b">
        <div class="grid2" style="gap:14px">
          ${[['Decoration', j.decoration], ['Garment', j.garment], ['Due date', fmtDate(j.due_date)], ['Assigned to', j.assigned_to || '—']]
            .map(([k, v]) => `<div><div class="dim" style="font-size:10px;text-transform:uppercase;letter-spacing:.6px">${k}</div><div>${esc(v || '—')}</div></div>`).join('')}
        </div>
        ${sizes.length ? `<div style="margin-top:14px;padding-top:14px;border-top:1px solid var(--line)">
          <div class="dim" style="font-size:10px;text-transform:uppercase;letter-spacing:.6px;margin-bottom:7px">Size breakdown — ${total} pieces</div>
          <div class="sizebar">${sizes.map(([s, n]) => `<div class="sizebox"><span>${esc(s)}</span><strong>${n}</strong></div>`).join('')}
            <div class="sizebox tot"><span>TOTAL</span><strong>${total}</strong></div></div>
        </div>` : ''}
        ${sep ? `<div style="margin-top:14px;padding-top:14px;border-top:1px solid var(--line)">
          <div class="dim" style="font-size:10px;text-transform:uppercase;letter-spacing:.6px;margin-bottom:7px">Screens &amp; inks — ${sep.screens} screen${sep.screens === 1 ? '' : 's'} · ${esc(sep.mode === 'process' ? 'sim process' : 'spot color')}</div>
          <div class="wrap-row">${(sep.inks || []).map((ink) => `<span class="inkchip"><span class="sw" style="background:${esc(ink.hex)}"></span>${esc(ink.name)}</span>`).join('')}
            ${sep.dark ? '<span class="inkchip"><span class="sw" style="background:#f5f5f5"></span>underbase</span>' : ''}</div>
        </div>` : ''}
        ${j.notes ? `<div style="margin-top:14px;padding-top:14px;border-top:1px solid var(--line)">
          <div class="dim" style="font-size:10px;text-transform:uppercase;letter-spacing:.6px;margin-bottom:4px">Notes</div>
          <div class="muted" style="font-size:13px;white-space:pre-wrap">${esc(j.notes)}</div></div>` : ''}
      </div></div>
    </div>

    <div class="stack">
      ${j.invoice_number ? `<div class="card"><div class="card-h"><h3>Money</h3></div><div class="card-b">
        <div class="row" style="justify-content:space-between;margin-bottom:7px">
          <a href="#/invoices/${j.invoice_id}" class="mono" style="color:var(--accent)">${esc(j.invoice_number)} →</a>${pill(j.invoice_status)}</div>
        <div class="row" style="justify-content:space-between"><span class="dim" style="font-size:12.5px">Total</span><strong>${money(j.amount_due)}</strong></div>
        <div class="row" style="justify-content:space-between"><span class="dim" style="font-size:12.5px">Balance</span>
          <strong style="color:${j.amount_due - j.amount_paid > 0 ? 'var(--amber)' : 'var(--accent)'}">${money(j.amount_due - j.amount_paid)}</strong></div>
        ${j.estimate_number ? `<a href="#/estimates/${j.estimate_id}" class="dim" style="font-size:12px;display:block;margin-top:9px">From ${esc(j.estimate_number)} →</a>` : ''}
      </div></div>` : ''}

      ${roi && roi.revenue ? (() => {
        const vc = { good: 'var(--accent)', warn: 'var(--amber)', bad: 'var(--red)' }[roi.verdict.level] || 'var(--txt-2)'
        const row = (k, v, sub) => `<div class="row" style="justify-content:space-between;margin-bottom:6px"><span class="dim" style="font-size:12.5px">${k}${sub ? ` <span style="opacity:.6">${sub}</span>` : ''}</span><span>${v}</span></div>`
        return `<div class="card"><div class="card-h"><h3>Profitability</h3><div class="spacer"></div>
          <span class="pill" style="background:${vc}22;color:${vc}">${esc(roi.verdict.label)}</span></div>
          <div class="card-b">
            <div class="row" style="align-items:baseline;gap:10px;margin-bottom:12px">
              <div style="font-size:26px;font-weight:800;letter-spacing:-.5px;color:${vc}">${money(roi.profit)}</div>
              <div class="dim" style="font-size:13px">profit · <strong style="color:${vc}">${roi.margin}%</strong> margin</div>
            </div>
            ${row('Revenue', money(roi.revenue))}
            ${row('Blanks', '−' + money(roi.breakdown.garment), ({ live: 'live distributor cost', quoted: 'from the quote', yours: 'your price', catalog: 'catalog estimate', approximate: 'approximate — blank not in your catalog', default: 'estimated — blank not in your catalog' })[roi.blank_basis] || (roi.blank_matched ? 'catalog estimate' : 'estimated'))}
            ${row('Labor', '−' + money(roi.breakdown.labor), 'real press time')}
            ${roi.breakdown.screens ? row('Screens', '−' + money(roi.breakdown.screens)) : ''}
            <div style="border-top:1px solid var(--line);margin:8px 0 8px"></div>
            ${row('<strong>Profit</strong>', `<strong style="color:${vc}">${money(roi.profit)}</strong>`)}
            ${roi.value_per_hour ? `<div class="dim" style="font-size:11.5px;margin-top:8px">Earns <strong style="color:var(--txt-2)">${money(roi.value_per_hour)}/productive hour</strong> on the press.</div>` : ''}
            <a class="btn ghost sm" href="#/roi" style="margin-top:12px;width:100%">See all jobs →</a>
          </div></div>`
      })() : ''}

      <div class="card"><div class="card-h"><h3>Blank garments</h3></div>
        <div class="card-b">
          <div class="stack" style="gap:8px">
            <button class="btn ghost sm" id="po-order" style="width:100%">Review purchase order</button>
            <a class="dim" href="/api/jobs/${id}/po?download=1" style="font-size:12px;text-align:center">Download the order as a data file (JSON)</a>
          </div>
        </div></div>

      <div class="card" id="po-recv-card" style="display:none"><div class="card-h"><h3>Blanks &amp; Receiving</h3></div>
        <div class="card-b" id="po-recv-body"></div></div>

      <div class="card"><div class="card-h"><h3>History</h3></div><div class="card-b">
        ${j.activities.length ? `<div class="tl">${j.activities.map((a) => `<div class="tl-i ${a.type === 'stage' ? 'gray' : ''}">
          <div class="tx">${esc(a.description)}</div><div class="dt">${relTime(a.created_at)}</div></div>`).join('')}</div>`
          : '<div class="dim">No history yet.</div>'}
      </div></div>

      <div class="card"><div class="card-b"><button class="btn danger sm" id="del" style="width:100%">Delete job</button></div></div>
    </div>
  </div>`

  mountArtProduction($('#art-production'), id, j)
  // Remembered per browser: a shop that works from these files keeps them open; most never open them.
  $('#job-advanced')?.addEventListener('toggle', (ev) => store.set('psc-job-advanced', ev.target.open ? '1' : '0'))
  $('#po-order')?.addEventListener('click', () => openPO(id, j.job_number))
  loadReceiving(id)
  $('#print-ticket').onclick = () => window.open(j.ticket_url || `/p/ticket/${id}`, '_blank')
  // Two moves a shop regrets: onto the press with nothing the customer signed off, and closed out
  // with money still owed. Both are allowed — a phone approval or a net-30 account is ordinary —
  // but neither should happen by a slip of the dropdown. Asked once, and "anyway" is one click.
  const stageGuard = (stage) => {
    const order = STAGES.map(([k]) => k), was = order.indexOf(j.stage), to = order.indexOf(stage)
    const approved = (j.art || []).some((a) => a.status === 'approved') || !!sc.approvedOn
    const owed = j.invoice_id ? Math.round(((Number(j.amount_due) || 0) - (Number(j.amount_paid) || 0)) * 100) / 100 : 0
    if (to >= order.indexOf('production') && was < order.indexOf('production') && !approved)
      return ['No approved proof yet', (j.art || []).length
        ? 'The customer has not approved the proof on this job. If they approved by phone or email, use “Approved by phone” on the proof first so it is on record. Move it to the press anyway?'
        : 'Nothing has been uploaded for the customer to approve. Move it to the press anyway?', 'Move it anyway']
    if (stage === 'complete' && j.stage !== 'complete' && owed > 0)
      return ['This job is not paid yet', `${money(owed)} is still owed on its invoice. Mark the job complete anyway? The invoice stays open either way.`, 'Mark complete']
    return null
  }
  // The select has ALREADY moved before this runs, so a failure here is worse than a silent
  // no-op: the screen shows a stage the server never took, for the rest of the session. The
  // re-render is outside the catch on purpose — it is what puts the select back to the truth.
  $('#stage').onchange = (e) => {
    const choice = e.target.value, stage = stageOfChoice(choice, statuses, j.stage)
    const move = async () => {
      try { await saveJobStatus({ id, stage: j.stage }, choice); toast('Status updated') }
      catch (err) { toast(err.message, true) }
      jobDetailView(id)
    }
    const ask = stageGuard(stage)
    if (!ask) return move()
    e.target.value = statusValue(j) // nothing has moved until they answer
    confirmModal(ask[0], ask[1], move, ask[2])
  }
  $('#edit').onclick = () => jobForm(j, () => jobDetailView(id))
  // Half of these fixes live on this very page, where a link back to it would do nothing at all.
  if ($('#next-do') && next.href === `#/jobs/${j.id}`) $('#next-do').onclick = (e) => {
    e.preventDefault()
    if (next.key === 'count') return $('#edit').click()
    if (next.key === 'blanks') return openPO(id, j.job_number)
    if (next.key === 'release') { const adv = $('#job-advanced'); adv.open = true; return adv.scrollIntoView({ block: 'start' }) }
    $('#art-list').scrollIntoView({ block: 'center' }); $('#art-list [data-send], #art-list [data-decide]')?.focus({ preventScroll: true })
  }

  const doUpload = async (file) => {
    if (!file) return
    const fd = new FormData()
    fd.append('file', file)
    try {
      await api.post(`/api/jobs/${id}/art`, fd)
      toast(`Uploaded ${file.name}`)
      jobDetailView(id)
    } catch (e) { toast(e.message, true) }
  }
  $('#file').onchange = (e) => doUpload(e.target.files[0])
  $('#upload-btn').onclick = () => $('#file').click()
  const drop = $('#drop')
  drop.onclick = () => $('#file').click()
  drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over') }
  drop.ondragleave = () => drop.classList.remove('over')
  drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); doUpload(e.dataTransfer.files[0]) }

  // #art-list is rebuilt on every render; #view is not, so binding there stacked one
  // listener per render and sent the customer a duplicate proof email for each.
  on($('#art-list'), '[data-send]', async (_e, t) => {
    t.disabled = true
    try {
      await api.post(`/api/art/${t.dataset.send}/send`)
      toast('Proof emailed to customer')
      jobDetailView(id)
    } catch (e) { toast(e.message, true); t.disabled = false }
  })
  /* The other way out of a rejection: the customer approved by phone or by replying to the email
   * rather than clicking the button on the proof page, which is how a good half of approvals
   * actually happen. Without it, an approval that came in any other way had nowhere to be
   * recorded and the job sat in art_approval forever. The route has always existed. */
  on($('#art-list'), '[data-decide]', (_e, t) => confirmModal(`Record approval of v${t.dataset.v}?`,
    'Use this when the customer approved by phone or email instead of clicking Approve on the proof page. The job releases to prepress and the approval is logged against you.',
    async () => {
      try {
        await api.post(`/api/art/${t.dataset.decide}/decide`, { decision: 'approved', by: 'recorded by the shop' })
        toast('Approval recorded')
        jobDetailView(id)
      } catch (e) { toast(e.message, true) }
    }, 'Record approval'))
  // Taking a proof back off the job. Until this existed there was no way to remove artwork
  // uploaded to the wrong job — the proof page and the raw file both kept serving it to anyone
  // holding the emailed link, and the only route that deleted art refused job art by construction.
  on($('#art-list'), '[data-delart]', (_e, t) => {
    const approved = t.dataset.st === 'approved'
    confirmModal(`Delete proof v${t.dataset.v}?`, approved
      ? 'This version was APPROVED by the customer. Deleting it revokes the link they were sent and removes the file; the approval stays in the job\'s activity log.'
      : 'The link the customer was sent stops working and the file is removed. This cannot be undone.',
      async () => {
        try {
          await api.del(`/api/jobs/${id}/art/${t.dataset.delart}`)
          toast('Proof deleted — the customer\'s link no longer works')
          jobDetailView(id)
        } catch (e) { toast(e.message, true) }
      })
  })
  $('#del').onclick = () => confirmModal('Delete job?', `${j.job_number} and its art versions will be removed.`, async () => {
    await api.del(`/api/jobs/${id}`)
    toast('Job deleted')
    go('/board')
  })
}

/**
 * Review a PO and record an order already confirmed by the supplier. The current catalog
 * does not provide exact orderable size/color identifiers, so this screen never orders goods.
 */
async function openPO(id, jobNumber) {
  let po
  try { po = await api.get(`/api/jobs/${id}/po`) } catch (e) { return toast(e.message, true) }
  const rows = (po.lines || []).map((l) => `<tr>
    <td>${esc(l.sku || l.style || '—')}</td><td>${esc(l.color || '—')}</td><td>${esc(l.size)}</td>
    <td class="num">${l.qty}</td><td class="num muted">${l.unit_cost != null ? money(l.unit_cost) : '—'}</td></tr>`).join('')
  const recorded = ['confirmed_manual','confirmed_supplier'].includes(po.placement_state)
  const confirmation = po.purchase_order?.manual_confirmation
  const uncertain = ['unknown','unverified_legacy','submitting'].includes(po.placement_state)
  const warn = (po.warnings || []).length
    ? `<div class="card-b" style="border:1px solid rgba(247,185,85,.4);border-radius:8px;background:rgba(247,185,85,.08);font-size:12px;margin-bottom:12px">⚠ ${po.warnings.map(esc).join('<br>⚠ ')}</div>` : ''
  modal({
    title: `Purchase order — ${esc(jobNumber || po.job || '')}`,
    wide: true,
    body: `${warn}
      <p class="dim" style="font-size:12.5px;margin-bottom:10px">${recorded
        ? `Supplier confirmation recorded${confirmation ? ` by ${esc(confirmation.recorded_by)} — ${esc(confirmation.supplier)}, reference ${esc(confirmation.reference)}` : ` — ${esc(po.purchase_order.order_id)}`}. Nothing new will be ordered.`
        : uncertain ? 'Placement has not been verified in this software. Check the supplier order history first so you do not order the same garments twice. Record the existing supplier confirmation below.'
        : esc(po.submission_note)}</p>
      ${po.purchase_order ? '<p class="dim" style="font-size:12px">These are the quantities on the saved PO. Later edits to the job do not change this record.</p>' : ''}
      <table class="tbl"><thead><tr><th>SKU / Style</th><th>Color</th><th>Size</th><th class="num">Qty</th><th class="num">Cost</th></tr></thead>
        <tbody>${rows || '<tr><td colspan="5" class="dim">No sized lines on this job.</td></tr>'}</tbody></table>
      <div class="row" style="justify-content:space-between;margin-top:12px;font-size:13px">
        <span class="dim">${po.total_units} units${po.color ? ` · ${esc(po.color)}` : ''}</span>
        <strong>${po.est_cost ? money(po.est_cost) + ' est.' : ''}</strong></div>
      ${recorded ? '' : `<div class="grid2" style="margin-top:16px"><div class="field"><label for="po-supplier">Supplier</label><input class="input" id="po-supplier" maxlength="100" value="${esc(po.supplier || '')}" placeholder="Supplier name"></div><div class="field"><label for="po-reference">Supplier order / confirmation reference</label><input class="input" id="po-reference" maxlength="120" placeholder="From the supplier confirmation"></div></div><label style="display:flex;gap:8px;align-items:flex-start"><input type="checkbox" id="po-confirmed" style="width:auto"><span>I checked the supplier confirmation and it matches these garments, colors, sizes and quantities.</span></label><p class="dim" style="font-size:12px;margin-top:8px">Recording this acknowledgement does not place an order or receive any garments.</p>`}
      <div id="po-note" class="dim" role="status" style="font-size:12px;margin-top:10px"></div>`,
    footer: `<button class="btn ghost" data-close>Close</button><a class="btn ghost" href="/api/jobs/${id}/po?download=1">Download PO</a>${recorded || !po.lines?.length ? '' : '<button class="btn" id="po-confirm">Record supplier confirmation</button>'}`,
    onMount: (bg) => {
      const btn = $('#po-confirm', bg); if (!btn) return
      btn.onclick = async () => {
        if (!$('#po-confirmed',bg).checked) { $('#po-note',bg).textContent='Check the supplier confirmation and acknowledge the quantities first.'; return }
        btn.disabled = true; btn.textContent = 'Recording…'
        try {
          await api.post(`/api/jobs/${id}/po/manual`, {confirmed:true,supplier:$('#po-supplier',bg).value,reference:$('#po-reference',bg).value,review_key:po.review_key})
          toast('Supplier confirmation recorded'); closeModal(); jobDetailView(id)
        } catch (e) { $('#po-note',bg).textContent=e.message; toast(e.message,true); btn.disabled=false; btn.textContent='Record supplier confirmation' }
      }
    },
  })
}


/* ---------- blanks receiving ---------- */

async function loadReceiving(jobId) {
  const card = document.getElementById('po-recv-card'); if (!card) return
  let data
  try { data = await api.get(`/api/jobs/${jobId}/purchase-orders`) } catch { return }
  const pos = data.purchase_orders || []
  if (!pos.length) { card.style.display = 'none'; return }
  card.style.display = ''
  renderReceiving(jobId, pos)
}

function poStatusPill(po) {
  if (po.placement_state === 'unverified_legacy') return '<span class="pill amber">Placement unverified</span>'
  if (po.placement_state === 'unknown' || po.placement_state === 'submitting') return '<span class="pill amber">Check supplier outcome</span>'
  if (po.status === 'manual_required' || po.status === 'draft') return '<span class="pill amber">Awaiting supplier confirmation</span>'
  const map = { received: 'green', partial: 'amber', submitted: '', placed_manually: '', draft: '' }
  const label = po.status === 'placed_manually' ? 'placed by hand' : po.status
  return `<span class="pill ${map[po.status] || ''}">${esc(label)}</span>`
}

function renderReceiving(jobId, pos) {
  const body = document.getElementById('po-recv-body'); if (!body) return
  body.innerHTML = pos.map((po) => {
    const shortLines = po.lines.filter((l) => l.short > 0)
    return `<div class="po-recv" data-po="${po.id}" style="border:1px solid var(--line);border-radius:8px;padding:11px;margin-bottom:10px">
      <div class="row" style="justify-content:space-between;align-items:center">
        <div><strong style="font-size:12.5px">${esc(po.po_number || 'PO')}</strong> ${poStatusPill(po)}</div>
        <div class="dim" style="font-size:12px">${po.received}/${po.ordered} received${po.short > 0 ? ` · <span style="color:var(--amber)">${po.short} short</span>` : ''}</div>
      </div>
      ${shortLines.length ? `<div class="dim" style="font-size:11.5px;margin-top:5px">Short: ${shortLines.map((l) => `${l.short} ${esc(l.size)}`).join(', ')}</div>` : ''}
      ${po.status === 'closed'
        // 'closed' was the one state on this card with no button on it, and Short-close sits nine
        // pixels from Receive — so the mis-click is routine, and so is the distributor who ships
        // the "cancelled" balance a week later. Reopening puts the order back in the state it was
        // in before, which is what /receive would have done on its own; the shop just had nothing
        // that reached it.
        ? `<div class="dim" style="font-size:11.5px;margin-top:7px">${icon('check', 'ico ico-inline')} Short-closed — ${po.short} never arrived</div>
           <button class="btn ghost sm" data-reopenpo="${po.id}" style="margin-top:7px">Reopen order</button>`
        : po.fully_received
          // "✓ Fully received" used to be the whole branch, and it was a one-way door. The dialog
          // pre-fills the full outstanding count, so one click books the lot — and then there was
          // no button here to reopen it, short-close 409s `po_fully_received`, re-submit answers
          // already:true, and there is no DELETE. Correcting it is what the server has always
          // supported; this is the control that reaches it.
          ? `<div class="dim" style="font-size:11.5px;margin-top:7px">${icon('check', 'ico ico-inline')} Fully received</div>
             <button class="btn ghost sm" data-recv="${po.id}" style="margin-top:7px">Correct receipt</button>`
          // Short-close is the way out when the distributor cancels the balance. Without it the
          // only way to clear the job was to record blanks as received that never arrived.
          : `<button class="btn ghost sm" data-recv="${po.id}" style="margin-top:9px">Receive blanks</button>
             <button class="btn ghost sm" data-closepo="${po.id}" style="margin-top:9px">Short-close</button>`}
    </div>`
  }).join('')
  body.querySelectorAll('[data-recv]').forEach((b) => {
    b.addEventListener('click', () => { const po = pos.find((x) => String(x.id) === b.dataset.recv); if (po) openReceive(jobId, po) })
  })
  body.querySelectorAll('[data-reopenpo]').forEach((b) => {
    b.addEventListener('click', async () => {
      if (b.disabled) return
      b.disabled = true
      try {
        await api.post(`/api/purchase-orders/${b.dataset.reopenpo}/reopen`, {})
        toast('Order reopened — you can receive the balance or short-close it again')
        jobDetailView(jobId)
      } catch (e) { b.disabled = false; toast(e.message, true) }
    })
  })
  body.querySelectorAll('[data-closepo]').forEach((b) => {
    b.addEventListener('click', () => confirmModal('Short-close this order?',
      'The outstanding pieces are recorded as never arriving. The order stays on the job so the shortage is still visible, and the job can then be closed or deleted.',
      async () => {
        try {
          await api.post(`/api/purchase-orders/${b.dataset.closepo}/close`, {})
          toast('Order short-closed')
          jobDetailView(jobId)
        } catch (e) { toast(e.message, true) }
      }))
  })
}

/** Per-size receiving grid: enter how many of each size actually arrived. */
function openReceive(jobId, po) {
  const rows = po.lines.map((l) => `<tr>
    <td>${esc([l.style, l.color].filter(Boolean).join(' ') || l.sku || '—')}</td>
    <td>${esc(l.size)}</td>
    <td class="num">${l.qty_ordered}</td>
    <td class="num">${l.qty_received}</td>
    <td class="num" style="color:${l.short > 0 ? 'var(--amber)' : 'var(--txt-3)'}">${l.short}</td>
    <td><input class="input" type="number" min="-${l.qty_received}" max="${l.short}" value="${l.short}" data-line="${l.id}" aria-label="Received, ${esc([l.style, l.color].filter(Boolean).join(' ') || l.sku || 'line')} size ${esc(l.size)}" style="width:70px;text-align:right"></td>
  </tr>`).join('')
  modal({
    title: po.fully_received ? `Correct receipt — ${esc(po.po_number || '')}` : `Receive blanks — ${esc(po.po_number || '')}`,
    wide: true,
    body: `<p class="dim" style="font-size:12.5px;margin-bottom:10px">Enter how many of each size actually arrived. Defaults to the outstanding count; lower it when a box comes up short. <strong>To undo a receipt entered by mistake, enter a negative number</strong> — −40 takes 40 back off what is recorded as received.</p>
      <table class="tbl"><thead><tr><th>Blank</th><th>Size</th><th class="num">Ordered</th><th class="num">Received</th><th class="num">Short</th><th>Receiving now</th></tr></thead>
        <tbody>${rows}</tbody></table>
      <div id="recv-note" class="dim" style="font-size:12px;margin-top:10px"></div>`,
    footer: `<button class="btn ghost" data-close>Cancel</button><button class="btn" id="recv-save">Receive</button>`,
    onMount: (bg) => {
      const save = $('#recv-save', bg)
      save.onclick = async () => {
        // The PO-submit handler a hundred lines up locks its button for exactly this reason and
        // this one did not, so a double-click sent the delivery twice — and receiving is additive,
        // so the second one quietly closed out a real shortage.
        if (save.disabled) return
        const receipts = [...bg.querySelectorAll('input[data-line]')]
          .map((i) => ({ line_id: Number(i.dataset.line), qty: Number(i.value) || 0 }))
          // `> 0` dropped every correction on the way out, so a negative typed into the box above
          // left as an empty receipts array and the shop got "Enter at least one quantity."
          .filter((r) => r.qty !== 0)
        if (!receipts.length) { $('#recv-note', bg).textContent = 'Enter at least one quantity, or a negative number to take back a receipt.'; return }
        const post = async (confirm) => {
          const updated = await api.post(`/api/purchase-orders/${po.id}/receive`, confirm ? { receipts, confirm: true } : { receipts })
          toast(updated.fully_received ? 'All blanks received' : `Received — ${updated.received}/${updated.ordered}${updated.short ? `, ${updated.short} still short` : ''}`)
          closeModal(); loadReceiving(jobId)
        }
        save.disabled = true
        const label = save.textContent
        save.textContent = 'Receiving…'
        try {
          await post(false)
        } catch (e) {
          // The server refuses an identical receipt inside two minutes rather than silently
          // doubling it. That is a question, not a wall — ask it, and record it if the shop means
          // it. Read the code off the parsed body, the same way the duplicate-payment dialog does.
          if (e.data?.code === 'duplicate_receipt') {
            save.disabled = false; save.textContent = label
            confirmModal('Record this delivery again?', e.message,
              async () => { try { await post(true) } catch (e2) { toast(e2.message, true) } })
            return
          }
          $('#recv-note', bg).textContent = e.message
        } finally {
          if (save.isConnected) { save.disabled = false; save.textContent = label }
        }
      }
    },
  })
}
