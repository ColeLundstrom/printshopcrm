import { api, $, esc, setPage, toast, on, guardLeave, confirmModal, go } from '../core.js'

/**
 * Job statuses: the shop's own words for what is happening to a job, inside the columns the board
 * already has. The columns stay fixed because capacity, Run Next and the customer page read them.
 */
let rows = [], saved = '', data = null
const shape = () => JSON.stringify(rows.map(({ id, name, color, stage }) => [id || 0, name.trim(), color, stage]))
const dirty = () => data && shape() !== saved
const COLOR_NAMES = { gray: 'Gray', blue: 'Blue', teal: 'Teal', green: 'Green', amber: 'Yellow', orange: 'Orange', red: 'Red', pink: 'Pink', violet: 'Purple' }

export async function jobStatusesView() {
  setPage('Job statuses', '', '<a href="#/board">Jobs</a> /')
  data = null
  const d = await api.get('/api/job-statuses')
  data = d
  rows = d.statuses.map((s) => ({ ...s })); saved = shape()
  guardLeave((to) => {
    if (!dirty()) return true
    confirmModal('Leave without saving?', 'Your status changes have not been saved.', () => { rows = d.statuses.map((s) => ({ ...s })); go(to) }, 'Leave')
    return false
  })
  draw()
}

function draw(focus) {
  const d = data, can = d.can_manage
  const missing = d.suggestions.filter((s) => !rows.some((r) => r.name.trim().toLowerCase() === s.name.toLowerCase()))
  $('#view').innerHTML = `<div class="js">
    <div class="js-top"><h1>Your own job statuses</h1>
      <p>Add the steps your shop really uses, like “Screens to burn” or “Ready for pickup”. Each one sits inside a board column and shows as a color on the job, the board and the calendar.</p>
      ${can && !rows.length && missing.length ? `<div class="js-start"><p><strong>Start with these?</strong> ${missing.map((s) => esc(s.name)).join(', ')}.</p><button type="button" class="btn" id="js-suggest">Add these ${missing.length}</button></div>` : ''}
      ${can ? '' : '<p class="dim">A manager can change this list.</p>'}
    </div>
    <div id="js-list">${d.stages.map((st) => {
      const own = rows.map((r, i) => ({ r, i })).filter(({ r }) => r.stage === st.key)
      return `<section class="js-col" aria-labelledby="js-h-${st.key}"><h2 id="js-h-${st.key}">${esc(st.label)}</h2><div>
        ${own.map(({ r, i }, n) => `<div class="js-row" data-row="${i}">
          <label class="js-color"><span class="jst-dot jst-${esc(r.color)}" aria-hidden="true"></span><span class="sr-only">Color for ${esc(r.name || 'this status')}</span>
            <select data-color="${i}" ${can ? '' : 'disabled'}>${d.colors.map((c) => `<option value="${c}"${c === r.color ? ' selected' : ''}>${COLOR_NAMES[c] || c}</option>`).join('')}</select></label>
          <input class="input" data-name="${i}" maxlength="40" value="${esc(r.name)}" placeholder="Name this status" aria-label="Status name" ${can ? '' : 'disabled'}>
          ${r.jobs ? `<span class="dim js-n">${r.jobs} job${r.jobs === 1 ? '' : 's'}</span>` : ''}
          ${can ? `<button type="button" class="btn ghost sm" data-up="${i}" aria-label="Move ${esc(r.name || 'status')} up" ${n ? '' : 'disabled'}>↑</button>
          <button type="button" class="btn ghost sm" data-del="${i}" aria-label="Remove ${esc(r.name || 'status')}">Remove</button>` : ''}
        </div>`).join('')}
        ${can ? `<button type="button" class="btn ghost sm js-add" data-add="${st.key}" aria-label="Add a status in ${esc(st.label)}">+ Add a status</button>` : own.length ? '' : '<p class="dim">None</p>'}
      </div></section>`
    }).join('')}</div>
    ${can ? `<div class="js-save"><button type="button" class="btn primary" id="js-save">Save statuses</button>
      <span class="dim">Want an email or text when a job gets a status? Save it here, then add a rule in <a href="#/automations">Custom rules</a>.</span></div>` : ''}
  </div>`
  if (!can) return
  if (focus != null) $(`[data-name="${focus}"]`)?.focus()
  const list = $('#js-list')
  on(list, '[data-name]', (_e, t) => { rows[+t.dataset.name].name = t.value }, 'input')
  on(list, '[data-color]', (_e, t) => { rows[+t.dataset.color].color = t.value; draw() }, 'change')
  on(list, '[data-add]', (_e, t) => { rows.push({ name: '', color: data.colors[(rows.length % (data.colors.length - 1)) + 1], stage: t.dataset.add, jobs: 0 }); draw(rows.length - 1) })
  on(list, '[data-del]', (_e, t) => {
    const i = +t.dataset.del, r = rows[i]
    const drop = () => { rows.splice(i, 1); draw() }
    if (!r.jobs) return drop()
    confirmModal(`Remove “${r.name}”?`, `${r.jobs} job${r.jobs === 1 ? ' has' : 's have'} this status now. The job${r.jobs === 1 ? ' stays' : 's stay'} in the same column, without it.`, drop, 'Remove')
  })
  on(list, '[data-up]', (_e, t) => {
    const i = +t.dataset.up
    let k = i - 1; while (k >= 0 && rows[k].stage !== rows[i].stage) k--
    if (k < 0) return
    ;[rows[k], rows[i]] = [rows[i], rows[k]]; draw(k)
  })
  $('#js-suggest')?.addEventListener('click', () => { rows.push(...missing.map((s) => ({ ...s, jobs: 0 }))); draw() })
  $('#js-save').onclick = async (e) => {
    const btn = e.currentTarget; btn.disabled = true
    try {
      // A row somebody added and never named is not a mistake worth stopping them for.
      const keep = rows.filter((r) => r.name.trim() || r.id)
      const out = await api.put('/api/job-statuses', { statuses: keep.map(({ id, name, color, stage }) => ({ ...(id ? { id } : {}), name, color, stage })) })
      data.statuses = out.statuses; rows = out.statuses.map((s) => ({ ...s })); saved = shape()
      toast('Statuses saved'); draw()
    } catch (err) { toast(err.message, true); btn.disabled = false }
  }
}

export const _test = { set(d, r) { data = d; rows = r }, draw, get rows() { return rows } }
