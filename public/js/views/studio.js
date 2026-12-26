import { api, $, $$, esc, setPage, toast, go, guardLeave, confirmModal, money } from '../core.js'
import { readBackground, removeBackground, cleanEdges, artBounds, crop, mainColors, printCheck } from '../shared/artlab.js'
import { pack } from '../shared/packer.js'
import { pngFromBands } from '../shared/pngstream.js'
import { addPngDpi, canvasToPngBlob } from '../shared/dtftrim.js'
import { GARMENTS, CHECK_COLORS, drawPhoto } from '../shared/garments.js'
import { garmentCatalog, garmentSearch } from '../shared/garment-picker.js'

/**
 * Studio: one place for everything that happens to art between "here's our logo" and the press.
 * Drop a file, see what is wrong with it, fix it, see it on the shirt at real size, put it on a
 * roll, save it to the job. It replaces four separate tools, which all still work at their old
 * addresses. Art stays on this device until it is saved to a job.
 */
const MAX_PIXELS = 24e6
const DPI = 300
const catalog = garmentCatalog('/api/garments')
let S = null, tabbing = 0, last = null
const fresh = () => ({ tab: 'art', file: null, original: null, art: null, steps: [], bg: null, colors: [], faint: 0, interior: 0, cleared: false, widthIn: 10,
  garment: 'tee', item: null, colorway: 0, sides: {}, loading: 0, picking: false, measuring: false, color: CHECK_COLORS[1][1], spot: 'front', dx: 0, dy: 0, roll: [], width: 22, gap: 0.25, maxLen: 100, rotate: true, rate: 0, min: 0, job: null, dirty: false, busy: false })
const toCanvas = (img) => { const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d').putImageData(new ImageData(img.data, img.width, img.height), 0, 0); return c }
const r2 = (n) => Math.round(n * 100) / 100
const spotWidth = () => { const p = GARMENTS[S.garment].spots[S.spot]; return r2(Math.min(p.w, p.h ? p.h * S.art.width / S.art.height : p.w)) }
const heightIn = (d = S) => r2(d.widthIn * d.art.height / d.art.width)
const ICON = { ok: 'check', warn: 'alert', stop: 'x' }

export async function studioView() {
  S = fresh()
  const mine = S
  setPage('Studio')
  const jobId = new URLSearchParams(location.hash.split('?')[1] || '').get('job')
  $('#view').innerHTML = `<div class="st"><div>
      <div class="st-tabs" role="tablist" aria-label="Studio">${[['art', 'Artwork'], ['mockup', 'On the garment'], ['roll', 'Print sheet']].map(([k, n]) => `<button type="button" role="tab" id="st-t-${k}" data-tab="${k}" aria-controls="st-stage" aria-selected="${k === 'art'}">${n}</button>`).join('')}</div>
      <div class="st-stage" id="st-stage" role="tabpanel" aria-labelledby="st-t-art"></div></div>
    <aside class="st-side" id="st-side" aria-label="Tools"></aside></div>`
  $('.st').addEventListener('keydown', (e) => { tabbing = e.key === 'Tab' ? (e.shiftKey ? -1 : 1) : 0 }, true)
  $('.st').addEventListener('pointerdown', () => { tabbing = 0 }, true)
  $('.st').addEventListener('focusin', (e) => { last = e.target })
  const tabs = $$('.st-tabs button')
  for (const [i, b] of tabs.entries()) {
    b.onclick = () => { if (S.busy) return; S.tab = b.dataset.tab; draw() }
    b.onkeydown = (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!d) return; e.preventDefault(); const n = tabs[(i + d + tabs.length) % tabs.length]; n.focus(); n.click() }
  }
  guardLeave((to) => { if (S === mine && mine.busy) { toast('Still saving. One moment.'); return false } if (!mine.dirty || S !== mine) return true; confirmModal('Leave the Studio?', 'This art is only on your screen until you save or download it.', () => { mine.dirty = false; go(to) }, 'Leave'); return false })
  draw()
  const [set, board] = await Promise.all([api.get('/api/settings').catch(() => null), api.get('/api/board').catch(() => null)])
  if (S !== mine) return
  const s = set?.settings || {}
  S.width = Number(s.dtf_sheet_width) || 22; S.rate = Number(s.dtf_price_per_inch) || 0; S.min = Number(s.dtf_min_charge) || 0
  S.jobs = (board?.columns || []).flatMap((c) => c.jobs).sort((a, b) => b.id - a.id)
  if (jobId) S.job = S.jobs.find((j) => String(j.id) === jobId) || null
  draw()
}

