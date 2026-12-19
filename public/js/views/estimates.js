import { duplicateEstimateModal } from '../shared/estimate-duplicate.js'
import { locationPricing, normalizeLocationItem, pickedLocation } from '../shared/location-pricing.js'
import { unsupportedScreenPrintMethods } from '../shared/capacity-scope.js'
import { recipientsPanel, bindRecipientEditor } from '../shared/billing-recipients.js'
import { api, $, $$, el, esc, money, money0, moneyShort, undoable, fmtDate, pill, setPage, empty, toast, go, on, formData, modal, closeModal, confirmModal, today , localDay, copyText, guardLeave, onOnce, onceClick, routeToken, routeIsCurrent } from '../core.js'
import { COMMON_SIZES, SIZES, sizeTotal, sizeSummary, lineUpcharges, lineAmount, lineQty, lineUpcharge, computeTotals, jobCost, margin, marginVerdict, lineBlankCost, lineBlankCostKnown, guessColors, priceForMargin, valuePerHour } from '../shared/pricing.js'
import { quoteModal } from './quote.js'
import { fetchStock, knownStock, paintStock, stampSkus, stockLineText } from '../shared/stock.js'
import { PAGE, listState, applyList, sortTh, toggleSort, listFoot } from '../shared/list-tools.js'
import { intakeModal } from './intake.js'
import { matrixPickerModal } from './matrices.js'
import { takeEstimatePrefill } from './assistant.js'
import { feeLabel, feeLineSnapshot, pricePercentageFees, raiseWithFees } from '../shared/fee-presets.js'

let listFilter = 'all'

const DECORATIONS = ['Screen Print', 'DTF Transfer', 'Embroidery', 'UV DTF', 'Vinyl', 'Patch', 'Laser', 'Promo']

export async function estimatesView() {
  setPage('Estimates', `<button class="btn" id="new">+ New estimate</button>`)
  const ls = listState()
  let rows = []
  const cols = { number: (e) => e.estimate_number, customer: (e) => e.contact_name || '', status: (e) => e.status, total: (e) => Number(e.total) || 0, created: (e) => e.created_at || '' }
  const text = (e) => `${e.estimate_number} ${e.contact_name || ''} ${e.company || ''} ${e.items[0]?.description || ''}`
  // Painting is separate from fetching: a keystroke in the search box, a heading click and "Show
  // more" all redraw from the rows already here.
  const paint = () => {
    const r = applyList(rows, ls, cols, text)
    $('#list').innerHTML = !rows.length
      ? empty('▤', 'No estimates', 'Quote a job and it shows up here.', '<a class="btn" href="#/do/estimate">Make an estimate</a>')
      : !r.matched ? empty('▤', 'Nothing matches', `No estimate matches “${esc(ls.q)}”. Try a customer name or an estimate number.`)
      : `<table class="tbl stack">
      <thead><tr>${sortTh('Estimate', 'number', ls)}${sortTh('Customer', 'customer', ls)}<th>Items</th>${sortTh('Status', 'status', ls)}${sortTh('Total', 'total', ls, 'num')}${sortTh('Created', 'created', ls, 'num')}</tr></thead>
      <tbody>${r.rows.map((e) => `<tr class="click" data-id="${e.id}">
        <td class="mono" data-label="Estimate" style="color:var(--txt)">${esc(e.estimate_number)}</td>
        <td data-label="Customer"><div style="font-weight:600">${esc(e.contact_name || '—')}</div><div class="dim" style="font-size:12px">${esc(e.company || '')}</div></td>
        <td class="muted" data-label="Items" style="font-size:12.5px">${esc(e.items[0]?.description || '—')}${e.items.length > 1 ? ` <span class="dim">+${e.items.length - 1}</span>` : ''}</td>
        <td data-label="Status">${pill(e.status)}</td>
        <td class="num" data-label="Total"><strong>${money(e.total)}</strong></td>
        <td class="num dim" data-label="Created" style="font-size:12px">${fmtDate(e.created_at)}</td>
      </tr>`).join('')}</tbody></table>${listFoot(r, 'estimate')}`
  }
  // Two guards on one fetch: the newest tab click wins (a slow "Sent" must not paint under
  // "Approved"), and a response that lands after the user left never touches the next screen's #list.
  const nav = routeToken(); let seq = 0
  const render = async () => { const mine = ++seq; const got = await api.get(`/api/estimates?status=${listFilter}`); if (mine !== seq || !routeIsCurrent(nav)) return; rows = got; ls.shown = PAGE; paint() }

  $('#view').innerHTML = `<div class="searchbar"><div class="tabs" id="tabs" role="group" aria-label="Filter estimates by status">
      ${['all', 'draft', 'sent', 'approved'].map((s) => `<button type="button" data-s="${s}" class="${listFilter === s ? 'on' : ''}" aria-pressed="${listFilter === s}">${s[0].toUpperCase() + s.slice(1)}</button>`).join('')}
    </div><div class="sp"></div><input class="input" id="list-q" type="search" placeholder="Search estimates or customers" aria-label="Search estimates" autocomplete="off"></div><div class="card" id="list"></div>`
  // Bound once. #list only has its innerHTML replaced by paint(), so binding this inside it
  // stacked a new listener per tab switch — the same doubling bug as the customer list.
  on($('#list'), '[data-id]', (_e, t) => go(`/estimates/${t.dataset.id}`))
  on($('#list'), '[data-sort]', (e, t) => { e.stopPropagation(); toggleSort(ls, t.dataset.sort, ['total', 'created'].includes(t.dataset.sort) ? 'desc' : 'asc'); paint() })
  on($('#list'), '[data-more-rows]', () => { ls.shown += PAGE; paint() })
  $('#list-q').oninput = (e) => { ls.q = e.target.value; ls.shown = PAGE; paint() }
  on($('#tabs'), '[data-s]', (_e, t) => {
    listFilter = t.dataset.s
    // The class stays — it is the style AND, in six of these groups, the state store. The ARIA
    // attribute is ADDED beside it, never instead of it.
    $$('#tabs button').forEach((b) => { const on = b.dataset.s === listFilter; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)) })
    render()
  })
  $('#new').onclick = () => go('/do/estimate')
  await render()
}

/* ---------- editor ---------- */

const displayLineAmount = (it, up) => { try { return money(lineAmount(it, up)) } catch { return '—' } }

const blankItem = () => ({ description: '', detail: '', decoration: 'Screen Print', sizes: { S: 0, M: 0, L: 0, XL: 0 }, unit_price: 0, taxable: true })
const blankFee = () => ({ description: '', detail: '', qty: 1, unit_price: 0, taxable: false })
// A discount rides in unit_price as a negative credit (see posQty's note in shared/pricing.js).
// taxable:true so it reduces the taxable base, since discounting taxable goods should reduce the tax.
const blankDiscount = () => ({ description: 'Discount', detail: '', qty: 1, unit_price: 0, taxable: true })

/* -------------------------------------------------------------------------------------------------
 * Unsaved-work state for the estimate editor.
 *
 * This is the other screen — with the price-matrix grid — where a shop types for ten minutes
 * before saving once: a customer, a tax rate, any number of garment lines with a size grid each,
 * a parsed email, a calculated quote line, and a notes block the customer reads. None of it
 * exists on the server until Save. Cancel, a sidebar click, the `g e` shortcut, the browser's
 * Back button and a tab close all threw the whole quote away in silence.
 *
 * Module-level rather than a closure so the once-bound beforeunload listener below reads the
 * CURRENT editor's state and not the first one ever opened. matrices.js does the same, for the
 * same reason.
 * ---------------------------------------------------------------------------------------------- */
let editorDirty = false
const markEditorDirty = () => { editorDirty = true }
/** The gate and app.js both need to be able to ask. */
if (typeof window !== 'undefined') window.__pscEstimateDirty = () => editorDirty

