import { api, $, esc, money0, setPage, toast, go } from '../core.js'
import { importContacts, importOrders } from './contacts.js'

/**
 * Move in. Drop every file the old system gave you, all at once. Each is recognised from its own
 * headings, previewed by the same importers Settings has always used, and nothing is written until
 * the shop says so. Customers always go first so orders attach to the right people.
 */
const KNOWN = [
  ['skip', /^(deposit id|cardholder name|payment processor)$/, 'a payments export. Paid amounts already come in with your invoices, so it is not needed'],
  ['skip', /^(style number|case price|dozens price)$/, 'a products export. Load it under Products if you want your price list'],
]
export function guessKind(headers) {
  const h = headers.map((x) => String(x).replace(/^\uFEFF/, '').trim().toLowerCase().replace(/_/g, ' '))
  const has = (re) => h.some((x) => re.test(x))
  // An order file names an order and says something about it: an amount, a balance, a count or a status.
  const number = has(/^num$|^(invoice|order|quote|estimate|job|visual|txn|transaction)( ?(#|id|no\.?|num|number))$/), about = has(/total$|^amount( (paid|due|outstanding))?$|balance$|status$|^qty$|quantity$/)
  const lines = has(/^(customer|client|company|bill to)( name)?$/) && has(/^qty$|quantity$/) && has(/total$|price$|^amount$/)
  const shopify = has(/^financial status$/) && has(/^lineitem /), payments = KNOWN[0], products = KNOWN[1]
  if (has(payments[1])) return { kind: 'skip', why: payments[2] }
  if (shopify || (number && about) || lines) return { kind: 'orders' }
  if (has(products[1])) return { kind: 'skip', why: products[2] }
  return { kind: 'contacts' }
}
const firstLine = (text) => { let q = false, out = ''; for (const c of text) { if (c === '"') q = !q; if (!q && (c === '\n' || c === '\r')) break; out += c } return out }
const splitHeads = (line) => { const d = [',', ';', '\t'].map((x) => [line.split(x).length, x]).sort((a, b) => b[0] - a[0])[0][1]; return line.split(d).map((x) => x.replace(/^"|"$/g, '')) }

export async function moveInView() {
  setPage('Bring your data in')
  const files = []
  $('#view').innerHTML = `<div class="mi">
    <div class="tdy-head"><h1>Bring your shop with you</h1><p class="tdy-date">Drop in the files from Printavo or any other system. We work out what each one is.</p></div>
    <label class="st-drop" id="mi-drop" style="display:block;width:100%"><input type="file" id="mi-in" class="sr-only" accept=".csv,text/csv,text/plain" multiple>
      <strong>Drop your CSV files here</strong><p>Customers and invoices, together or one at a time. You see everything before it is saved, and your original files are never changed.</p><span class="btn">Choose files</span></label>
    <div class="mi-files" id="mi-files" aria-live="polite"></div>
    <div class="st-row" id="mi-go-row" style="margin-top:var(--sp-7)" hidden><button class="btn primary big" id="mi-go">Bring it all in</button><span class="dim" id="mi-sum"></span></div>
    <section class="mi-how"><h2>Getting your files out of Printavo</h2><ol>
      <li>In Printavo, open <b>My Account</b>, then <b>Import/Export Data</b>.</li>
      <li>Export <b>Customers</b>, then export <b>Quotes/Invoices</b> for as far back as you want.</li>
      <li>Drop both files above. Paid, part-paid and unpaid invoices keep their real balances.</li></ol>
      <p class="st-note">Artwork, PDFs and message history are not in those files, so download any you want to keep. YoPrint, InkSoft, DecoNetwork, Square and plain spreadsheets work too. If a column is named something unusual, match it by hand: <button class="btn ghost sm" id="mi-c">Customers</button> <button class="btn ghost sm" id="mi-o">Orders</button></p></section></div>`
  $('#mi-c').onclick = () => importContacts(); $('#mi-o').onclick = () => importOrders()
  const drop = $('#mi-drop'), input = $('#mi-in')
  for (const e of ['dragover', 'dragenter']) drop.addEventListener(e, (ev) => { ev.preventDefault(); drop.classList.add('over') })
  drop.addEventListener('dragleave', () => drop.classList.remove('over'))
  drop.addEventListener('drop', (ev) => { ev.preventDefault(); drop.classList.remove('over'); add(ev.dataTransfer.files) })
  input.onchange = () => { const l = [...input.files]; input.value = ''; add(l) }

  const send = (f, preview) => { const fd = new FormData(); fd.append('preview', String(preview)); if (f.kind === 'orders') fd.append('status_policy', 'strict'); fd.append('file', f.file); return api.req('POST', `/api/import/${f.kind}`, fd) }
  async function add(list) {
    for (const file of [...list].slice(0, 10)) {
      const f = { file, state: 'reading' }; files.push(f); draw()
      try {
        const head = splitHeads(firstLine(await file.slice(0, 65536).text()))
        Object.assign(f, guessKind(head))
      } catch (e) { f.state = 'error'; f.error = e.message; draw(); continue }
      if (f.kind === 'skip') { f.state = 'skip'; draw() } else await look(f)
    }
  }
  async function look(f) {
    f.state = 'reading'; draw()
    try {
      f.preview = await send(f, true)
      f.count = f.kind === 'orders' ? f.preview.orders : f.preview.to_import
      f.state = f.preview.blocked ? 'blocked' : f.count ? 'ready' : 'empty'
    } catch (e) { f.state = 'error'; f.error = e.message }
    draw()
  }
  const facts = (list) => `<div class="mi-facts">${list.map(([n, l]) => `<div><b>${esc(n)}</b>${esc(l)}</div>`).join('')}</div>`
  function body(f) {
    if (f.state === 'reading') return '<p class="dim">Reading…</p>'
    if (f.state === 'skip') return `<p class="dim">Looks like ${esc(f.why)}.</p>`
    if (f.state === 'error') return `<p class="bad">${esc(f.error)}</p>`
    if (f.state === 'done') return `<p>${esc(f.result)}</p>`
    const p = f.preview
    if (f.kind === 'contacts') return facts([[p.to_import, 'new customers'], [p.duplicates, 'already here'], [p.skipped, 'need a look']]) + (p.rejected?.length ? `<p class="st-note">Left out: ${p.rejected.slice(0, 3).map((r) => `row ${r.row} (${esc(r.reason)})`).join(', ')}</p>` : '')
    const s = p.payment_states || {}
    return facts([[p.orders, 'orders'], [money0(p.totalValue || 0), 'of history'], [(s.unpaid || 0) + (s.partial || 0), 'still owe you'], [s.quote || 0, 'open quotes']])
      + (p.blocked ? `<p class="bad">${esc(p.blocked_reason)}</p><button class="btn ghost sm" data-map>Match the columns by hand</button>` : '') + (p.warnings?.length ? `<p class="st-note">${p.warnings.length} rows to check. First one: ${esc(p.warnings[0].message)}</p>` : '')
  }
  function draw() {
    if (!$('#mi-files')) return
    $('#mi-files').innerHTML = files.map((f) => `<article class="mi-file"><h3>${esc(f.file.name)}</h3>${f.kind && f.kind !== 'skip' ? `<p class="dim">${f.kind === 'orders' ? 'Orders and invoices' : 'Customers'}</p>` : ''}${body(f)}${['reading', 'done'].includes(f.state) ? '' : `<p class="st-note">Not right? ${['contacts', 'orders'].filter((k) => k !== f.kind).map((k) => `<button type="button" class="btn ghost sm" data-as="${k}" data-i="${files.indexOf(f)}">Read it as ${k === 'orders' ? 'orders' : 'customers'}</button>`).join(' ')}</p>`}</article>`).join('')
    for (const b of document.querySelectorAll('#mi-files [data-map]')) b.onclick = () => importOrders()
    for (const b of document.querySelectorAll('#mi-files [data-as]')) b.onclick = () => { const f = files[+b.dataset.i]; f.kind = b.dataset.as; look(f) }
    const ready = files.filter((f) => f.state === 'ready')
    $('#mi-go-row').hidden = !ready.length
    $('#mi-sum').textContent = ready.length ? `${ready.length} file${ready.length === 1 ? '' : 's'} ready` : ''
  }
  $('#mi-go').onclick = async () => {
    const btn = $('#mi-go'); btn.disabled = true; btn.textContent = 'Bringing it in…'
    const ready = files.filter((f) => f.state === 'ready').sort((a, b) => (a.kind === 'contacts' ? 0 : 1) - (b.kind === 'contacts' ? 0 : 1))
    let ok = 0
    for (const f of ready) {
      try {
        const r = await send(f, false)
        f.result = f.kind === 'contacts' ? `${r.created} customers added.${r.duplicates ? ` ${r.duplicates} were already here.` : ''}` : `${r.imported} orders added.${r.skipped_duplicates ? ` ${r.skipped_duplicates} were already here.` : ''}${r.unpaid_invoices ? ` ${r.unpaid_invoices} with money still owed.` : ''}`
        f.state = 'done'; ok++
      } catch (e) { f.state = 'error'; f.error = e.message }
      draw()
    }
    btn.disabled = false; btn.textContent = 'Bring it all in'
    if (ok) { api.post('/api/onboarding/step', { key: 'import', status: 'done' }).catch(() => {}); toast('Your data is in'); window.dispatchEvent(new Event('psc:settings')) }
    if (ok && ok === ready.length && !document.querySelector('#mi-done')) { $('#mi-files').insertAdjacentHTML('afterend', '<p id="mi-done" style="margin-top:var(--sp-6)"><button class="btn">See your customers</button></p>'); $('#mi-done button').onclick = () => go('/contacts') }
  }
}
