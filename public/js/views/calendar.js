import { api, $, esc, setPage, fmtDate, shopLocale, undoable, toast, runRouter } from '../core.js'
const iso = d => d.toISOString().slice(0,10)
const day = (s, n) => { const d = new Date(s + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate()+n); return iso(d) }
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}` }
/** Sunday in the US, Monday in most of the world: the shop's own locale already knows. 0 = Sunday. */
export function firstWeekday(locale) {
  try { const l = new Intl.Locale(locale || 'en-US'); return ((l.getWeekInfo?.() || l.weekInfo).firstDay) % 7 } catch { return /^en-(US|CA)$|^es-(US|MX)$/.test(locale || 'en-US') ? 0 : 1 }
}
const STAGE = { new:'New', art_approval:'Art approval', prepress:'Prepress', production:'Production', qc:'QC', shipping:'Shipping' }
/** Without a status of its own a job is colored by its column, so the month still reads at a glance. */
const STAGE_COLOR = { new:'gray', art_approval:'amber', prepress:'violet', production:'blue', qc:'teal', shipping:'green' }
const colorOf = e => e.status?.color || STAGE_COLOR[e.stage] || 'gray'
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`

export async function calendarView() {
  const q = new URLSearchParams(location.hash.split('?')[1] || '')
  const anchor = /^\d{4}-\d{2}-\d{2}$/.test(q.get('date') || '') ? q.get('date') : today()
  const parsed = new Date(anchor + 'T12:00:00Z')
  if (!Number.isFinite(+parsed)) throw new Error('Choose a valid calendar date.')
  // A month grid does not fit a phone, so a phone opens on the list and says so.
  const phone = globalThis.matchMedia?.('(max-width: 800px)')?.matches
  const mode = ['week','agenda'].includes(q.get('view')) ? q.get('view') : phone ? 'agenda' : 'month'
  const first = anchor.slice(0,7) + '-01', w0 = firstWeekday(shopLocale())
  const weekStart = value => day(value, -(new Date(value+'T12:00:00Z').getUTCDay()-w0+7)%7)
  const start = mode === 'week' ? weekStart(anchor) : weekStart(first)
  const end = day(start, mode === 'week' ? 6 : 41)
  const department = q.get('department') || ''
  const d = await api.get(`/api/production/calendar?${new URLSearchParams({start,end,department,mine:q.get('mine') || ''})}`)
  const now = d.today || today()
  const href = updates => { const next = new URLSearchParams(q); for (const [k,v] of Object.entries(updates)) next.set(k,v); return '#/calendar?' + next }
  const move = amount => {
    if (mode === 'week') return day(anchor, 7*amount)
    const date = new Date(first + 'T12:00:00Z'); date.setUTCMonth(date.getUTCMonth()+amount); return iso(date)
  }
  const label = mode === 'week' ? `${fmtDate(start)} – ${fmtDate(end)}` : new Intl.DateTimeFormat(shopLocale(), {month:'long',year:'numeric',timeZone:'UTC'}).format(parsed)
  setPage('Calendar', '<a class="btn ghost" href="#/board">Board</a><a class="btn ghost" href="#/production">Department queue</a>')
  // A date the shop promised is a plain card with the job on it. The two optional kinds (a planned
  // print day, a task deadline) say what they are, because they are not the day it is due.
  const event = e => `<a class="cal-event cal-${e.kind} jst-${colorOf(e)}" href="${e.kind === 'delivery' ? `#/jobs/${e.job_id}` : `#/production/jobs/${e.job_id}`}"${e.kind === 'delivery' ? ` draggable="true" data-job="${e.job_id}" data-date="${e.date}"` : ''} title="${esc([e.job_number, e.title, e.customer, e.status?.name || STAGE[e.stage] || ''].filter(Boolean).join(' · '))}"><strong>${e.rush ? '<b class="cal-rush">Rush</b> ' : ''}${esc(e.title || e.job_number)}</strong><span>${esc([e.customer, e.pieces ? `${e.pieces} pcs` : ''].filter(Boolean).join(' · ') || e.job_number)}</span><small>${e.kind === 'delivery' ? esc(e.status?.name || STAGE[e.stage] || e.stage) : `${e.kind === 'production' ? 'Print day' : `Task: ${esc(e.label)}`}${e.department ? ' · '+esc(e.department) : ''}`}</small></a>`
  const days = Array.from({length: mode === 'week' ? 7 : 42}, (_,i) => day(start,i))
  // The sixth row is usually all next month. Drop it, so the month fits a laptop screen.
  if (mode !== 'week' && days[35].slice(0,7) !== anchor.slice(0,7)) days.length = 35
  const byDate = new Map(days.map(date => [date, d.events.filter(e => e.date === date)]))
  const rows = Array.from({length: days.length/7}, (_,i) => days.slice(i*7, i*7+7))
  const names = Array.from({length:7}, (_,i) => new Intl.DateTimeFormat(shopLocale(), {weekday:'short',timeZone:'UTC'}).format(new Date(Date.UTC(2026,1,1+w0+i))))
  const cell = date => `<section class="cal-day ${date===now?'cal-today':''} ${date<now?'cal-past':''} ${mode!=='week' && date.slice(0,7)!==anchor.slice(0,7)?'cal-outside':''}" data-day="${date}"><h3><time datetime="${date}">${Number(date.slice(-2))}</time></h3>${byDate.get(date).slice(0,mode==='week'?50:4).map(event).join('')}${byDate.get(date).length>(mode==='week'?50:4)?`<a class="cal-more" href="${esc(href({view:'week',date}))}">${byDate.get(date).length-4} more</a>`:''}</section>`
  const agendaDay = date => `<section${date===now?' class="cal-today"':''}><h3>${date===now?'Today · ':''}${esc(new Intl.DateTimeFormat(shopLocale(), {weekday:'long',month:'short',day:'numeric',timeZone:'UTC'}).format(new Date(date+'T12:00:00Z')))}</h3><div class="cal-agenda-items">${byDate.get(date).map(event).join('')}</div></section>`
  const busy = days.filter(date => byDate.get(date).length)
  // A list that opens on the first of the month makes a phone scroll past everything already done.
  const earlier = days.includes(now) ? busy.filter(date => date < now) : [], ahead = busy.filter(date => !earlier.includes(date))
  const due = d.events.filter(e => e.kind === 'delivery' && days.includes(e.date)).length
  $('#view').innerHTML = `<div class="calendar-page"><div class="cal-toolbar"><h2>${esc(label)}</h2><div class="cal-nav"><a class="btn ghost" href="${esc(href({date:move(-1)}))}" aria-label="Previous ${mode === 'week' ? 'week' : 'month'}">‹</a><a class="btn ghost" href="${esc(href({date:today()}))}">Today</a><a class="btn ghost" href="${esc(href({date:move(1)}))}" aria-label="Next ${mode === 'week' ? 'week' : 'month'}">›</a></div><span class="dim cal-count">${plural(due, 'job')} due</span><div class="sp"></div><form id="cal-filter">${d.departments.length ? `<label><span class="sr-only">Department</span><select class="input" name="department"><option value="">All departments</option>${d.departments.map(dep => `<option ${dep===department?'selected':''}>${esc(dep)}</option>`).join('')}</select></label><label class="cal-mine"><input type="checkbox" name="mine" ${q.get('mine')==='1'?'checked':''}> Assigned to me</label>` : ''}</form><div class="tabs" id="cal-views" role="group" aria-label="Calendar display">${[['month','Month'],['week','Week'],['agenda','List']].map(([v,name]) => `<button type="button" class="${v === mode ? 'on' : ''}" aria-pressed="${v === mode}" data-cal-view="${v}">${name}</button>`).join('')}</div></div>
  ${d.late_count && !department && q.get('mine')!=='1' ? `<details class="cal-late"><summary class="fold-sum">${plural(d.late_count,'job')} past the due date and not shipped</summary><div class="cal-agenda-items">${d.late.map(e => event({...e,kind:'delivery'}).replace('</small>', ` · was due ${esc(fmtDate(e.date))}</small>`)).join('')}</div></details>` : ''}
  ${d.truncated ? '<p role="alert">More than 5,000 entries match. Showing the first 5,000; narrow the date range or department to see the rest.</p>' : ''}
  <div class="cal-grid ${mode==='week'?'cal-week':''} ${mode==='agenda'?'cal-hidden':''}"><div class="cal-weekdays">${names.map(v=>`<span>${esc(v)}</span>`).join('')}</div>${rows.map(r=>`<div class="cal-days${r.at(-1)<now && r.every(date=>!byDate.get(date).length)?' cal-done':''}">${r.map(cell).join('')}</div>`).join('')}</div>
  <div class="cal-agenda ${mode==='agenda'?'cal-force':''}">${earlier.length ? `<details class="cal-earlier"><summary class="fold-sum">Earlier this ${mode==='week'?'week':'month'}</summary>${earlier.map(agendaDay).join('')}</details>` : ''}${ahead.map(agendaDay).join('') || '<p class="card card-b">Nothing due in this range.</p>'}</div>
  ${d.unscheduled_count ? `<details class="cal-undated"><summary class="fold-sum">${plural(d.unscheduled_count,'job')} with no due date</summary><div class="cal-unscheduled">${d.unscheduled.map(j=>`<a href="#/jobs/${j.job_id}">${esc(j.job_number)} · ${esc(j.title)}</a>`).join('')}</div>${d.unscheduled_count>100?'<p>Showing 100. The board has the rest.</p>':''}</details>` : ''}
  <p class="dim cal-tip">Drag a job to another day to change its due date.</p></div>`
  // Two controls do not need an Apply button: the calendar follows them as they change.
  const applyFilter = () => { const f=new FormData($('#cal-filter')); location.hash=href({department:f.get('department')||'',mine:f.get('mine')?'1':'0'}) }
  $('#cal-filter').onsubmit = e => { e.preventDefault(); applyFilter() }
  $('#cal-filter').onchange = applyFilter
  for (const b of $('#cal-views').querySelectorAll('[data-cal-view]')) b.onclick = () => { location.hash = href({view:b.dataset.calView}) }
  wireReschedule($('.cal-grid'))
}