export async function estimateEditor(id) {
  const isNew = id === 'new'
  editorDirty = false
  const params = new URLSearchParams(location.hash.split('?')[1] || '')
  const { contacts } = await api.get('/api/contacts')
  const settings = (await api.get('/api/settings')).settings
  const feeResult = await api.get('/api/fee-presets').catch(() => ({ items: [], unavailable: true }))
  const feePresets = feeResult.items.filter((p) => !p.archived)
  let est = isNew
    ? { contact_id: +params.get('contact') || 0, items: [blankItem()], notes: '' } // never preselect, avoids quoting the wrong customer
    : await api.get(`/api/estimates/${id}`)
  if (isNew) Object.assign(est, takeEstimatePrefill(est)) // the assistant's "prefilled with this" draft, if any
  let items = est.items.length ? est.items : [blankItem()]
  const selectedCustomer = contacts.find(c => c.id === est.contact_id)
  const initialBilling = isNew ? selectedCustomer?.billing_address || '' : est.billing_address || ''
  const initialShipping = isNew ? selectedCustomer?.shipping_address || initialBilling : est.shipping_address || ''
  const upcharges = () => { try { return JSON.parse(settings.size_upcharges) } catch { return {} } }

  setPage(isNew ? 'New estimate' : `Edit ${est.estimate_number}`, `<button class="btn ghost" id="cancel">Cancel</button><button class="btn" id="save">${isNew ? 'Create estimate' : 'Save'}</button>`,
    `<a href="#/estimates">Estimates</a> /`)

  $('#view').innerHTML = `<div class="card" style="max-width:1000px">
    <div class="card-b">
      ${!isNew && ['approved','sent','invoiced'].includes(est.status) ? '<p class="dim">Changing the customer, quoted work, price, tax, notes, turnaround, addresses or terms saves a new draft and expires the previous approval link. Send the new link for approval; earlier approval evidence stays in the history.</p>' : ''}
      <div class="grid2">
        <div class="field"><label>Customer *</label>
          <select class="input" id="contact">
            <option value="" ${!est.contact_id ? 'selected' : ''}>Choose a customer…</option>
            ${contacts.map((c) => `<option value="${c.id}" ${c.id === est.contact_id ? 'selected' : ''}>${esc(c.name)}${c.company ? `, ${esc(c.company)}` : ''}</option>`).join('')}
            <option value="__new">＋ Add a new customer…</option>
          </select>
        </div>
        <div class="field"><label>Tax rate (%)</label><input class="input" id="tax" type="number" step="0.001" value="${esc(est.tax_rate ?? settings.tax_rate)}">
          <div class="dim" id="tax-note" style="font-size:12px;margin-top:4px;display:none">Wholesale account. Sales tax off.</div>
        </div>
      </div>

      <div class="field"><label>Line items</label>
        <div class="items" id="items">
          <div class="ih"><div>Description</div><div>Detail / Decoration</div><div class="num">Qty</div><div class="num">Rate</div><div class="num">Amount</div><div></div></div>
          <div id="rows"></div>
        </div>
        <div class="wrap-row" style="margin-top:9px">
          <button class="btn ghost sm" id="add">+ Garment line</button>
          <button class="btn ghost sm" id="add-fee">+ Fee / setup line</button>
          <button class="btn ghost sm" id="add-disc">− Discount</button>
          <button class="btn ghost sm" id="add-matrix">▦ From a price matrix</button>
          <div class="sp"></div>
          <button class="btn ghost sm" id="read-email">Read from email</button>
          <button class="btn ghost sm" id="quote-calc">Price calculator</button>
        </div>
        ${feeResult.unavailable ? '<p role="status" style="margin-top:8px;color:var(--red)">Saved fees are unavailable. You can still add a custom fee line.</p>' : ''}
        <div class="totbox">
          <div><span>Pieces</span><span id="pcs" class="dim">0</span></div>
          <div><span>Subtotal</span><span id="sub">$0.00</span></div>
          <div><span>Tax</span><span id="taxv">$0.00</span></div>
          <div class="g"><span>Total</span><span id="tot">$0.00</span></div>
        </div>
        <div class="profit-meter" id="margin-guard" role="region" aria-label="Profit meter" hidden></div>
      </div>

      <details style="margin-bottom:18px" ${initialBilling || initialShipping ? 'open' : ''}><summary>Billing and shipping addresses</summary>
        <div class="grid2" style="margin-top:12px">
          <div class="field"><label for="estimate-billing-address">Billing address</label><textarea class="input" id="estimate-billing-address" rows="4" maxlength="600">${esc(initialBilling)}</textarea></div>
          <div class="field"><label for="estimate-shipping-address">Shipping address</label><textarea class="input" id="estimate-shipping-address" rows="4" maxlength="600">${esc(initialShipping)}</textarea></div>
        </div>
        <button class="btn ghost sm" type="button" id="load-customer-addresses">Use customer addresses</button>
        <div class="dim" style="font-size:12px;margin-top:6px">Up to 8 lines each. Saved with this order; changing the customer loads their addresses.</div>
      </details>
      <div class="field"><label for="estimate-terms">Terms (customer sees these)</label>
        <textarea class="input" id="estimate-terms" maxlength="12000">${esc(isNew ? settings.estimate_terms : est.terms_snapshot)}</textarea>
        <p class="dim">Saved with this quote. Changing shop defaults applies to new quotes only.${est.terms_snapshot_source === 'legacy_migration' ? ' This older quote uses the terms configured when snapshot storage was introduced; its original historical terms are unknown.' : ''}</p></div>
      <div class="field"><label>Notes (customer sees these)</label>
        <textarea class="input" id="notes" placeholder="Turnaround, art notes…">${esc(est.notes || '')}</textarea></div>
    </div>
  </div>`

  const up = upcharges()

  /** Which sizes to show for a line: the common run, plus any the line already uses. */
  const sizesFor = (it) => [...new Set([...COMMON_SIZES, ...Object.keys(it.sizes || {}).filter((s) => Number(it.sizes[s]) > 0)])]
    .sort((a, b) => SIZES.indexOf(a) - SIZES.indexOf(b))

  const locationBreakdown = (it, i) => {
    const p = it.decoration_pricing
    if (!p) return ''
    let result, error=''
    try { result=locationPricing(it) } catch(e) { error=e.message }
    return `${error ? `<p role="alert" style="color:var(--red)">${esc(error)}</p>` : ''}
      ${(result?.locations || p.locations).map((l,j)=>`<div class="location-price-row">
        <div><strong>${esc(l.location)}</strong> · ${esc(l.method)}<div class="dim">${esc(l.matrix?.name||'Manual price')} · ${esc(l.matrix?.row||'')} · ${esc(l.matrix?.col||'')}</div></div>
        <span>${money(l.price)} ${l.unit==='flat'?'once':'/ piece'}</span>
        <button type="button" class="btn ghost sm" data-location-edit="${i}" data-location-index="${j}">Edit / reprice</button>
        <button type="button" class="btn ghost sm" data-location-remove="${i}" data-location-index="${j}" aria-label="Remove ${esc(l.location)} decoration">Remove</button>
      </div>`).join('')}
      ${result ? `<p class="dim">${result.qty} garments × ${money(result.perPiece)}${result.flat ? ` + ${money(result.flat)} one-time decoration charges` : ''}. ${p.customer_supplied?'No garment or size charges; tax follows the quote setting.':'Size upcharges and tax are added once.'} Saved matrix prices; use Edit / reprice to load current prices.</p>` : ''}`
  }
  const locationPanel = (it,i) => `<div class="location-pricing" data-location-panel="${i}">
    ${it.decoration_pricing ? `<label>Garment-only selling price / piece <input class="input" style="max-width:130px" type="number" min="0" step="0.01" data-garment-price="${i}" value="${esc(it.decoration_pricing.garment_price)}" ${it.decoration_pricing.customer_supplied?'disabled':''}></label><label><input type="checkbox" data-customer-supplied="${i}" ${it.decoration_pricing.customer_supplied?'checked':''}> Customer supplied (no garment or size charges)</label>` : ''}
    <div data-location-breakdown="${i}">${locationBreakdown(it,i)}</div>
    <button class="btn ghost sm" type="button" data-location-add="${i}">+ Decoration location</button>
    ${!it.decoration_pricing ? '<span class="dim"> Mix screen printing, embroidery, DTF or your own methods on this garment.</span>' : ''}
  </div>`
  const refreshLocation = i => {
    if (!items[i].decoration_pricing) return
    try { Object.assign(items[i],normalizeLocationItem(items[i])) } catch {}
    const panel=$(`[data-location-breakdown="${i}"]`);if(panel) panel.innerHTML=locationBreakdown(items[i],i)
    const rate=$(`.ir[data-i="${i}"] [data-f="unit_price"]`);if(rate) rate.value=items[i].unit_price
  }

  /**
   * A garment line with pieces on it and a $0.00 rate is a line nobody has priced. The guided
   * screen prices from the shop's price book as you type; here the only ways in were "Price
   * calculator", "From a price matrix" and an unlabelled ▦. Offer the same engine by name, on the
   * line, and only while the rate is still empty — a rate somebody typed is never replaced.
   */
  const needsPrice = (it) => !!it.sizes && lineQty(it) > 0 && !(Number(it.unit_price) > 0) && !it.decoration_pricing && !it.matrix
  const szSum = (it, i) => {
    const extra = lineUpcharge(it, up)
    return `${lineQty(it)} pcs${extra ? ` · <span style="color:var(--amber)">+${money(extra)} size upcharges</span>` : ''}${needsPrice(it) ? ` · <button type="button" class="btn secondary sm" data-autoprice="${i}">Price this line</button>` : ''}`
  }
  const autoPrice = async (i, btn) => {
    const it = items[i]
    if (!needsPrice(it)) return
    if (!String(it.description || '').trim()) { toast('Say what the item is first, for example “Gildan 5000 tee, 2 color front”', true); $(`.ir[data-i="${i}"] [data-f="description"]`)?.focus(); return }
    btn.disabled = true; btn.textContent = 'Pricing…'
    try {
      const said = `${lineQty(it)} ${it.description} ${it.detail || ''}`.trim()
      const read = await api.post('/api/ai/intake', { text: said }).catch(() => ({}))
      const sizes = Object.fromEntries(Object.entries(it.sizes).filter(([, n]) => Number(n) > 0))
      const r = await api.post('/api/quick-price', { contact_id: +$('#contact').value || undefined, order: {
        garment: read.garment || it.description, garment_color: read.garment_color || read.color || '', sizes,
        decoration: read.decoration || it.decoration || 'Screen Print',
        locations: Array.isArray(read.locations) && read.locations.length ? read.locations : [{ name: 'Front', colors: 1 }],
        dark_garment: !!read.dark_garment } })
      const priced = r.priced?.items || []
      const main = priced.find((p) => p.sizes) || priced[0]
      if (!main || !(Number(main.unit_price) > 0)) throw new Error('Your price book has no price for this yet. Type a rate, or use the Price calculator.')
      if (!needsPrice(items[i])) return // a rate was typed while this was in flight; theirs wins
      items[i] = { ...items[i], unit_price: main.unit_price, decoration: items[i].decoration || main.decoration || '', detail: items[i].detail || main.detail || '' }
      const extras = priced.filter((p) => p !== main)
      items.splice(i + 1, 0, ...extras)
      markEditorDirty(); draw()
      toast(`Your price book says ${money(main.unit_price)} each${extras.length ? `, plus ${extras.length} setup line${extras.length === 1 ? '' : 's'}` : ''}. Change anything you like.`)
    } catch (e) { toast(e.message, true); btn.disabled = false; btn.textContent = 'Price this line' }
  }

  const rowHtml = (it, i) => {
    const rule = it.fee_rule
    const gridded = !!it.sizes
    const extra = lineUpcharge(it, up)
    const itemUp = lineUpcharges(it, up)
    return `<div class="ir" data-i="${i}">
      <input class="input" data-f="description" aria-label="Description, line ${i + 1}" value="${esc(it.description)}" placeholder="${gridded ? 'Gildan 5000 Tee, 2 color front' : 'Screen setup, 3 screens'}">
      <input class="input" data-f="detail" aria-label="Detail or decoration, line ${i + 1}" value="${esc(it.decoration_pricing ? it.decoration_pricing.notes || '' : it.detail || '')}" placeholder="${gridded ? 'Black, 2 colors front' : 'One-time charge'}">
      ${gridded
        ? `<div class="qtycell" title="Set by the size grid">${lineQty(it)}<span class="dim" style="font-size:10px"> pcs</span></div>`
        : `<div class="qty-wrap"><input class="input num" data-f="qty" ${rule ? 'readonly' : ''} type="number" min="0" aria-label="Quantity, line ${i + 1}" value="${esc(it.qty)}"></div>`}
      <div class="rate-cell">
        <input class="input num" data-f="unit_price" ${rule ? 'readonly' : ''} ${it.decoration_pricing ? 'readonly title="Combined garment and location rate. Edit the garment rate or each location below."' : ''} type="number"${gridded ? ' min="0"' : ''} step="0.01" aria-label="Rate, line ${i + 1}" value="${esc(it.unit_price)}">
        <button class="mx-btn" ${rule || it.decoration_pricing ? 'disabled' : ''} data-mx="${i}" type="button" title="${it.matrix ? `Priced from ${esc(it.matrix.name)}: ${esc(it.matrix.row)} × ${esc(it.matrix.col)}. Click to change.` : 'Price this line from one of your price matrices'}" aria-label="Price from a matrix">▦</button>
      </div>
      <div class="amt">${displayLineAmount(it, up)}</div>
      <button class="del" data-del="${i}" title="Remove line" aria-label="Remove line ${i + 1}">&times;</button>
    </div>
    ${rule ? `<div style="display:flex;align-items:center;flex-wrap:wrap;gap:8px;padding:10px 12px;background:var(--surface);border-bottom:1px solid var(--line)">
      <strong>${esc(rule.rate)}% of sized items</strong>
      <select class="input" style="width:auto" aria-label="Fee base, line ${i+1}" data-fee-base="${i}">
        <option value="gross">Before discounts</option><option value="net" ${rule.after_discounts ? 'selected' : ''}>After discounts</option>
      </select>
      <span class="dim" data-fee-summary="${i}" aria-live="polite"></span>
      <button type="button" class="btn ghost sm" data-fee-fixed="${i}">Use fixed amount</button>
    </div>` : ''}
    ${gridded ? `<div class="sizegrid" data-sg="${i}">
      ${sizesFor(it).map((s) => `<label class="sz ${Number(it.sizes[s]) > 0 ? 'on' : ''}">
        <span>${esc(s)}${itemUp[s] ? `<em>+${esc(moneyShort(itemUp[s]))}</em>` : ''}</span>
        <input type="number" min="0" inputmode="numeric" data-size="${esc(s)}" data-i="${i}" value="${esc(it.sizes[s] || '')}" placeholder="0" aria-label="${esc(s)} quantity, line ${i + 1}">
        <i class="sz-stock" data-st="${esc(s)}"></i>
      </label>`).join('')}
      <button class="sz-more" data-more="${i}" title="Add another size" aria-label="Add another size to line ${i + 1}">+</button>
      <div class="sz-sum">${szSum(it, i)}</div>
      <div class="stock-line" data-stockline hidden></div>
    </div>
    ${locationPanel(it,i)}` : ''}`
  }

  const totals = () => {
    let t
    try {
      for (const { index, base, amount, minimumApplied } of pricePercentageFees(items, up)) {
        const it = items[index]
        it.unit_price = amount
        const row = $(`.ir[data-i="${index}"]`)
        row.querySelector('[data-f="unit_price"]').value = amount
        row.querySelector('.amt').textContent = money(amount)
        const minimum = it.fee_rule.minimum
        $(`[data-fee-summary="${index}"]`).textContent = base
          ? money(base) + ' base' + (minimum ? ' · ' + money(minimum) + ' minimum' + (minimumApplied ? ' applied' : '') : '')
          : 'No eligible sized items. No fee charged.'
      }
      t = computeTotals(items, +$('#tax').value || 0, up)
    } catch {
      for(const id of ['sub','taxv','tot']) $('#'+id).textContent='—'
      $('#margin-guard').hidden=true
      return
    }
    $('#pcs').textContent = `${items.reduce((s, i) => s + (i.sizes ? sizeTotal(i.sizes) : 0), 0)} pcs`
    $('#sub').textContent = money(t.subtotal)
    $('#taxv').textContent = money(t.tax)
    $('#tot').textContent = money(t.total)
    marginGuard(t.subtotal)
  }

  /* Live distributor stock under each size box (shared/stock.js). Advisory only: it never blocks a
   * keystroke or a save, and it is asked for after the row is on screen. A line's stock is keyed on
   * what the line SAYS, so an answer that arrives after the description changed is dropped. */
  const stockText = stockLineText
  const showStock = (i) => {
    const it = items[i], grid = $(`.sizegrid[data-sg="${i}"]`)
    if (!it?.sizes || !grid) return
    paintStock(grid, knownStock(stockText(it)), it.sizes)
  }
  const refreshStock = (i, opts = {}) => {
    const it = items[i]
    if (!it?.sizes) return
    const asked = stockText(it)
    fetchStock(asked, opts).then((result) => {
      const now = items[i]
      if (!now?.sizes || stockText(now) !== asked || !$('#rows')?.isConnected) return
      stampSkus(now, result)
      showStock(i)
    })
  }
  const stockTimers = new Map()
  const refreshStockSoon = (i) => { clearTimeout(stockTimers.get(i)); stockTimers.set(i, setTimeout(() => refreshStock(i), 700)) }

  /**
   * Live profit meter: the profit-floor check while you build the quote (Print Life's core idea).
   * Estimates the real cost of the run from the shop's costing settings and shows, on a gauge that
   * stays in view while the line items scroll, whether the quote is Strong / Tight / Losing money
   * against the shop's own target margin — plus the walk-away price that would hit that target.
   * Uses fast client-side estimates; the ROI page and Job costing are authoritative.
   *
   * Three honest non-answers come before any number:
   *   - a method this preview cannot cost (DTF, embroidery, per-location lines) → "Use Job costing";
   *   - a garment line whose blank cost is unknown → name the line, never a margin built on a free
   *     blank (it would read high, which is the dangerous direction);
   *   - nothing priced yet → the meter stays hidden.
   */
  const marginGuard = (revenue) => {
    const g = $('#margin-guard'); if (!g) return
    meterState = null
    const floor = Number(settings.target_margin_pct) || 45
    const unsupported = unsupportedScreenPrintMethods(items)
    if (unsupported.length) {
      paintMeter(g, 'off', floor, null,
        '<span class="pm-pct">—</span><span class="pm-verdict">Screen print only</span>',
        `<div class="pm-label">Profit meter</div><div class="mg-sub">Use Job costing for ${esc(unsupported.join(', '))} labor and machine costs. This quick preview supports screen printing only.</div>`)
      return
    }
    let cost = 0, priced = false, minutes = 0, pieces = 0
    const unknown = []
    for (let n = 0; n < items.length; n++) {
      const it = items[n]
      /* A production line has a size grid. A fee, a flat charge and a DISCOUNT do not.
       *
       * The skip used to be `it.taxable === false`, which catches fee lines because blankFee()
       * sets it — but blankDiscount() sets taxable TRUE, deliberately, so that a discount reduces
       * the tax base. So the shop's own "− Discount" button produced { qty: 1, taxable: true },
       * which fell straight into jobCost({ qty: 1, colors: 1, garmentCost: 0 }) and booked press
       * labour and a screen against it: about $58.63 of cost for a line that is a credit.
       *
       * Measured on 24 tees at $12.00 with a $10 discount: the guard went from "Healthy 47.5%" to
       * "⚠ Too thin 24.5% · under your 45% floor". The truthful figure is 45.6% — Healthy, above
       * the floor. 21 points and two thresholds, on the product's headline guardrail, triggered by
       * using the discount button at all.
       *
       * lib/roi.mjs:182 — the authoritative costing this guard's own docstring defers to — tests
       * exactly `if (it.sizes)`, which is why the ROI page always had this right and the editor
       * did not. Two screens must not disagree about the same estimate. */
      // 1.39: lib/roi.mjs also costs a decorated line with a plain piece count ("48 pcs — sizes to
      // come"), so this does too, by the same test. A line with neither a grid nor a decoration —
      // the fee and the discount above — is still skipped.
      const flatProduction = !it.sizes && lineQty(it) > 0 && !!(it.decoration || it.matrix?.name) && !/screen|setup|gang sheet/i.test(it.description || '')
      if (!it.sizes && !flatProduction) continue
      const qty = it.sizes ? sizeTotal(it.sizes) : lineQty(it)
      if (qty <= 0) continue // Sales-tax treatment does not remove production costs.
      priced = true
      pieces += qty
      if (!lineBlankCostKnown(it)) unknown.push(`line ${n + 1}${String(it.description || '').trim() ? ` (“${String(it.description).trim()}”)` : ''}`)
      const colors = guessColors(`${it.description} ${it.detail || ''}`)
      // The line usually KNOWS what its blank costs, and guessing from the description throws that
      // away. The Price Calculator — this editor's own primary door — stamps garment_cost on every
      // line it hands over (quote.js), and quickquote stamps blank_cost, often a live distributor
      // price. Both were being re-derived from text like "Garment — 2/0 Front", which matches
      // nothing in GARMENT_COSTS, so guessGarmentCost returned 0 and the whole blank was free.
      // lib/roi.mjs:184 already prefers the field; this was the one costing screen that did not.
      const run = jobCost({
        qty,
        colors,
        garmentCost: lineBlankCost(it),
        press: settings.press_type || 'auto', shopRate: Number(settings.shop_hourly_rate) || 75,
        utilization: (Number(settings.utilization_pct) || 30) / 100, spoilage: Number(settings.spoilage_pct) || 2,
        screenCost: 8, screens: colors,
      })
      cost += run.total
      minutes += run.minutes
    }
    if (!priced || revenue <= 0) { g.hidden = true; return }
    const m = margin(revenue, cost)
    if (unknown.length) {
      // Labor and screens are real; the blank is not known. Report what IS known as a ceiling.
      paintMeter(g, 'unknown', floor, null,
        '<span class="pm-pct">—</span><span class="pm-verdict">No garment cost</span>',
        `<div class="pm-label">Est. margin unavailable</div>
        <div class="pm-walk">No blank cost for ${esc(unknown.join(', '))}. Name the garment (for example “Gildan 5000”) or add the line with the Price calculator so its blank cost is known.</div>
        <div class="mg-sub">Labor and screens alone come to ~${money(m.cost)}, so this quote keeps at most ${m.margin}% before garments.</div>`)
      return
    }
    const v = marginVerdict(m.margin)
    const below = m.margin < floor
    // Below the shop's own target is never shown in the healthy colour, whatever the generic scale says.
    const tone = below && v.level === 'good' ? 'warn' : v.label === 'Strong' ? 'strong' : v.level
    const walk = priceForMargin(m.cost, floor)
    meterState = { cost: m.cost, floor, walk }
    const perHour = valuePerHour(m.profit, minutes)
    const scalable = items.some((it) => it.sizes && !it.decoration_pricing && sizeTotal(it.sizes) > 0 && Number(it.unit_price) > 0)
    const raised = lastRaise && lastRaise.changes.every((c) => items[c.index] && items[c.index].unit_price === c.to)
    const walkHtml = walk === null
      ? `<div class="pm-walk">Your ${esc(floor)}% target cannot be reached at any price. Set a target under 100% in Settings.</div>`
      : below
        ? `<div class="pm-walk pm-raise"><span><strong>Raise to ${money(walk)}</strong> (${money(walk / pieces)}/pc) to hit your ${esc(floor)}% target.</span>
          ${scalable ? `<button type="button" class="btn sm pm-apply" data-pm-apply title="Scales every garment line's unit price by the same factor. Percentage fees update with garment prices. Flat fees, discounts and size upcharges stay fixed.">Apply ${money(walk)}</button>` : ''}</div>`
        : `<div class="pm-walk">Walk-away price at your ${esc(floor)}% target: <strong>${money(walk)}</strong> (${money(walk / pieces)}/pc)${revenue - walk >= 0.01 ? ` · ${money(revenue - walk)} of room` : ''}.</div>`
    paintMeter(g, tone, floor, m.margin,
      `<span class="pm-pct">${m.margin}%</span><span class="pm-verdict">${below && m.margin >= 0 ? 'Below target' : esc(v.label)}</span>`,
      `<div class="pm-label">Est. margin</div>
      <dl class="pm-stats">
        <div class="pm-stat pm-profit"><dt>Profit</dt><dd>${money(m.profit)}</dd></div>
        <div class="pm-stat"><dt>Cost</dt><dd>${money(m.cost)}</dd></div>
        <div class="pm-stat"><dt>Revenue</dt><dd>${money(m.revenue)}</dd></div>
        ${minutes > 0 ? `<div class="pm-stat"><dt>Profit / press hr</dt><dd>${money0(perHour)}</dd></div>` : ''}
      </dl>
      ${walkHtml}
      ${raised ? '<button type="button" class="btn ghost sm pm-revert" data-pm-revert>Undo price raise</button>' : ''}
      <div class="mg-sub">Estimated ${money(m.profit)} profit on ${money(m.cost)} cost${below ? ` · under your ${esc(floor)}% floor` : ''}. Review actual costs in Job costing.</div>`)
  }
  // What the Apply button acts on: the cost and walk-away price the meter is SHOWING right now.
  let meterState = null
  // The last Apply, kept so it can be put back exactly (and only while nobody has edited since).
  let lastRaise = null

  /* The gauge. -20%…80% across the half circle, which keeps every realistic quote on the dial and
   * a loss visibly left of zero. Colours come from CSS custom properties only (both themes). The
   * SVG is painted once and then only its needle and value arc move, so the change animates. */
  const GAUGE_MIN = -20, GAUGE_MAX = 80
  const gaugeFrac = (pct) => Math.min(1, Math.max(0, (Number(pct) - GAUGE_MIN) / (GAUGE_MAX - GAUGE_MIN)))
  const gaugeXY = (f, r) => [+(100 - r * Math.cos(Math.PI * f)).toFixed(2), +(104 - r * Math.sin(Math.PI * f)).toFixed(2)]
  const gaugeArc = (f1, f2, r) => `M ${gaugeXY(f1, r).join(' ')} A ${r} ${r} 0 0 1 ${gaugeXY(f2, r).join(' ')}`
  const gaugeSvg = (floor) => {
    const bands = [[GAUGE_MIN, 25, 'bad'], [25, 40, 'warn'], [40, 55, 'good'], [55, GAUGE_MAX, 'strong']]
    const ft = gaugeFrac(floor), [x1, y1] = gaugeXY(ft, 62), [x2, y2] = gaugeXY(ft, 92), [lx, ly] = gaugeXY(Math.min(.94, Math.max(.06, ft)), 101)
    return `<svg viewBox="0 0 200 112" aria-hidden="true" focusable="false">
      ${bands.map(([a, b, k]) => `<path class="pm-band b-${k}" d="${gaugeArc(gaugeFrac(a) + .006, gaugeFrac(b) - .006, 86)}"/>`).join('')}
      <path class="pm-track" d="${gaugeArc(0, 1, 72)}"/>
      <path class="pm-value" pathLength="100" d="${gaugeArc(0, 1, 72)}" style="stroke-dashoffset:100"/>
      ${floor < 100 ? `<line class="pm-tick" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/><text class="pm-tick-l" x="${lx}" y="${ly}">${esc(floor)}%</text>` : ''}
      <polygon class="pm-needle" points="100,23 94,9 106,9" style="transform:rotate(-90deg)"/>
    </svg>`
  }
  const paintMeter = (g, tone, floor, pct, readoutHtml, bodyHtml) => {
    g.hidden = false
    g.className = `profit-meter pm-${tone}`
    const svg = g.querySelector?.('.pm-gauge svg'), readout = g.querySelector?.('.pm-readout'), body = g.querySelector?.('.pm-body')
    const fresh = !(svg && readout && body)
    if (fresh) g.innerHTML = `<div class="pm-gauge">${gaugeSvg(floor)}<div class="pm-readout">${readoutHtml}</div></div><div class="pm-body">${bodyHtml}</div>`
    else { readout.innerHTML = readoutHtml; body.innerHTML = bodyHtml }
    const needle = g.querySelector?.('.pm-needle'), arc = g.querySelector?.('.pm-value')
    if (!needle || !arc) return
    const f = pct === null ? 0 : gaugeFrac(pct)
    const move = () => { needle.style.transform = `rotate(${(-90 + 180 * f).toFixed(1)}deg)`; arc.style.strokeDashoffset = String(+(100 - 100 * f).toFixed(2)) }
    // A freshly painted gauge sweeps up from zero; two frames so the start position is committed.
    if (fresh && typeof requestAnimationFrame === 'function') requestAnimationFrame(() => requestAnimationFrame(move))
    else move()
  }
  const draw = () => {
    $('#rows').innerHTML = items.map(rowHtml).join('')
    totals()
    items.forEach((it, i) => { if (it.sizes) { showStock(i); refreshStock(i) } })
  }

  /* Walk-away Apply: one click, never silent. The raise goes through the same draw() → totals() →
   * computeTotals path as a typed price, so subtotal, tax and total stay consistent; the toast says
   * what changed and offers Undo, and the meter keeps an "Undo price raise" button until the shop
   * edits one of those prices by hand. */
  const rowsRoot = $('#rows')
  const revertRaise = () => {
    const plan = lastRaise
    if (!plan || !rowsRoot.isConnected) return
    lastRaise = null
    if (!plan.changes.every((c) => items[c.index] && items[c.index].unit_price === c.to)) {
      draw()
      return toast('Those prices were edited after the raise, so they were left as they are.', true)
    }
    for (const c of plan.changes) items[c.index].unit_price = c.from
    markEditorDirty(); draw()
    toast('Prices put back')
  }
  on($('#margin-guard'), '[data-pm-apply]', () => {
    const s = meterState
    if (!s || !(s.walk > 0)) return
    const plan = raiseWithFees(items, s.walk, up)
    if (!plan) return toast('Add a unit price to a garment line first, then Apply can scale it.', true)
    for (const c of plan.changes) items[c.index].unit_price = c.to
    lastRaise = plan
    markEditorDirty(); draw()
    const lines = plan.changes.length === 1 ? 'the garment price' : `${plan.changes.length} garment prices`
    undoable(`Raised ${lines} ${Math.round((plan.factor - 1) * 1000) / 10}% to hit your ${s.floor}% target`,
      { commit: () => {}, undo: revertRaise, delay: 8000 })
  })
  on($('#margin-guard'), '[data-pm-revert]', revertRaise)

  // Wholesale accounts are tax exempt. Picking one zeroes the rate and says why, so nobody has to
  // remember; it stays editable in case a particular order really is taxable.
  // `userPicked` only: opening a NEW estimate from a wholesale customer's own page preselects the
  // contact without a pick, so the note said "Sales tax off" above a field still holding the
  // shop's 7.75% — and the save always sends that field. Zero it whenever the buyer is exempt and
  // the estimate carries no deliberately-stored rate of its own.
  const syncTaxExempt = (userPicked) => {
    const c = contacts.find((x) => x.id === +$('#contact').value)
    const exempt = !!(c && c.tax_exempt)
    $('#tax-note').style.display = exempt ? '' : 'none'
    if (exempt && (userPicked || est.tax_rate == null)) $('#tax').value = 0
    else if (!exempt && userPicked) $('#tax').value = settings.tax_rate
    totals()
  }
  /** Is the buyer on screen tax exempt right now? Used to mark a deliberate override on save. */
  const buyerIsExempt = () => !!contacts.find((x) => x.id === +$('#contact').value)?.tax_exempt
  const loadCustomerAddresses = () => {
    const c = contacts.find(x => x.id === +$('#contact').value)
    $('#estimate-billing-address').value = c?.billing_address || ''
    $('#estimate-shipping-address').value = c?.shipping_address || c?.billing_address || ''
    markEditorDirty()
  }
  $('#load-customer-addresses').onclick = loadCustomerAddresses
  // Quote-first onboarding: a brand-new shop's first move is often a quote, before any customer
  // exists. Rather than bounce them to Customers and lose the estimate, add one inline right here.
  const addCustomerInline = () => {
    const prev = est.contact_id ? String(est.contact_id) : ''
    $('#contact').value = prev // don't leave the "+ Add…" row selected while the dialog is open
    syncTaxExempt(false)
    modal({
      title: 'New customer',
      body: `<div class="field"><label>Name *</label><input class="input" id="nc-name" placeholder="Jamie Rivera"></div>
        <div class="grid2"><div class="field"><label>Company</label><input class="input" id="nc-company" placeholder="Lakeside High School"></div>
        <div class="field"><label>Email</label><input class="input" id="nc-email" type="email" placeholder="jamie@example.com"></div></div>
        <div class="dim" id="nc-err" role="alert" style="color:var(--red);font-size:12px;display:none;margin-top:6px"></div>`,
      footer: `<button class="btn ghost" data-close>Cancel</button><button class="btn" id="nc-save">Create &amp; use</button>`,
      onMount: (bg) => {
        // role="alert" on the div gets it read out; aria-invalid + aria-describedby tie it to the
        // field, so a screen reader that lands on the input hears WHY it was refused. There was no
        // aria-invalid or aria-describedby anywhere in public/ before this.
        const err = (m, field = '#nc-name') => {
          const e = $('#nc-err', bg); e.textContent = m; e.style.display = ''
          const f = $(field, bg)
          if (f) { f.setAttribute('aria-invalid', 'true'); f.setAttribute('aria-describedby', 'nc-err'); f.focus() }
        }
        // A second click while the request is pending otherwise creates a second customer.
        onceClick($('#nc-save', bg), 'Creating…', async () => {
          $('#nc-name', bg).removeAttribute('aria-invalid')
          const name = $('#nc-name', bg).value.trim()
          if (!name) return err('A customer name is required.')
          try {
            const c = await api.post('/api/contacts', { name, company: $('#nc-company', bg).value.trim(), email: $('#nc-email', bg).value.trim() })
            contacts.push(c)
            const opt = document.createElement('option')
            opt.value = String(c.id); opt.textContent = c.name + (c.company ? `, ${c.company}` : '')
            const sel = $('#contact'); sel.insertBefore(opt, sel.querySelector('option[value="__new"]'))
            sel.value = String(c.id); est.contact_id = c.id
            markEditorDirty() // the new customer is saved; choosing them on this quote is not
            closeModal(); syncTaxExempt(true); loadCustomerAddresses(); toast(`Added ${c.name}`)
          } catch (e) { err(e.message || 'Could not create the customer. Try again.') }
        })
      },
    })
  }
  $('#contact').addEventListener('change', () => { if ($('#contact').value === '__new') addCustomerInline(); else { syncTaxExempt(true); loadCustomerAddresses() } })
  syncTaxExempt(false)

  // Text/price edits patch in place, since redrawing would blur the field mid-type.
  on($('#rows'), '[data-f]', (e, t) => {
    const i = +t.closest('[data-i]').dataset.i
    const f = t.dataset.f
    if(f==='detail' && items[i].decoration_pricing) items[i].decoration_pricing.notes=t.value
    else items[i][f] = f === 'qty' || f === 'unit_price' ? +t.value : t.value
    refreshLocation(i)
    t.closest('.ir').querySelector('.amt').textContent = displayLineAmount(items[i], up)
    if (f === 'unit_price' && items[i].sizes) { const sum = $(`.sizegrid[data-sg="${i}"] .sz-sum`); if (sum) sum.innerHTML = szSum(items[i], i) }
    if ((f === 'description' || f === 'detail') && items[i].sizes) refreshStockSoon(i)
    totals()
  }, 'input')
  on($('#rows'), '[data-stock-refresh]', (e, t) => { e.preventDefault(); const sg = t.closest('.sizegrid'); if (sg) refreshStock(+sg.dataset.sg, { refresh: true }) })

  on($('#rows'), '[data-size]', (_e, t) => {
    const i = +t.dataset.i
    const n = Math.max(0, Math.trunc(+t.value) || 0) // whole pieces, as the server stores them
    items[i].sizes = { ...items[i].sizes, [t.dataset.size]: n }
    refreshLocation(i)
    t.closest('.sz').classList.toggle('on', n > 0)
    const row = $(`.ir[data-i="${i}"]`)
    row.querySelector('.qtycell').innerHTML = `${lineQty(items[i])}<span class="dim" style="font-size:10px"> pcs</span>`
    row.querySelector('.amt').textContent = displayLineAmount(items[i], up)
    const extra = lineUpcharge(items[i], up)
    t.closest('.sizegrid').querySelector('.sz-sum').innerHTML = szSum(items[i], i)
    { const known = knownStock(stockText(items[i])); if (known) stampSkus(items[i], known) } // a new size gets its SKU from the answer already in hand
    showStock(i) // re-flag sizes that now exceed stock
    totals()
  }, 'input')

  on($('#rows'), '[data-autoprice]', (_e, t) => autoPrice(+t.dataset.autoprice, t))

  on($('#rows'), '[data-more]', (_e, t) => {
    const i = +t.dataset.more
    const shown = sizesFor(items[i])
    const next = SIZES.find((s) => !shown.includes(s))
    if (!next) return toast('Every size is already on this line')
    items[i].sizes = { ...items[i].sizes, [next]: 0 }
    markEditorDirty()
    draw()
  })

  on($('#rows'), '[data-del]', (_e, t) => {
    items.splice(+t.dataset.del, 1)
    if (!items.length) items.push(blankItem())
    markEditorDirty()
    draw()
  })

  const editLocation = (i,j) => {
    const target=items[i], current=target.decoration_pricing?.locations[j], rowRoot=$('#rows')
    const qty=lineQty(target)
    if(!qty) return toast('Enter the garment quantities first.',true)
    modal({title:current?'Edit decoration location':'Add decoration location',body:`
      <div class="field"><label for="location-name">Location</label><input class="input" id="location-name" maxlength="120" value="${esc(current?.location||'')}" placeholder="Left sleeve, front, back…"></div>
      ${!target.decoration_pricing?`<div class="field"><label for="location-garment">Garment-only selling price / piece</label><input class="input" id="location-garment" type="number" min="0" step="0.01" placeholder="Required — 0 for customer-supplied garments"><p class="dim">Enter only the garment charge. This replaces the current ${money(target.unit_price)} all-in rate; each decoration is added separately. Use decoration-only matrices.</p><label><input type="checkbox" id="location-supplied"> Customer supplied (no garment or size charges)</label></div>`:''}
      <p class="dim">Next, choose any method's matrix and its stitch count, colors, size or other column. This location applies to all ${qty} pieces on the line. Split garments into separate lines when their decorations differ.</p>`,
      footer:'<button class="btn ghost" data-close>Cancel</button><button class="btn" id="location-next">Choose matrix</button>',
      onMount:bg=>{
        const supplied=$('#location-supplied',bg)
        if(supplied) supplied.onchange=()=>{const f=$('#location-garment',bg);f.disabled=supplied.checked;f.value=supplied.checked?'0':''}
        $('#location-next',bg).onclick=()=>{
        const location=$('#location-name',bg).value.trim()
        const baseField=$('#location-garment',bg),base=baseField?Number(baseField.value):target.decoration_pricing.garment_price
        if(!location || (baseField&&!baseField.value.trim()) || !Number.isFinite(base)||base<0) return toast('Enter a location and a garment-only price (0 is allowed).',true)
        closeModal()
        matrixPickerModal({qty,lockQty:true,onPick:pick=>{
          if(!rowRoot.isConnected || $('#rows')!==rowRoot || !items.includes(target)) return
          const p=target.decoration_pricing||{version:1,customer_supplied:supplied?.checked===true,garment_price:base,notes:target.detail||'',locations:[]}
          const locations=[...p.locations], next=pickedLocation(pick,location)
          if(current)locations[j]=next;else locations.push(next)
          try { Object.assign(target,normalizeLocationItem({...target,decoration_pricing:{...p,locations}})) }
          catch(e){return toast(e.message,true)}
          delete target.matrix
          markEditorDirty();draw()
        }})
      }}
    })
  }
  on($('#rows'),'[data-location-add]',(_e,t)=>editLocation(+t.dataset.locationAdd))
  on($('#rows'),'[data-location-edit]',(_e,t)=>editLocation(+t.dataset.locationEdit,+t.dataset.locationIndex))
  on($('#rows'),'[data-location-remove]',(_e,t)=>{
    const i=+t.dataset.locationRemove,p=items[i].decoration_pricing
    p.locations.splice(+t.dataset.locationIndex,1)
    if(!p.locations.length){items[i].unit_price=p.garment_price;items[i].detail=p.notes||'';items[i].decoration='Undecorated';delete items[i].decoration_pricing}
    else refreshLocation(i)
    markEditorDirty();draw()
  })
  on($('#rows'),'[data-customer-supplied]',(_e,t)=>{
    const i=+t.dataset.customerSupplied,p=items[i].decoration_pricing;p.customer_supplied=t.checked;if(t.checked)p.garment_price=0
    refreshLocation(i);markEditorDirty();draw()
  },'change')
  on($('#rows'),'[data-garment-price]',(_e,t)=>{
    const i=+t.dataset.garmentPrice;items[i].decoration_pricing.garment_price=t.value===''?NaN:Number(t.value)
    refreshLocation(i);$(`.ir[data-i="${i}"] .amt`).textContent=displayLineAmount(items[i],up);totals()
  },'input')

  /**
   * Price a line from one of the shop's own matrices. Every line can use a DIFFERENT matrix, which
   * is what makes a mixed quote work: screen printing on the tees, embroidery on the caps, and the
   * shop's mug sheet for the giveaway mugs, all on one estimate.
   *
   * `i` names an existing line to fill in; omit it to add a new line. The matrix, row and column
   * are stored on the item so the quote can say where the number came from — and so a shop can
   * find every quote priced off a sheet it later changed.
   */
  const priceFromMatrix = (i) => {
    const target = i === undefined ? null : items[i]
    matrixPickerModal({
      qty: target ? lineQty(target) || Number(target.qty) || 0 : 0,
      onPick: (pick) => {
        if (target) {
          target.unit_price = pick.price
          if (!target.description.trim()) target.description = pick.description
          target.detail = pick.detail
          target.matrix = pick.matrix
          // The decoration field is a screen-printing-era default. A line priced off the shop's own
          // sheet says what it is in the matrix headings; leaving "Screen Print" on a mug line lies.
          target.decoration = pick.matrix.decoration || ''
          // A flat charge is a fee line by definition: it must not multiply by a size grid.
          if (pick.unit === 'flat' && target.sizes) { delete target.sizes; target.qty = 1; target.taxable = false }
        } else {
          /* The picker asks for a quantity, prices on it, and prints "48 pcs = $624.00" — and
           * this branch then dropped it, because blankItem()'s grid is all zeroes. The new line
           * landed at 0 pcs, its Amount cell read $0.00, Pieces / Subtotal / Total did not move,
           * and the 48 the shop had just typed was gone with no message. Two screens disagreeing
           * about the same order by the whole value of the line — and a shop that saves without
           * noticing sends the customer a quote with a $0.00 line on it.
           *
           * quote.js solves the identical problem the identical way (seed the grid, then say
           * so), and a flat charge really is one unit, so only the per-piece branch needs it. */
          const picked = Math.max(0, Math.floor(Number(pick.qty) || 0))
          items.push(pick.unit === 'flat'
            ? { ...blankFee(), description: pick.description, detail: pick.detail, qty: 1, unit_price: pick.price, matrix: pick.matrix }
            : { ...blankItem(), decoration: pick.matrix.decoration || '', description: pick.description, detail: pick.detail,
                sizes: { S: 0, M: picked, L: 0, XL: 0 }, unit_price: pick.price, matrix: pick.matrix })
          markEditorDirty()
          draw()
          return toast(pick.unit === 'flat' || !picked
            ? `Priced from ${pick.matrix.name}`
            : `Priced from ${pick.matrix.name} — now spread the ${picked} pieces across sizes`)
        }
        markEditorDirty()
        draw()
        toast(`Priced from ${pick.matrix.name}`)
      },
    })
  }
  on($('#rows'), '[data-mx]', (_e, t) => priceFromMatrix(+t.dataset.mx))

  on(rowsRoot, '[data-fee-base]', (_e, t) => {
    items[Number(t.dataset.feeBase)].fee_rule.after_discounts = t.value === 'net'
    markEditorDirty()
    totals()
  }, 'change')
  on(rowsRoot, '[data-fee-fixed]', (_e, t) => {
    const i = Number(t.dataset.feeFixed)
    delete items[i].fee_rule
    markEditorDirty()
    draw()
    $(`.ir[data-i="${i}"] [data-f="unit_price"]`).focus()
  })
  const addLine = (mk) => { items.push(mk()); markEditorDirty(); draw(); $$('#rows .ir').pop().querySelector('input').focus() }
  $('#add').onclick = () => addLine(blankItem)
  $('#add-fee').onclick = () => {
    if (!feePresets.length) return addLine(blankFee)
    modal({
      title: 'Add a fee',
      body: `<p class="dim">Choose a saved fee or add a custom amount. You can edit this line before saving.</p>
        <div class="stack" style="margin-top:12px">${feePresets.map((p) => `<button class="btn ghost" type="button" data-pick-fee="${p.id}" style="display:block;text-align:left;white-space:normal;overflow-wrap:anywhere;width:100%;line-height:1.45"><strong>${esc(p.name)}</strong> · ${esc(feeLabel(p, money))}${p.taxable ? ' · taxable' : ''}${p.description ? `<span class="dim" style="display:block;margin-top:3px">${esc(p.description)}</span>` : ''}</button>`).join('')}</div>`,
      footer: '<button class="btn ghost" data-close>Cancel</button><button class="btn" id="fee-custom" type="button">Custom fee</button>',
      onMount: (bg) => {
        on(bg, '[data-pick-fee]', (_e, button) => {
          const preset = feePresets.find((p) => p.id === Number(button.dataset.pickFee))
          if (!preset) return
          closeModal(); addLine(() => feeLineSnapshot(preset))
        })
        $('#fee-custom', bg).onclick = () => { closeModal(); addLine(blankFee) }
      },
    })
  }
  $('#add-disc').onclick = () => addLine(blankDiscount)
  $('#add-matrix').onclick = () => priceFromMatrix()
  // The rush tier belongs to the DOCUMENT, not to a line: it is what the floor is promised, and
  // estimates.rush_days is what jobScheduleFromEstimate reads at convert. The calculator charges
  // for it per piece; this is where the days it charged for stop being thrown away.
  let rushDays = Math.max(0, Number(est.rush_days) || 0)
  $('#quote-calc').onclick = () => quoteModal(settings, (line) => {
    if (line.rush_days) rushDays = Math.max(rushDays, Number(line.rush_days) || 0)
    delete line.rush_days
    items.push(line); markEditorDirty(); draw()
  })
  $('#read-email').onclick = () => intakeModal((line, parsed) => {
    // First read replaces the empty starter row rather than sitting under it.
    if (items.length === 1 && !items[0].description && !items[0].unit_price) items = []
    items.push(line)
    if (parsed?.notes && !$('#notes').value) $('#notes').value = parsed.notes
    markEditorDirty()
    draw()
  })
  $('#tax').oninput = totals
  $('#cancel').onclick = () => go(isNew ? '/estimates' : `/estimates/${id}`)
  $('#save').onclick = async () => {
    try {
      items = items.map(normalizeLocationItem)
      for (const { index, amount } of pricePercentageFees(items, up)) {
        if (items[index].unit_price !== amount) {
          totals()
          return toast('Review the updated fee before saving.', true)
        }
      }
    } catch (e) { return toast(e.message, true) }
    const payload = {
      contact_id: +$('#contact').value,
      items: items.filter((i) => i.description.trim() || i.unit_price),
      notes: $('#notes').value,
      terms_snapshot: $('#estimate-terms').value,
      billing_address: $('#estimate-billing-address').value,
      shipping_address: $('#estimate-shipping-address').value,
      tax_rate: +$('#tax').value,
      // The server refuses to tax an exempt buyer unless told the shop meant it. Typing a rate
      // ON an exempt customer is the shop saying so; carrying the default is not.
      tax_exempt_override: buyerIsExempt() && +$('#tax').value > 0,
      rush_days: rushDays,
    }
    if (!isNew) payload.edit_revision = est.edit_revision || 0 // refuse to overwrite a teammate's newer save
    if (!payload.contact_id) return toast('Choose a customer for this estimate first', true)
    if (!payload.items.length) return toast('Add at least one line item', true)
    // Saving a NEW estimate is a create: two clicks made two estimates, with two estimate numbers,
    // and the shop then has to work out which one the customer was sent.
    const btn = $('#save'); btn.disabled = true; btn.textContent = 'Saving…'
    try {
      const saved = isNew ? await api.post('/api/estimates', payload) : await api.put(`/api/estimates/${id}`, payload)
      editorDirty = false // it is on the server now; leaving must not ask
      toast(isNew ? `Estimate ${saved.estimate_number} created` : saved.quote_revised ? 'Saved as draft. Send the new link for approval.' : 'Estimate saved')
      go(`/estimates/${saved.id}`)
    } catch (e) {
      btn.disabled = false; btn.textContent = isNew ? 'Create estimate' : 'Save'
      // A teammate saved this quote first. Nothing of theirs was overwritten; offer the reload
      // rather than leaving a sentence and a Save button that can only fail again.
      if (e.data?.code === 'estimate_edited_elsewhere')
        return confirmModal('Someone else saved this quote', 'A teammate saved changes while you had it open, so yours were not saved. Reload to see theirs, then make your changes again. Tip: copy anything long you typed before reloading.',
          () => { editorDirty = false; location.reload() }, 'Reload the quote')
      toast(e.message, true)
    }
  }

  // Every typed character in the editor — customer, tax rate, description, detail, qty, rate,
  // every size box, the notes block. Delegated on #view so a redraw of #rows cannot lose it, and
  // through onOnce because #view is repainted and never replaced.
  onOnce($('#view'), 'input, select, textarea', markEditorDirty, 'input')
  onOnce($('#view'), 'input, select, textarea', markEditorDirty, 'change')

  // The paths the app DOES control: Cancel, a sidebar click, `g e`, the browser's Back button.
  // All of them are a hash change, and app.js routes every hash change through this.
  guardLeave((to) => {
    if (!editorDirty) return true
    confirmModal('Leave without saving?',
      isNew
        ? 'This quote has never been saved. Leaving now discards it.'
        : 'The changes you made to this quote are only in this browser. Leaving now discards them.',
      () => { editorDirty = false; go(to) }, 'Discard changes')
    return false
  })

  draw()
}