/* ---------- loading and fixing ---------- */
async function open(file) {
  if (!file || S.busy) return
  const mine = S
  if (/\.(ai|eps|psd|pdf)$/i.test(file.name)) return toast('Export that as a PNG or SVG first. The Studio opens PNG, JPG, WebP and SVG.', true)
  try {
    const isSvg = /svg/.test(file.type) || /\.svg$/i.test(file.name)
    // A linked picture never loads inside an <img>, and would print as the browser's broken icon.
    if (isSvg && /<(?:image|use|feImage)\b[^>]*?(?:xlink:)?href\s*=\s*["'](?!\s*(?:#|data:))/i.test(await file.text())) throw new Error('That SVG links to a picture that is not inside the file. Embed the image, or export it as a PNG.')
    const url = URL.createObjectURL(file), img = new Image()
    await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(new Error('That file would not open. Export it again as a PNG.')); img.src = url })
    let w = img.naturalWidth || 1200, h = img.naturalHeight || 1200
    // Vector art has no pixels of its own, so draw it big enough for a full front at 300 DPI.
    if (isSvg) { const k = 3600 / Math.max(w, h); w = Math.round(w * k); h = Math.round(h * k) }
    // Phone photos run to 48 megapixels. 24 is already far more than a shirt can show.
    if (w * h > MAX_PIXELS) { const k = Math.sqrt(MAX_PIXELS / (w * h)); w = Math.floor(w * k); h = Math.floor(h * k) }
    const c = document.createElement('canvas'); c.width = w; c.height = h
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, w, h); URL.revokeObjectURL(url)
    const d = x.getImageData(0, 0, w, h), art = { width: w, height: h, data: d.data }
    if (S !== mine) return
    if (!artBounds(art)) throw new Error('That file is completely empty.')
    if (S.busy) throw new Error('Wait for the save to finish, then open that file.')
    Object.assign(S, { file, original: art, art, steps: [], interior: 0, cleared: false, sent: null, dirty: true, dx: 0, dy: 0, tab: 'art' })
    S.widthIn = S.originalWidth = Math.min(spotWidth(), 12)
    inspect(); draw()
  } catch (e) { toast(e.message, true) }
}
function inspect() {
  // Once the background is off, art that fills its own box (a square badge) is art, not background.
  S.bg = S.cleared ? { transparent: true, flat: true, color: null } : readBackground(S.art); S.sent = null; S.colors = S.bg.transparent ? mainColors(S.art) : mainColors(S.bg.flat ? removeBackground(S.art, { color: S.bg.color }).image : S.art)
  let faint = 0; const d = S.art.data; for (let i = 3; i < d.length; i += 4) if (d[i] > 0 && d[i] < 40) faint++
  S.faint = faint > S.art.width * S.art.height * 0.0002 ? faint : 0
  S.preview = null; S.thumb = null
}
function apply(name, img, extra = {}) { S.steps.push({ name, art: S.art, interior: S.interior, widthIn: S.widthIn, cleared: S.cleared }); S.art = img; Object.assign(S, extra); S.dirty = true; inspect(); draw() }
function removeBg(holes) {
  const r = removeBackground(S.art, { holes }), b = artBounds(cleanEdges(r.image).image)
  if (!b) return toast('That would remove the whole design, so nothing was changed.', true)
  apply(holes ? 'Background and insides removed' : 'Background removed', r.image, { cleared: true, interior: r.interior > S.art.width * S.art.height * 0.0005 ? r.interior : 0 })
}
function fixAll() {
  let img = S.art, interior = S.interior, cleared = S.cleared || S.bg.transparent; const did = []
  const bg = S.bg
  if (!bg.transparent && !bg.flat) toast('This looks like a photo, so its background was left alone.')
  if (!bg.transparent && bg.flat) { const r = removeBackground(img, { color: bg.color }); if (artBounds(cleanEdges(r.image).image)) { img = r.image; interior = r.interior > img.width * img.height * 0.0005 ? r.interior : 0; cleared = true; did.push('background removed') } }
  const c = cleanEdges(img); if (c.faint) did.push('edges cleaned'); img = c.image
  const b = artBounds(img); let widthIn = S.widthIn
  // Trimming must not make the print bigger: keep the inches each pixel stood for.
  if (b && (b.w < img.width || b.h < img.height)) { widthIn = r2(S.widthIn * b.w / img.width); img = crop(img, b); did.push('empty space trimmed') }
  if (!did.length) return toast(S.bg.transparent ? 'Nothing to fix. This file is already clean.' : 'Nothing was changed. This one needs a person to look at it.')
  apply(`Fixed: ${did.join(', ')}`, img, { interior, widthIn, cleared }); toast(`Fixed: ${did.join(', ')}`)
}
const check = () => printCheck({ widthPx: S.art.width, heightPx: S.art.height, widthIn: S.widthIn, colors: S.colors, garment: S.color, background: S.bg, faint: S.faint, interior: S.interior })
const source = () => (S.preview ||= toCanvas(S.art))

