import { GARMENTS, bodySize, findGarment, photoScale } from './garments.js'
/**
 * Pick a real S&S or SanMar garment, or bring your own photo of a blank. Used by the Studio and by the
 * free mockup maker on the website, so it has no app imports: the caller passes how to reach the server.
 */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const pic = async (src) => { const i = new Image(); i.decoding = 'async'; await new Promise((ok, no) => { i.onload = ok; i.onerror = () => no(new Error('That photo would not open.')); i.src = src }); return i }
function toCanvas(img) { const k = Math.min(1, 1800 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k)); c.getContext('2d', { willReadFrequently: true }).drawImage(img, 0, 0, c.width, c.height); return c }

/** Measure on a small copy, then scale the answer back up. */
export function measure(canvas, type, chart, opts) {
  const s = Math.min(1, 420 / Math.max(canvas.width, canvas.height)), t = document.createElement('canvas'); t.width = Math.round(canvas.width * s); t.height = Math.round(canvas.height * s)
  const x = t.getContext('2d', { willReadFrequently: true }); x.drawImage(canvas, 0, 0, t.width, t.height)
  const found = findGarment(x.getImageData(0, 0, t.width, t.height)), size = bodySize(type, chart), r = photoScale(found, type, size, t.width, t.height, opts)
  return { ppi: r.ppi / s, x: r.x / s, y: r.y / s, sure: r.sure, listed: size.listed, size: size.size, width: size.width, hex: found?.hex || '' }
}

export function garmentCatalog(base) {
  const get = async (path) => {
    const r = await fetch(`${base}/${path}`, { credentials: base.startsWith('/') ? 'same-origin' : 'omit' }), d = await r.json().catch(() => ({}))
    if (!r.ok) throw Object.assign(new Error(d.error || 'The catalog could not be reached. Try again.'), { code: d.code })
    return d
  }
  const src = (t) => `${base}/photo?t=${encodeURIComponent(t)}`
  return {
    src, status: () => get('status'), search: (q) => get(`search?q=${encodeURIComponent(q)}`), style: (s, id) => get(`style/${s}/${encodeURIComponent(id)}`),
    /** Load one side of one color as something that can be drawn, at its true scale. */
    async side(item, color, back) {
      const want = back ? ['back', 'model_back'] : ['front', 'model_front'], v = want.map((k) => color.views.find((x) => x.view === k)).find(Boolean)
      if (!v) return null
      const res = await fetch(src(v.photo), { credentials: base.startsWith('/') ? 'same-origin' : 'omit' })
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'That photo could not be loaded. Try again.')
      const url = URL.createObjectURL(await res.blob())
      try { const canvas = toCanvas(await pic(url)); return { canvas, scale: measure(canvas, item.type, item.chart, { worn: v.view.startsWith('model') }) } } finally { URL.revokeObjectURL(url) }
    },
  }
}

export async function ownPhoto(file, type) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error('Use a PNG, JPG or WebP photo.')
  const url = URL.createObjectURL(file)
  try { const canvas = toCanvas(await pic(url)); return { canvas, scale: measure(canvas, type, null) } } finally { URL.revokeObjectURL(url) }
}

const TYPES = Object.entries(GARMENTS)
/**
 * The search box and its results. `onPick` gets { supplier, brand, style, title, type, chart, colors }.
 * `onOwn` gets a photo and a type. Everything a supplier sent is escaped before it reaches the page.
 */
export function garmentSearch(host, { catalog, connect, start = '', onPick, onOwn, say }) {
  let turn = 0
  host.innerHTML = `<form class="gp-f" role="search"><label for="gp-q">Find a garment</label><div class="gp-r"><input class="input" id="gp-q" type="search" autocomplete="off" placeholder="Gildan 5000, PC61, 112…" value="${esc(start)}"><button class="btn" type="submit">Search</button></div></form><p class="gp-m" role="status"></p><div class="gp-list"></div>
    <details class="gp-own"><summary>Use my own photo of a blank</summary><label for="gp-t">What is it?</label><select class="input" id="gp-t">${TYPES.map(([k, g]) => `<option value="${k}">${g.name}</option>`).join('')}</select><label class="btn gp-up">Choose a photo<input type="file" class="sr-only" id="gp-p" accept="image/png,image/jpeg,image/webp"></label></details>`
  const q = (s) => host.querySelector(s), msg = (html) => { q('.gp-m').innerHTML = html }
  const run = async () => {
    const words = q('#gp-q').value.trim(), mine = ++turn; if (words.length < 2) return msg('Type a style number or a name, like Gildan 5000.')
    msg('Looking…'); q('.gp-list').replaceChildren()
    try {
      const r = await catalog.search(words); if (mine !== turn || !host.isConnected) return
      msg([r.items.length ? '' : `Nothing matched ${esc(words)}.`, ...r.errors.map((e) => esc(e.error)), r.items.length && !r.note ? '' : esc(r.note)].filter(Boolean).join(' '))
      q('.gp-list').innerHTML = r.items.map((i, n) => `<button type="button" class="gp-i" data-gp="${n}">${i.photo ? `<img src="${esc(catalog.src(i.photo))}" alt="" loading="lazy" width="56" height="56">` : '<i></i>'}<span><b>${esc(`${i.brand} ${i.style}`)}</b><small>${esc(i.title)}</small><small>${i.supplier === 'ss' ? 'S&amp;S Activewear' : 'SanMar'}</small></span></button>`).join('')
      for (const b of host.querySelectorAll('[data-gp]')) b.onclick = async () => {
        const i = r.items[b.dataset.gp], go = ++turn; msg('Opening its colors…')
        try { const st = await catalog.style(i.supplier, i.id); if (go === turn && host.isConnected) onPick({ ...st, title: st.title || i.title }) } catch (e) { if (go === turn && host.isConnected) msg(esc(e.message)) }
      }
    } catch (e) { if (mine === turn && host.isConnected) msg(`${esc(e.message)}${/not_connected|login|customer/.test(e.code || '') && connect ? ` ${connect}` : ''}`) }
  }
  q('form').onsubmit = (e) => { e.preventDefault(); run() }
  q('#gp-p').onchange = async (e) => { const f = e.target.files[0]; if (!f) return; try { onOwn(await ownPhoto(f, q('#gp-t').value), q('#gp-t').value) } catch (err) { say(err.message) } }
  return { run }
}