// The paths the app does NOT control: tab close, reload, navigating off the origin entirely.
// Bound once, and it only speaks while the estimate editor is actually the screen on show.
if (typeof window !== 'undefined' && !window.__pscEstimateGuard) {
  window.__pscEstimateGuard = true
  window.addEventListener('beforeunload', (e) => {
    if (!editorDirty || !document.getElementById('rows')) return
    e.preventDefault(); e.returnValue = ''
  })
}

/* ---------- detail ---------- */

/** Status → how the mockup row reads to the shop. */
const MOCKUP_PILL = {
  draft: ['gray', 'not sent'], sent: ['amber', 'waiting on customer'],
  approved: ['green', 'approved'], rejected: ['red', 'changes requested'],
}

/**
 * Artwork / mockup approval on the quote. Lite has no job board, so this is where a shop attaches
 * what the customer is going to see printed, sends it for a written approval, and gets the answer
 * on the record before burning a screen.
 */
function mockupCard(mockups) {
  const row = (m) => {
    const [tone, label] = MOCKUP_PILL[m.status] || ['gray', m.status]
    const img = (m.mime || '').startsWith('image/')
    return `<div class="mk" data-mk="${m.id}">
      <div class="mk-thumb">${img ? `<img src="${esc(m.url)}" alt="">` : '<span>▤</span>'}</div>
      <div class="mk-body">
        <div class="row" style="gap:7px;align-items:center">
          <strong style="font-size:13px">v${m.version}</strong><span class="pill ${tone}">${esc(label)}</span>
        </div>
        <div class="dim" style="font-size:11.5px;margin-top:3px">${esc(m.original_name || '')}</div>
        ${m.notes && m.status === 'rejected' ? `<div class="mk-note">"${esc(m.notes)}"</div>` : ''}
        ${m.decided_by && m.decided_at ? `<div class="dim" style="font-size:11px;margin-top:3px">${esc(m.status)} by ${esc(m.decided_by)} · ${fmtDate(m.decided_at)}</div>` : ''}
      </div>
      <div class="mk-act">
        <button class="btn ghost sm" data-mksend="${m.id}">${m.status === 'draft' ? 'Send for approval' : 'Resend'}</button>
        <button class="btn ghost sm" data-mkcopy="${m.id}" data-url="${esc(m.share_url)}">Copy link</button>
        ${m.status === 'draft' || m.status === 'rejected' ? `<button class="btn ghost sm" data-mkdel="${m.id}" style="color:var(--red)">Delete</button>` : ''}
      </div>
    </div>`
  }
  return `<div class="card"><div class="card-h"><h3>Artwork &amp; Mockups</h3>
      ${mockups.length ? `<span class="pill ${(MOCKUP_PILL[mockups[0].status] || ['gray'])[0]}">${esc((MOCKUP_PILL[mockups[0].status] || ['', mockups[0].status])[1])}</span>` : ''}
      <div class="spacer"></div><button class="btn ghost sm" id="mk-add">+ Add mockup</button></div>
    <div class="card-b">
      <input type="file" id="mk-file" accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml,application/pdf" hidden>
      ${mockups.length
        ? `<div class="mk-list">${mockups.map(row).join('')}</div>`
        : `<p class="dim" style="font-size:12.5px;margin:0;line-height:1.6">Attach the mockup your customer should sign off on. They get a link, they approve or ask for changes in writing, and the answer lands here, so nothing goes to press on a verbal maybe.</p>`}
    </div></div>`
}