/* ---------- screen ---------- */
function draw() {
  if (!$('#st-stage')) return
  // The tools panel is redrawn after every change. Put the keyboard back where it was.
  // A number box reports its change while focus is already in the air, so remember who had it.
  const f = document.activeElement === document.body && tabbing && last?.isConnected ? last : document.activeElement, key = f?.closest?.('.st') && (f.id ? `#${f.id}` : ['color', 'w', 'q', 'x'].map((k) => f.dataset?.[k] && `[data-${k}="${f.dataset[k]}"]`).find(Boolean))
  // Tab out of a number box fires its change before focus lands, so finish that move after the redraw.
  const all = () => $$('#st-side input, #st-side select, #st-side button:not([disabled]), #st-side a'), next = tabbing && key ? all().indexOf(f) + tabbing : -1
  paintScreen()
  if (next >= 0) { const at = all()[next]; tabbing = 0; setTimeout(() => (at && document.contains(at) ? at : $(key))?.focus({ preventScroll: true })); return }
  if (key && !document.contains(f)) ($(key) || $('#st-side button:not([disabled]), #st-side input'))?.focus({ preventScroll: true })
}
function paintScreen() {
  for (const b of $$('.st-tabs button')) b.setAttribute('aria-selected', String(b.dataset.tab === S.tab))
  const stage = $('#st-stage'); stage.className = 'st-stage'; stage.setAttribute('aria-labelledby', `st-t-${S.tab}`); stage.style.background = ''
  if (S.tab === 'roll') { drawRoll(); return sideRoll() }
  if (!S.art) { dropZone(stage); $('#st-side').innerHTML = `<section class="st-sec"><h3>What happens here</h3><ol style="margin:0;padding-left:18px;display:grid;gap:var(--sp-4);line-height:1.5"><li>We check the file and tell you, in plain words, if it will print.</li><li>One button removes the background, cleans the edges and trims it.</li><li>See it on the garment at its real size.</li><li>Put it on a print sheet, or save it to the job.</li></ol><p class="st-note">Your art stays on this computer until you save it to a job. Your original file is never changed.</p></section>`; return }
  if (S.tab === 'art') { drawArt(stage); sideArt() } else { drawMock(stage); sideMock() }
}
function dropZone(stage) {
  stage.innerHTML = `<label class="st-drop"><input type="file" class="sr-only" id="st-in" accept="image/png,image/jpeg,image/webp,image/svg+xml,.svg"><strong>Drop their artwork here</strong><p>PNG, JPG, WebP or SVG. A phone photo of a logo or a JPG off a website is fine, we will tell you if it is good enough.</p><span class="btn">Choose a file</span></label>`
  $('#st-in').onchange = (e) => open(e.target.files[0]); wireDrop(stage, (f) => open(f[0]))
}
function wireDrop(stage, fn) {
  stage.ondragover = (e) => { e.preventDefault(); stage.querySelector('.st-drop')?.classList.add('over') }
  stage.ondragleave = () => stage.querySelector('.st-drop')?.classList.remove('over')
  stage.ondrop = (e) => { e.preventDefault(); if (e.dataTransfer.files.length) fn([...e.dataTransfer.files]) }
}
function fit(w, h, W, H) { const k = Math.min(W / w, H / h); return [w * k, h * k] }
function drawArt(stage) {
  stage.classList.add('st-check'); if (S.bg.transparent) stage.style.background = S.color; else stage.style.background = ''
  const W = Math.max(280, stage.clientWidth - 48), [w, h] = fit(S.art.width, S.art.height, W, 500), c = document.createElement('canvas'), dpr = Math.min(2, devicePixelRatio || 1)
  c.width = w * dpr; c.height = h * dpr; c.style.width = `${w}px`; c.style.height = `${h}px`; c.setAttribute('role', 'img'); c.setAttribute('aria-label', 'The artwork as it will print')
  const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(source(), 0, 0, c.width, c.height)
  stage.replaceChildren(c); wireDrop(stage, (f) => open(f[0]))
}
const isBack = () => !!GARMENTS[S.garment].spots[S.spot].back
const side = () => S.sides[isBack() ? 'back' : 'front']
const garmentName = () => S.item ? [S.item.brand, S.item.style, S.item.colors?.[S.colorway]?.name].filter(Boolean).join(' ') : ''
/** The proof: the art at its real size on the real garment. With no garment picked, only the art. */
function mockCanvas(W, H) {
  const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d'), at = side()
  if (!at) { x.fillStyle = S.color; x.fillRect(0, 0, W, H); const [w, h] = fit(S.art.width, S.art.height, W * 0.7, H * 0.7); x.imageSmoothingQuality = 'high'; x.drawImage(source(), (W - w) / 2, (H - h) / 2, w, h); return { c, k: 1 } }
  const spot = GARMENTS[S.garment].spots[S.spot], p = drawPhoto(x, at.canvas, at.scale, W, H)
  const w = S.widthIn * p.k, h = heightIn() * p.k; x.imageSmoothingQuality = 'high'
  x.drawImage(source(), p.x + (spot.x + S.dx) * p.k - w / 2, p.y + (spot.y + S.dy) * p.k - h / 2, w, h)
  return { c, ...p }
}
/** Load the side this print goes on, in the chosen color. A slow answer never replaces a newer choice. */
async function loadSide() {
  const mine = S, item = S.item, back = isBack(), key = back ? 'back' : 'front', cw = item?.colors?.[S.colorway]
  if (!cw || S.sides[key]) return draw()
  const turn = ++S.loading; draw()
  let got = null, err = null
  try { got = await catalog.side(item, cw, back) } catch (e) { err = e }
  if (S !== mine || turn !== mine.loading) return
  mine.loading = 0
  if (got) { mine.sides[key] = got; mine.color = got.scale.hex || cw.hex || mine.color }
  else toast(err ? err.message : `The supplier has no photo of the ${back ? 'back' : 'front'} in this color.`, true)
  draw()
}
function pickGarment(item) {
  const first = item.colors?.findIndex((c) => /^black$/i.test(c.name)) ?? 0, asked = String(S.job?.garment || '').toLowerCase()
  const wanted = asked ? item.colors?.map((c, i) => [c.name.toLowerCase(), i]).filter(([n]) => asked.includes(n)).sort((a, b) => b[0].length - a[0].length)[0]?.[1] : undefined
  Object.assign(S, { item, garment: item.type, colorway: wanted ?? Math.max(0, first), sides: item.sides || {}, picking: false, measuring: false, dx: 0, dy: 0, dirty: true })
  if (!GARMENTS[S.garment].spots[S.spot]) S.spot = 'front'
  if (S.art) S.widthIn = spotWidth()
  if (S.sides.front) S.color = S.sides.front.scale.hex || S.color
  loadSide()
}
function setColorway(i) { S.colorway = i; S.sides = {}; S.color = S.item.colors[i].hex || S.color; S.dirty = true; loadSide() }
function drawMock(stage) {
  if (!side()) { stage.innerHTML = `<div class="st-drop" style="cursor:default"><strong>${S.loading ? 'Loading the photo…' : S.item && !S.picking ? 'No photo for this side' : 'Pick a real garment'}</strong><p>${S.loading ? esc(garmentName()) : S.item && !S.picking ? 'Choose another color, or print on the other side.' : 'Search S&amp;S Activewear and SanMar by style number. You get their photos, their colors, and your print at its real size.'}</p></div>`; return }
  const W = Math.max(300, stage.clientWidth), H = Math.min(680, Math.max(380, W * 0.92)), dpr = Math.min(2, devicePixelRatio || 1)
  const m = mockCanvas(W * dpr, H * dpr), { c, k } = m; c.style.width = `${W}px`; c.style.height = `${H}px`; c.style.cursor = S.measuring ? 'crosshair' : 'grab'; c.style.touchAction = 'none'; c.tabIndex = 0
  c.setAttribute('role', 'img'); c.setAttribute('aria-label', S.measuring ? 'Drag a line straight across the body of the garment.' : `Artwork on ${garmentName() || 'the garment'} at real size. Drag it, or use the arrow keys, to move it.`)
  const again = () => c.getContext('2d').drawImage(mockCanvas(c.width, c.height).c, 0, 0)
  c.onpointerdown = (e) => {
    c.setPointerCapture(e.pointerId); const x0 = e.clientX, y0 = e.clientY, dx = S.dx, dy = S.dy, ox = e.offsetX * dpr, oy = e.offsetY * dpr; let raf = 0, len = 0
    c.onpointermove = (v) => {
      if (S.measuring) { again(); len = Math.abs(v.clientX - x0) * dpr; const x = c.getContext('2d'); x.strokeStyle = '#0b63f6'; x.lineWidth = 3 * dpr; x.beginPath(); x.moveTo(ox, oy); x.lineTo(ox + (v.clientX - x0) * dpr, oy); x.stroke(); return }
      S.dx = dx + (v.clientX - x0) * dpr / k; S.dy = dy + (v.clientY - y0) * dpr / k; S.dirty = true; cancelAnimationFrame(raf); raf = requestAnimationFrame(again)
    }
    c.onpointercancel = () => { c.onpointermove = null }
    c.onpointerup = () => { c.onpointermove = null; if (!S.measuring) return; if (len > 40 * dpr) { const at = side().scale; at.ppi = len / m.f / at.width; at.sure = at.listed = true; at.byHand = true } S.measuring = false; draw() }
  }
  c.onkeydown = (e) => { const n = e.shiftKey ? 1 : 0.25, d = { ArrowLeft: [-n, 0], ArrowRight: [n, 0], ArrowUp: [0, -n], ArrowDown: [0, n] }[e.key]; if (!d) return; e.preventDefault(); S.dx += d[0]; S.dy += d[1]; S.dirty = true; again() }
  stage.replaceChildren(c); stage.ondrop = null
}
const verdict = () => { const v = check(); return `<section class="st-sec" aria-live="polite"><div class="st-verdict ${v.level}">${v.label}</div><ul class="st-lines">${v.lines.map((l) => `<li class="${l.level}"><svg viewBox="0 0 16 16" aria-hidden="true"><use href="#i-${ICON[l.level]}"></use></svg><span>${esc(l.text)}</span></li>`).join('')}</ul></section>` }
const sizeBox = () => `<div class="st-two"><div class="field"><label for="st-w">Print width (in)</label><input class="input" id="st-w" type="number" min="0.5" max="60" step="0.25" value="${S.widthIn}"></div><div class="field"><label for="st-h">Height (in)</label><input class="input" id="st-h" type="number" min="0.5" max="100" step="0.25" value="${heightIn()}"></div></div>`
const swatches = () => S.item?.colors
  ? `<p class="st-note" style="margin:0 0 var(--sp-4)">${esc(S.item.colors[S.colorway].name)}, one of ${S.item.colors.length} color${S.item.colors.length === 1 ? '' : 's'}</p><div class="st-row st-colors" role="group" aria-label="Garment color">${S.item.colors.map((c, i) => `<button type="button" class="st-sw" style="${c.hex ? `background:${c.hex}` : c.swatch ? `background:center/cover url('${esc(catalog.src(c.swatch))}')` : ''}" data-color="${i}" title="${esc(c.name)}" aria-label="${esc(c.name)}" aria-pressed="${i === S.colorway}"></button>`).join('')}</div>`
  : S.item ? '' : `<div class="st-row" role="group" aria-label="Shirt color to check against">${CHECK_COLORS.map(([n, c]) => `<button type="button" class="st-sw" style="background:${c}" data-color="${c}" title="${n}" aria-label="${n}" aria-pressed="${c === S.color}"></button>`).join('')}<label class="btn ghost sm">Other<input type="color" class="sr-only" id="st-color" value="${S.color}"></label></div>`