/**
 * Drag a due date to another day. Mouse and pen only (a finger scrolls, and the native drag events
 * never fire on a phone). The date is written at once and Undo writes the old one back, the same
 * bargain the board makes, so closing the tab can never lose the change.
 */
export function wireReschedule(grid) {
  let held = null
  const when = (type, sel, fn) => grid.addEventListener(type, e => { const t = e.target.closest(sel); if (t && grid.contains(t)) fn(e, t) })
  const over = t => { for (const el of grid.querySelectorAll('.cal-over')) if (el !== t) el.classList.remove('cal-over'); t?.classList.add('cal-over') }
  when('dragstart', '[data-job]', (e, t) => { held = { id: t.dataset.job, from: t.dataset.date }; e.dataTransfer?.setData('text/plain', t.dataset.job); t.classList.add('cal-held') })
  when('dragover', '[data-day]', (e, t) => { if (held) { e.preventDefault(); over(t) } })
  when('dragend', '[data-job]', (_e, t) => { held = null; over(null); t.classList.remove('cal-held') })
  when('drop', '[data-day]', async (e, t) => {
    if (!held) return
    e.preventDefault()
    const job = held, to = t.dataset.day; held = null; over(null)
    if (to === job.from) return
    try {
      await api.put(`/api/jobs/${job.id}`, { due_date: to })
      undoable(`Now due ${fmtDate(to)}`, { undo: async () => { try { await api.put(`/api/jobs/${job.id}`, { due_date: job.from }) } catch (err) { toast(err.message, true) } runRouter() } })
    } catch (err) { toast(err.message, true) }
    runRouter()
  })
}