export async function estimateDetailView(id) {
  const nav = routeToken()
  const [e, cfg] = await Promise.all([api.get(`/api/estimates/${id}`), api.get('/api/settings')])
  if (!routeIsCurrent(nav)) return
  // 402 = the shop's plan doesn't include artwork approval; treat as "no card" rather than an error.
  const mockups = await api.get(`/api/estimates/${id}/mockups`).catch(() => null)
  const up = (() => { try { return JSON.parse(cfg.settings.size_upcharges) } catch { return {} } })()
  const canConvert = e.status === 'approved' && !e.invoice
  const pieces = e.items.reduce((s, i) => s + (i.sizes ? sizeTotal(i.sizes) : 0), 0)

  // The server's rule for both PUT and DELETE is "has this become an invoice?", and neither route
  // reads e.status at all. Gating these two on `approved` meant that a CUSTOMER clicking the public
  // approval link — which the shop does not control, and which lands on the wrong one of two quotes
  // emailed the same afternoon — removed the only Edit and the only Delete in the product, on a
  // quote with no invoice and no job. Nothing writes an estimate back to 'draft', and Resend
  // deliberately refuses to un-settle one, so the correction the server would have accepted had no
  // button anywhere. `e.invoice` is on the payload already, selected with the same status != 'void'
  // filter both routes use.
  // One filled button per state — the next thing this quote needs — and the occasional actions
  // stay quiet beside it. Five ghost buttons of equal weight said nothing about what to do next.
  const next = e.status === 'draft' ? 'send' : e.status === 'sent' ? 'approve' : canConvert ? 'convert' : ''
  const cls = (id) => (next === id ? 'btn' : 'btn ghost')
  setPage(e.estimate_number, `
    ${!e.invoice ? `<button class="btn ghost" id="edit">Edit</button>` : ''}
    ${e.status === 'draft' || e.status === 'sent' ? `<button class="${cls('send')}" id="send">${e.status === 'sent' ? 'Resend' : 'Send to customer'}</button>` : ''}
    ${e.status === 'sent' ? `<button class="${cls('approve')}" id="approve">Mark approved</button>` : ''}
    ${canConvert ? `<button class="btn" id="convert">${window.__EDITION === 'lite' ? 'Convert to invoice' : 'Convert to invoice + job'}</button>` : ''}
    ${e.invoice ? `<a class="btn ghost" href="#/invoices/${e.invoice.id}">View invoice</a>` : ''}
    ${(e.voided_invoices || []).map((v) => `<a class="btn ghost" href="#/invoices/${v.id}" title="${esc(v.void_reason || 'cancelled')}">${esc(v.invoice_number)} · voided</a>`).join('')}
    <button class="btn ghost" id="dup">Duplicate</button>
    <a class="btn ghost" href="/api/estimates/${id}/pdf" target="_blank">PDF</a>`,
    `<a href="#/estimates">Estimates</a> /`)

  $('#view').innerHTML = `<div class="cols">
    <div class="card">
      <div class="card-h">
        <h3>${esc(e.estimate_number)}</h3>${pill(e.status)}<div class="spacer"></div>
        <a class="dim" href="#/contacts/${e.contact_id}" style="font-size:13px">${esc(e.contact_name || '')} →</a>
      </div>
      <table class="tbl stack doc-lines">
        <thead><tr><th>Description</th><th class="num">Qty</th><th class="num">Rate</th><th class="num">Amount</th></tr></thead>
        <tbody>${e.items.map((i) => {
          const extra = lineUpcharge(i, up)
          return `<tr>
          <td><div style="font-weight:600">${esc(i.description)}</div>
            <div class="dim" style="font-size:12px">${esc([i.detail, i.decoration].filter(Boolean).join(' · '))}</div>
            ${i.sizes ? `<div class="sizetags">${sizeSummary(i.sizes).split(' / ').map((s) => `<span class="tag">${esc(s)}</span>`).join('')}</div>` : ''}</td>
          <td class="num" data-label="Qty">${lineQty(i)}</td><td class="num" data-label="Rate">${money(i.unit_price)}${extra ? `<div class="dim" style="font-size:10.5px">+${money(extra)} sizes</div>` : ''}${
            // Where the number came from — internal provenance, so a shop can trace a price back
            // to the sheet that produced it. Not part of what the customer receives.
            i.matrix ? `<div class="dim" style="font-size:10.5px" title="Priced from your ${esc(i.matrix.name)} matrix">▦ ${esc(i.matrix.name)}</div>` : ''}</td>
          <td class="num" data-label="Amount"><strong>${money(lineAmount(i, up))}</strong></td>
        </tr>`}).join('')}</tbody>
      </table>
      <div class="card-b">
        <div class="totbox" style="margin-top:0">
          ${pieces ? `<div><span>Pieces</span><span>${pieces}</span></div>` : ''}
          <div><span>Subtotal</span><span>${money(e.subtotal)}</span></div>
          <div><span>Tax</span><span>${money(e.tax)}</span></div>
          <div class="g"><span>Total</span><span>${money(e.total)}</span></div>
        </div>
        ${e.billing_address || e.shipping_address ? `<details style="margin-top:16px"><summary>Order addresses</summary><div class="grid2" style="margin-top:10px">${[['Billing address',e.billing_address],['Ship to',e.shipping_address]].map(([label,value]) => `<div><strong>${label}</strong><div style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(value || 'Not set')}</div></div>`).join('')}</div></details>` : ''}
        ${e.notes ? `<div style="margin-top:16px;padding-top:14px;border-top:1px solid var(--line)">
          <div class="dim" style="font-size:10px;text-transform:uppercase;letter-spacing:.6px;margin-bottom:4px">Notes</div>
          <div class="muted" style="font-size:13px;white-space:pre-wrap">${esc(e.notes)}</div></div>` : ''}
      </div>
    </div>

    <div class="stack">
      <div class="card"><div class="card-h"><h3>Status</h3></div><div class="card-b">
        <div class="tl">
          <div class="tl-i"><div class="tx">Created</div><div class="dt">${fmtDate(e.created_at)}</div></div>
          <div class="tl-i ${e.sent_at ? '' : 'gray'}"><div class="tx">${e.sent_at ? 'Sent to customer' : 'Not sent yet'}</div><div class="dt">${e.sent_at ? fmtDate(e.sent_at) : '—'}</div></div>
          <div class="tl-i ${e.approved_at ? '' : 'gray'}"><div class="tx">${e.approved_at ? 'Approved' : 'Awaiting approval'}</div><div class="dt">${e.approved_at ? fmtDate(e.approved_at) : '—'}</div></div>
          <div class="tl-i ${e.invoice ? '' : 'gray'}"><div class="tx">${e.invoice ? `Invoiced — ${esc(e.invoice.invoice_number)}` : 'Not invoiced'}</div><div class="dt">${e.invoice ? fmtDate(e.invoice.created_at) : '—'}</div></div>
        </div>
      </div></div>

      ${e.approval_history?.length ? `<details class="card"><summary class="card-h">Approval history</summary><div class="card-b">${e.approval_history.map(h => `<div style="margin-bottom:12px"><strong>Revision ${h.commercial_revision + 1} · ${money(h.snapshot.total)}</strong><p class="dim">${esc(({staff:'Marked approved by staff',staff_conversion:'Recorded during conversion',customer_link:'Approved using customer link',customer_payment:'Approved by paying online',legacy_record:'Historical approval record'})[h.source] || 'Approval record')}${h.approved_at ? ` · ${fmtDate(h.approved_at)}` : ' · original date unknown'}${h.actor ? ` · ${esc(h.actor)}` : ''}${h.revoked_at ? ` · superseded ${fmtDate(h.revoked_at)}` : ' · current acceptance'}</p><details><summary>Accepted quote details</summary><p>${esc(h.snapshot.contact_name || '')}</p>${h.snapshot.items.map(i => `<p><strong>${esc(i?.description || '')}</strong><br>${esc(i?.detail || '')}<br>${lineQty(i || {})} × ${money(i?.unit_price || 0)}${i?.sizes ? `<br>${esc(sizeSummary(i.sizes))}` : ''}</p>`).join('')}<p>Tax: ${money(h.snapshot.tax)} · Total: ${money(h.snapshot.total)}</p>${h.snapshot.billing_address ? `<p style="white-space:pre-wrap">Bill to:<br>${esc(h.snapshot.billing_address)}</p>` : ''}${h.snapshot.shipping_address ? `<p style="white-space:pre-wrap">Ship to:<br>${esc(h.snapshot.shipping_address)}</p>` : ''}${h.snapshot.notes ? `<p style="white-space:pre-wrap">${esc(h.snapshot.notes)}</p>` : ''}<p style="white-space:pre-wrap">${esc(h.snapshot.terms_snapshot)}</p>${h.snapshot.terms_snapshot_source === 'legacy_migration' ? '<p class="dim">Original historical terms are unknown. These terms were frozen from shop settings when snapshot storage was introduced.</p>' : ''}</details></div>`).join('')}</div></details>` : ''}
      ${mockups ? mockupCard(mockups) : ''}

      <div class="card"><div class="card-h"><h3>Customer Link</h3></div><div class="card-b">
        <p class="dim" style="font-size:12.5px;margin-bottom:9px">Customers approve here. No login, no account.</p>
        <div class="copy" id="share" aria-label="Copy the customer approval link">${esc(location.origin + e.share_url)}</div>
        <div class="row" style="margin-top:10px">
          <a class="btn ghost sm" href="${esc(e.share_url)}" target="_blank">Open customer view</a>
          ${!e.invoice ? `<button class="btn danger sm" id="del">Delete</button>` : ''}
        </div>
      </div></div>
    </div>
  </div>`

  $('#share').onclick = () => copyText(location.origin + e.share_url, 'Link copied')

  // Mockups. Bound to the card this render created, not #view, so revisiting can't stack handlers.
  if (mockups) {
    $('#mk-add').onclick = () => $('#mk-file').click()
    $('#mk-file').onchange = async () => {
      const file = $('#mk-file').files[0]
      if (!file) return
      const btn = $('#mk-add'); btn.disabled = true; btn.textContent = 'Uploading…'
      try {
        const fd = new FormData(); fd.append('file', file)
        const r = await fetch(`/api/estimates/${id}/mockups`, { method: 'POST', body: fd })
        const d = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(d.error || 'Upload failed')
        toast(`Mockup v${d.version} added`)
        estimateDetailView(id)
      } catch (ex) { toast(ex.message, true); btn.disabled = false; btn.textContent = '+ Add mockup' }
    }
    const list = $('.mk-list', $('#view'))
    if (list) {
      on(list, '[data-mksend]', async (_ev, t) => {
        t.disabled = true; t.textContent = 'Sending…'
        try {
          const r = await api.post(`/api/mockups/${t.dataset.mksend}/send`, {})
          toast(r.email_live && r.emailed_to ? `Sent to ${r.emailed_to}` : 'Marked sent. Copy the link and send it yourself')
          estimateDetailView(id)
        } catch (ex) { toast(ex.message, true); t.disabled = false; t.textContent = 'Send for approval' }
      })
      on(list, '[data-mkcopy]', (_ev, t) => copyText(location.origin + t.dataset.url, 'Approval link copied'))
      on(list, '[data-mkdel]', (_ev, t) => confirmModal('Delete this mockup?', 'The customer will no longer be able to open its approval link.', async () => {
        try { await api.del(`/api/mockups/${t.dataset.mkdel}`); toast('Deleted'); estimateDetailView(id) }
        catch (ex) { toast(ex.message, true) }
      }, 'Delete'))
    }
  }
  $('#edit')?.addEventListener('click', () => go(`/estimates/${id}/edit`))
  $('#view').insertAdjacentHTML('beforeend',recipientsPanel(e,'estimate',!e.invoice && window.__me?.can_manage!==false))
  bindRecipientEditor(e,'estimate',()=>estimateDetailView(id))
  onceClick($('#send'), 'Sending…', async () => {
    const r = await api.post(`/api/estimates/${id}/send`,{recipient_revision:e.recipient_revision})
    // Tell the truth: with no email connected, nothing was sent, so the shop hands over the link.
    toast(r.email_live && r.emailed_to ? `Emailed to ${r.emailed_to}` : 'Marked sent. No email connected yet, copy the customer link to send it')
    estimateDetailView(id)
  })
  $('#approve')?.addEventListener('click', async () => {
    try {
      await api.post(`/api/estimates/${id}/approve`, { commercial_revision: e.commercial_revision })
      toast('Marked approved')
      estimateDetailView(id)
    } catch (error) { toast(error.message, true) }
  })
  $('#convert')?.addEventListener('click', () => convertModal(e))
  $('#dup')?.addEventListener('click', () => duplicateEstimateModal(e, $('#dup')))
  // Duplicate has always handled failures; Delete needs the same protection. Now that Delete is offered
  // on a quote that may carry a job, the active-job 409 is a message the shop has to READ — without
  // a catch it throws uncaught inside confirmModal and the dialog just sits there.
  $('#del')?.addEventListener('click', () => confirmModal('Delete estimate?', `${e.estimate_number} will be permanently removed.`, async () => {
    try {
      await api.del(`/api/estimates/${id}`)
      toast('Estimate deleted')
      go('/estimates')
    } catch (ex) { toast(ex.message, true) }
  }))
}