function wireSize() {
  $('#st-w').onchange = (e) => { S.widthIn = Math.min(60, Math.max(0.5, Number(e.target.value) || S.widthIn)); S.dirty = true; draw() }
  $('#st-h').onchange = (e) => { const h = Math.min(100, Math.max(0.5, Number(e.target.value) || heightIn())); S.widthIn = r2(h * S.art.width / S.art.height); S.dirty = true; draw() }
  for (const b of $$('.st-sw')) b.onclick = () => { if (S.item?.colors) setColorway(+b.dataset.color); else { S.color = b.dataset.color; draw() } }
  if ($('#st-color')) $('#st-color').onchange = (e) => { S.color = e.target.value; draw() }
}
function saveBox() {
  const opts = (S.jobs || []).slice(0, 200).map((j) => `<option value="${j.id}"${S.job?.id === j.id ? ' selected' : ''}>${esc([j.job_number, j.title].filter(Boolean).join(' · '))}</option>`).join('')
  return `<section class="st-sec"><h3>Finish</h3><div class="field"><label for="st-job">Save to a job</label><select class="input" id="st-job"><option value="">Choose a job…</option>${opts}</select></div>
    <div class="st-row"><button class="btn" id="st-save"${S.job ? '' : ' disabled'}>Save proof and print file</button><button class="btn ghost" id="st-sheet">Add to print sheet</button></div>
    <div class="st-row"><button class="btn ghost sm" id="st-dl">Download print file</button><button class="btn ghost sm" id="st-dlm">Download mockup</button></div></section>`
}
function wireSave() {
  $('#st-job').onchange = (e) => { S.job = (S.jobs || []).find((j) => String(j.id) === e.target.value) || null; $('#st-save').disabled = !S.job }
  $('#st-save').onclick = save
  $('#st-sheet').onclick = () => { addToRoll({ name: S.file.name, art: S.art, widthIn: S.widthIn, qty: Math.max(1, S.job?.pieces || 1) }); S.tab = 'roll'; draw(); toast('Added to the print sheet') }
  $('#st-dl').onclick = async () => download(await printFile(), `${base()}-${S.widthIn}x${heightIn()}in.png`)
  $('#st-dlm').onclick = async () => { if (!side()) { S.tab = 'mockup'; draw(); return toast('Pick a garment first.') } download(await canvasToPngBlob(mockCanvas(1600, 1400).c), `${base()}-mockup.png`) }
}
function sideArt() {
  $('#st-side').innerHTML = `${verdict()}
    <section class="st-sec"><h3>Fix it</h3><button class="btn primary big" id="st-fix" style="width:100%">Fix it for me</button>
      <div class="st-row" style="margin-top:var(--sp-5)"><button class="btn ghost sm" id="st-bg"${S.bg.transparent ? ' disabled' : ''}>Remove background</button><button class="btn ghost sm" id="st-in2"${S.bg.transparent && !S.interior ? ' disabled' : ''}>Remove inside areas too</button><button class="btn ghost sm" id="st-edge">Clean edges</button></div>
      ${S.steps.length ? `<p class="st-note">${esc(S.steps.at(-1).name)}.</p><div class="st-row"><button class="btn ghost sm" id="st-undo">Undo</button><button class="btn ghost sm" id="st-orig">Back to the original</button></div>` : '<p class="st-note">Nothing changes unless you press a button, and every fix can be undone.</p>'}</section>
    <section class="st-sec"><h3>Size and garment color</h3>${sizeBox()}<div style="height:var(--sp-5)"></div>${swatches()}
      ${S.colors.length ? `<div style="height:var(--sp-6)"></div><div class="st-inks" aria-label="Main colors in the art">${S.colors.map((c) => `<span style="background:${c.hex}" title="${c.hex}, ${Math.round(c.share * 100)}%"></span>`).join('')}</div><p class="st-note">${S.colors.length >= 8 ? 'Many colors. DTF will suit this better than screen printing.' : `About ${S.colors.length} color${S.colors.length === 1 ? '' : 's'}.`}</p>` : ''}</section>${saveBox()}
    <button class="btn ghost" id="st-new">Open a different file</button>`
  $('#st-fix').onclick = fixAll; $('#st-bg').onclick = () => removeBg(false)
  $('#st-in2').onclick = () => {
    // Go back to the picture that still had its background, take the insides out too, and trim it
    // from that picture's own size so the print stays the size it was.
    const o = S.cleared ? [...S.steps].reverse().find((x) => !x.cleared) : S.bg.transparent ? null : { art: S.art }
    if (!o) return toast('There is no background left to remove.')
    const r = cleanEdges(removeBackground(o.art, { holes: true }).image).image, box = artBounds(r)
    if (!box) return toast('That would remove the whole design, so nothing was changed.', true)
    // Cropping never resamples, so each pixel keeps the inches it already stands for.
    apply('Background and insides removed', crop(r, box), { interior: 0, cleared: true, widthIn: r2(box.w * S.widthIn / S.art.width) })
  }
  $('#st-edge').onclick = () => { const c = cleanEdges(S.art); if (c.faint || c.firmed) apply('Edges cleaned', c.image); else toast('The edges are already clean.') }
  if ($('#st-undo')) { $('#st-undo').onclick = () => { const s = S.steps.pop(); Object.assign(S, { art: s.art, interior: s.interior, widthIn: s.widthIn, cleared: s.cleared }); inspect(); draw() }; $('#st-orig').onclick = () => { Object.assign(S, { steps: [], art: S.original, interior: 0, widthIn: S.originalWidth, cleared: false }); inspect(); draw() } }
  $('#st-new').onclick = () => { S.art = null; S.file = null; draw() }
  wireSize(); wireSave()
}
function sideMock() {
  const el = $('#st-side')
  if (!S.item || S.picking) {
    el.innerHTML = `<section class="st-sec" id="st-find"></section>${S.item ? '<button class="btn ghost" id="st-keep">Keep the one I had</button>' : saveBox()}`
    const p = garmentSearch($('#st-find'), { catalog, start: S.item ? '' : S.job?.garment || '', connect: '<a href="#/welcome?step=distributors" style="text-decoration:underline">Connect a supplier</a>', say: (m) => toast(m, true),
      onPick: (g) => pickGarment(g), onOwn: (photo, type) => pickGarment({ type, sides: { front: photo, back: photo } }) })
    if ($('#st-keep')) $('#st-keep').onclick = () => { S.picking = false; draw() }; else wireSave()
    if (!S.item && S.job?.garment) p.run()
    return
  }
  const g = GARMENTS[S.garment], at = side(), sc = at?.scale
  el.innerHTML = `<section class="st-sec"><h3>${esc([S.item.brand, S.item.style].filter(Boolean).join(' ') || 'Your photo')}</h3>${S.item.supplier ? `<p class="st-note" style="margin:0 0 var(--sp-5)">${esc(S.item.title)}<br>Photo from ${esc(S.item.supplier_name)}</p>` : ''}
      <div class="field"><label for="st-spot">Where it prints</label><select class="input" id="st-spot">${Object.entries(g.spots).map(([k, v]) => `<option value="${k}"${k === S.spot ? ' selected' : ''}>${v.name}</option>`).join('')}</select></div><div style="height:var(--sp-5)"></div>${swatches()}
      <div class="st-row" style="margin-top:var(--sp-5)"><button class="btn ghost sm" id="st-change">Change garment</button></div></section>
    <section class="st-sec"><h3>Real size</h3>${sizeBox()}${sc ? `<p class="st-note">${sc.byHand ? `Scaled from your line, at ${sc.width}" across.` : sc.sure && sc.listed ? `Scaled to a size ${esc(sc.size)}, ${sc.width}" across on the supplier's size chart.` : `Size on the garment is an estimate, based on ${sc.width}" across. Measure it to be exact.`}</p>
      <div class="st-two" style="margin-top:var(--sp-5)"><div class="field"><label for="st-bw">Body width (in)</label><input class="input" id="st-bw" type="number" min="3" max="45" step="0.25" value="${sc.width}"></div><div class="field" style="align-self:end"><button class="btn ghost" id="st-rule" aria-pressed="${S.measuring}">${S.measuring ? 'Drag across the body' : 'Measure it'}</button></div></div>` : ''}
      <div class="st-row"><button class="btn ghost sm" id="st-center">Center the art</button></div></section>${verdict()}${saveBox()}`
  $('#st-spot').onchange = (e) => { S.spot = e.target.value; S.widthIn = spotWidth(); S.dx = S.dy = 0; S.dirty = true; loadSide() }
  $('#st-change').onclick = () => { S.picking = true; draw() }
  $('#st-center').onclick = () => { S.dx = S.dy = 0; draw() }
  if (sc) {
    $('#st-bw').onchange = (e) => { const w = Math.min(45, Math.max(3, Number(e.target.value) || sc.width)); sc.ppi *= sc.width / w; sc.width = w; sc.byHand = true; S.dirty = true; draw() }
    $('#st-rule').onclick = () => { S.measuring = !S.measuring; draw() }
  }
  wireSize(); wireSave()
}