function convertModal(e) {
  // Invoice payment terms are separate from the production promise.
  // Lite has no production floor. The server still opens a job row (it links the records together),
  // but the shop must never be told about it or — worse — navigated onto the Job Board, which is not
  // in this edition's nav at all. That dead end was the single most jarring thing in the lite flow.
  const lite = window.__EDITION === 'lite'
  modal({
    title: lite ? 'Convert to invoice' : 'Convert to invoice + job',
    body: `<p class="muted" style="margin-bottom:15px;line-height:1.6">${lite
        ? `This creates an invoice for <strong>${money(e.total)}</strong> linked to this estimate, ready to send and take payment on.`
        : `This creates invoice for <strong>${money(e.total)}</strong>, opens a production job on the board, and links all three together.`}</p>
      <div class="field"><label>${lite ? 'Order name' : 'Job title'}</label><input class="input" name="title" value="${esc(e.items[0]?.description || 'Custom order')}"></div>
      <div class="field"><label for="convert-payment-term">Payment terms</label><select class="input" id="convert-payment-term" name="payment_term">${[
        ['due_on_receipt', 'Due on receipt'], ['net_15', 'Net 15'], ['net_30', 'Net 30'], ['net_45', 'Net 45'],
      ].map(([value, label]) => `<option value="${value}" ${value === (e.customer_payment_term || 'net_15') ? 'selected' : ''}>${label}</option>`).join('')}</select></div>
      <div class="field"><label for="convert-payment-due">Override payment due date (optional)</label><input class="input" id="convert-payment-due" name="payment_due_date" type="date">
        <div class="dim" style="font-size:12px;margin-top:4px">Terms count calendar days from invoice creation. An override sets this invoice’s due date only.</div></div>
      ${lite ? '' : `<div class="field"><label for="convert-production-due">Production due</label><input class="input" id="convert-production-due" name="production_due_date" type="date">
        <div class="dim" style="font-size:12px;margin-top:4px">Leave blank to use this quote’s turnaround${e.rush_days ? ` (${esc(e.rush_days)} business days)` : ' (10 business days)'}. Payment terms do not change when the job must be ready.</div></div>`}`,
    footer: `<button class="btn ghost" data-close>Cancel</button><button class="btn" id="go">${lite ? 'Create invoice' : 'Create invoice + job'}</button>`,
    onMount: (bg) => {
      $('#go', bg).onclick = async () => {
        const btn = $('#go', bg); btn.disabled = true; btn.textContent = 'Creating…'
        try {
          const r = await api.post(`/api/estimates/${e.id}/convert`, { ...formData(bg), commercial_revision: e.commercial_revision })
          closeModal()
          // Autopilot and the Slack quick-quote open the job when they write the quote, so convert
          // adopts it rather than opening a second card for one order. Say which happened.
          toast(lite ? `Created ${r.invoice_number}`
            : r.job_reused ? `Created ${r.invoice_number} — linked to ${r.job_number}, already on the board`
              : `Created ${r.invoice_number} and ${r.job_number}`)
          go(lite ? `/invoices/${r.invoice_id}` : `/jobs/${r.job_id}`)
        } catch (err) { toast(err.message, true); btn.disabled = false; btn.textContent = lite ? 'Create invoice' : 'Create invoice + job' }
      }
    },
  })
}