/* ---------- print sheet ---------- */
function addToRoll({ name, art, widthIn, qty, job = '' }) { const c = toCanvas(art), t = document.createElement('canvas'), [w, h] = fit(art.width, art.height, 96, 96); t.width = w; t.height = h; t.getContext('2d').drawImage(c, 0, 0, w, h); S.roll.push({ id: Math.random().toString(36).slice(2), name, canvas: c, thumb: t.toDataURL(), widthIn, ratio: art.height / art.width, qty, job }); S.dirty = true }
const plan = () => pack(S.roll.map((d) => ({ w: d.widthIn, h: d.widthIn * d.ratio, qty: d.qty })), { width: S.width, gap: S.gap, maxLength: S.maxLen, rotate: S.rotate })
function paint(ctx, p, k, y0 = 0, roll = S.roll) {
  const c = roll[p.i].canvas
  ctx.save(); ctx.translate(p.x * k, p.y * k - y0)
  if (p.rotated) { ctx.translate(p.w * k, 0); ctx.rotate(Math.PI / 2); ctx.drawImage(c, 0, 0, p.h * k, p.w * k) } else ctx.drawImage(c, 0, 0, p.w * k, p.h * k)
  ctx.restore()
}
function drawRoll() {
  const stage = $('#st-stage'); wireDrop(stage, addFiles)
  if (!S.roll.length) { stage.innerHTML = `<label class="st-drop"><input type="file" class="sr-only" id="st-many" multiple accept="image/png,image/webp"><strong>Start a print sheet</strong><p>Drop finished PNGs here, add the art you just fixed, or pull in print files from open jobs so the whole roll gets used.</p><span class="btn">Choose PNGs</span></label>`; $('#st-many').onchange = (e) => addFiles([...e.target.files]); return }
  stage.classList.add('roll'); stage.replaceChildren()
  const p = plan(), W = Math.min(720, Math.max(260, stage.clientWidth - 40)), k = W / S.width
  for (const [n, s] of p.sheets.entries()) {
    const c = document.createElement('canvas'), H = Math.max(24, s.length * k), dpr = H < 7000 ? Math.min(2, devicePixelRatio || 1) : 1
    c.width = W * dpr; c.height = H * dpr; c.style.cssText = `width:${W}px;height:${H}px;background:#8b93a1;border-radius:4px;margin-bottom:20px`; c.setAttribute('role', 'img'); c.setAttribute('aria-label', `Sheet ${n + 1}: ${s.placements.length} pieces, ${s.length} inches long`)
    const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; for (const q of s.placements) paint(x, q, k * dpr); stage.append(c)
  }
}
async function addFiles(files) {
  for (const f of files.slice(0, 40)) {
    try { const b = await createImageBitmap(f); if (b.width * b.height > MAX_PIXELS) throw new Error('is too large'); const c = document.createElement('canvas'); c.width = b.width; c.height = b.height; const x = c.getContext('2d'); x.drawImage(b, 0, 0); b.close(); const d = x.getImageData(0, 0, c.width, c.height); addToRoll({ name: f.name, art: { width: c.width, height: c.height, data: d.data }, widthIn: r2(Math.min(S.width, c.width / DPI)), qty: 1 }) } catch (e) { toast(`${f.name}: ${e.message || 'would not open'}`, true) }
  }
  S.tab = 'roll'; draw()
}
function sideRoll() {
  const p = plan(), cost = S.rate ? Math.max(S.min, Math.ceil(p.length) * S.rate) : 0, spare = Math.max(0, S.width * p.length * (1 - p.used))
  $('#st-side').innerHTML = `<section class="st-sec"><h3>On this sheet</h3><div class="st-items">${S.roll.map((d) => `<div class="st-item"><img src="${d.thumb}" alt=""><div><b title="${esc(d.name)}">${esc(d.name)}</b><div class="f"><label>Wide <input class="input" type="number" min="0.5" max="${S.width}" step="0.25" value="${d.widthIn}" data-w="${d.id}"></label><label>Copies <input class="input" type="number" min="1" max="2000" value="${d.qty}" data-q="${d.id}"></label></div></div><button class="btn ghost sm" data-x="${d.id}" aria-label="Remove ${esc(d.name)}">Remove</button></div>`).join('') || '<p class="dim">Nothing yet.</p>'}</div>
      <div class="st-row"><label class="btn ghost sm">Add PNGs<input type="file" class="sr-only" id="st-more" multiple accept="image/png,image/webp"></label><button class="btn ghost sm" id="st-pull">Fill from open jobs</button></div></section>
    <section class="st-sec"><h3>Roll</h3>${S.roll.length ? `<div class="st-big">${r2(p.length)}" of film</div><p class="st-note" style="margin-top:0">${p.count} pieces on ${p.sheets.length} sheet${p.sheets.length === 1 ? '' : 's'}. ${Math.round(p.used * 100)}% of the film is art${cost ? `. ${money(cost)} at your rate` : ''}.${spare > 60 && p.used < 0.8 ? ' There is room to add more without using more film.' : ''}</p>${p.left ? `<p style="color:var(--red);font-size:var(--fs-sm)">Only the first 4,000 pieces fit in one go. ${p.left} are not on these sheets.</p>` : ''}${p.tooBig.length ? `<p style="color:var(--red);font-size:var(--fs-sm)">${p.tooBig.map((i) => esc(S.roll[i].name)).join(', ')} will not fit on this roll. Make it smaller.</p>` : ''}` : ''}
      <div class="st-two" style="margin-top:var(--sp-5)"><div class="field"><label for="st-rw">Roll width (in)</label><input class="input" id="st-rw" type="number" min="6" max="64" step="0.5" value="${S.width}"></div><div class="field"><label for="st-ml">Longest sheet (in)</label><input class="input" id="st-ml" type="number" min="12" max="240" value="${S.maxLen}"></div>
      <div class="field"><label for="st-gap">Gap (in)</label><input class="input" id="st-gap" type="number" min="0" max="3" step="0.05" value="${S.gap}"></div><div class="field"><label for="st-rot">Turn to fit</label><select class="input" id="st-rot"><option value="1"${S.rotate ? ' selected' : ''}>Yes</option><option value=""${S.rotate ? '' : ' selected'}>No</option></select></div></div>
      <div class="st-row" style="margin-top:var(--sp-6)"><button class="btn primary big" id="st-out" style="width:100%"${p.count && !p.tooBig.length && !p.left ? '' : ' disabled'}>Download ${p.sheets.length > 1 ? `${p.sheets.length} sheets` : 'sheet'} at 300 DPI</button></div><div class="st-bar" hidden><i></i></div></section>`
  const by = (id) => S.roll.find((d) => d.id === id)
  for (const i of $$('[data-w]')) i.onchange = () => { by(i.dataset.w).widthIn = Math.max(0.5, Number(i.value) || 1); draw() }
  for (const i of $$('[data-q]')) i.onchange = () => { by(i.dataset.q).qty = Math.min(2000, Math.max(1, Math.floor(Number(i.value) || 1))); draw() }
  for (const b of $$('[data-x]')) b.onclick = () => { S.roll = S.roll.filter((d) => d.id !== b.dataset.x); draw() }
  $('#st-more').onchange = (e) => addFiles([...e.target.files])
  $('#st-pull').onclick = pullJobs
  const num = (id, key, lo, hi) => { $(id).onchange = (e) => { S[key] = Math.min(hi, Math.max(lo, Number(e.target.value) || lo)); draw() } }
  num('#st-rw', 'width', 6, 64); num('#st-ml', 'maxLen', 12, 240); num('#st-gap', 'gap', 0, 3); $('#st-rot').onchange = (e) => { S.rotate = !!e.target.value; draw() }
  $('#st-out').onclick = () => exportSheets(p)
}
/** Print files the shop already saved on open jobs, so one roll serves several customers. */
async function pullJobs() {
  const btn = $('#st-pull'); btn.disabled = true; btn.textContent = 'Looking…'
  let n = 0
  try {
    const open = (S.jobs || []).filter((j) => !['complete', 'shipping', 'qc'].includes(j.stage) && /dtf|transfer/i.test(j.decoration || '')).slice(0, 25)
    for (const j of open) {
      if (S.roll.some((d) => d.job === j.id)) continue
      const a = await api.get(`/api/jobs/${j.id}/art-production`).catch(() => null)
      if (!a?.appearance?.approved) continue
      // Signed-off files when the shop signs files off, otherwise only the newest one on the job.
      const released = a.technical_ready ? new Set((a.release.production_manifest || []).map((x) => x.id)) : null
      const usable = (a.production_files || []).filter((x) => /png|webp/.test(x.mime) && (!released || released.has(x.id))).sort((x, y) => y.id - x.id)
      if (a.required && !a.technical_ready) continue
      for (const f of released ? usable : usable.slice(0, 1)) {
        const r = await fetch(`/api/jobs/${j.id}/art-assets/${f.id}/download`, { credentials: 'same-origin' }); if (!r.ok) continue
        const b = await createImageBitmap(await r.blob()); if (b.width * b.height > MAX_PIXELS) { b.close(); continue }
        const c = document.createElement('canvas'); c.width = b.width; c.height = b.height; const x = c.getContext('2d'); x.drawImage(b, 0, 0); b.close(); const d = x.getImageData(0, 0, c.width, c.height)
        const inches = Number((/-(\d+(?:\.\d+)?)x\d+(?:\.\d+)?in/i.exec(f.original_name) || [])[1]) || c.width / DPI
        addToRoll({ name: `${j.job_number} ${f.original_name}`, art: { width: c.width, height: c.height, data: d.data }, widthIn: r2(Math.min(S.width, inches)), qty: Math.max(1, j.pieces || 1), job: j.id }); n++
      }
    }
    toast(n ? `Added ${n} design${n === 1 ? '' : 's'} from open jobs` : 'No approved DTF jobs have a print file ready.')
  } finally { draw() }
}
async function exportSheets(p) {
  if (S.busy) return
  // Work from a copy: the sheet being written must not change if the list does.
  const mine = S, roll = [...S.roll], sheetWidth = S.width; S.busy = true; $('#st-side').inert = true
  const btn = $('#st-out'), bar = $('.st-bar'), fill = bar.querySelector('i'); btn.disabled = true; btn.textContent = 'Building…'; bar.hidden = false
  try {
    for (const [n, s] of p.sheets.entries()) {
      const width = Math.round(sheetWidth * DPI), height = Math.max(1, Math.ceil(s.length * DPI)), c = document.createElement('canvas'), rows = 512; c.width = width; c.height = rows
      const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'
      const blob = await pngFromBands({ width, height, dpi: DPI, bandRows: rows, onProgress: (v) => { fill.style.width = `${((n + v) / p.sheets.length) * 100}%` }, renderBand: async (y, count) => {
        await new Promise((r) => setTimeout(r)); x.clearRect(0, 0, width, rows)
        for (const q of s.placements) if ((q.y + q.h) * DPI > y - 2 && q.y * DPI < y + count + 2) paint(x, q, DPI, y, roll)
        return x.getImageData(0, 0, width, count).data } })
      download(blob, `sheet-${n + 1}-${sheetWidth}x${Math.ceil(s.length)}in-300dpi.png`)
    }
    toast('Print sheet downloaded at 300 DPI')
  } catch (e) { toast(e.message, true) }
  mine.busy = false; if ($('#st-side')) $('#st-side').inert = false
  if (S === mine) draw()
}

/* ---------- output ---------- */
const base = () => (S.file?.name || 'art').replace(/\.[^.]+$/, '').replace(/[^\w.-]+/g, '-').slice(0, 60) || 'art'
/** The art as it stands, tagged with the DPI that makes it print at exactly the chosen width. */
const printFile = async () => addPngDpi(await canvasToPngBlob(source()), S.art.width / S.widthIn)
function download(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000) }
/**
 * Everything the save needs is copied before the first wait, so nothing that happens on screen can
 * mix two designs. The proof goes first because saving it is what clears an old approval: if the
 * print file is then refused, the job is safely waiting on a proof, never printable with art nobody
 * approved. Trying again sends only the print file, unless the art or its size has changed since.
 */
async function save() {
  if (!S.job || S.busy) return
  const mine = S, job = S.job, v = check(), warn = []
  const run = async () => {
    if (S !== mine || mine.busy) return
    mine.busy = true; $('#st-side').inert = true
    const btn = $('#st-save'); btn.textContent = 'Saving…'
    const art = mine.art, widthIn = mine.widthIn, name = base(), size = `${widthIn}x${heightIn()}in`, note = side() ? `${garmentName() || GARMENTS[mine.garment].name}, ${GARMENTS[mine.garment].spots[mine.spot].name}, ${widthIn}" wide${mine.item.supplier ? `. Photo from ${mine.item.supplier_name}.` : ''}` : `Artwork only, ${widthIn}" wide`
    const artCanvas = toCanvas(art), mock = mockCanvas(1600, 1400).c, sig = `${job.id}|${size}|${mine.garment}|${side() ? [mine.item.supplier, mine.item.id, mine.colorway, side().scale.ppi].join('/') : 'art'}|${mine.spot}|${mine.color}|${mine.dx}|${mine.dy}`
    try {
      const proof = new File([await canvasToPngBlob(mock)], `${name}-mockup.png`, { type: 'image/png' })
      const print = new File([await addPngDpi(await canvasToPngBlob(artCanvas), art.width / widthIn)], `${name}-${size}.png`, { type: 'image/png' })
      if (print.size > 40 * 1024 * 1024) throw new Error('This print file is over 40 MB, which is more than a job can store. Download it instead, or use a smaller file.')
      if (mine.sent !== sig) {
        const fd = new FormData(); fd.append('file', proof); fd.append('notes', note)
        await api.req('POST', `/api/jobs/${job.id}/art`, fd); mine.sent = sig; job.art_approved_at = null
      }
      const state = await api.get(`/api/jobs/${job.id}/art-production`), pf = new FormData()
      pf.append('role', 'production'); pf.append('revision', String(state.revision ?? '')); pf.append('file', print)
      await api.req('POST', `/api/jobs/${job.id}/art-assets`, pf)
      mine.dirty = false; mine.busy = false; toast('Proof and print file saved. Send the proof when you are ready.'); if (S === mine && location.hash.startsWith('#/studio')) go(`/jobs/${job.id}`)
    } catch (e) { toast(mine.sent === sig ? `The proof is saved, but the print file is not: ${e.message} Press save again to finish.` : e.message, true) } finally { mine.busy = false; if ($('#st-side')) $('#st-side').inert = false; if (S === mine) draw() }
  }
  if (S.loading) return toast('The garment photo is still loading. One moment.')
  if (!side() && !mine.sent) warn.push('No garment photo is picked, so the proof will show only the art.')
  if (v.level === 'stop') warn.push(v.lines.filter((l) => l.level === 'stop').map((l) => l.text).join('. ') + '.')
  if (job.art_approved_at) warn.push('The customer already approved the art on this job. Saving new art means they need to approve it again.')
  if (warn.length) confirmModal('Save it anyway?', warn.join(' '), run, 'Save anyway'); else run()
}
