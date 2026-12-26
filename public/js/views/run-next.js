import { api, $, esc, setPage, fmtDate, empty, routeToken, routeIsCurrent } from '../core.js'

/** Run Next: the press list. Ready jobs in order, and one plain reason beside every job that is not. */
const time = (m) => (m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}` : `${m}m`)
const due = (r) => {
  if (r.days_left == null) return ['', 'No date']
  if (r.days_left < 0) return ['late', `${-r.days_left}d late`]
  return [r.days_left <= 2 ? 'soon' : '', r.days_left === 0 ? 'Due today' : r.days_left === 1 ? 'Due tomorrow' : `Due ${fmtDate(r.due_date)}`]
}
const meta = (r) => [r.customer, `${r.pieces} pcs`, r.garment, r.decoration, r.minutes ? `about ${time(r.minutes)} on press` : ''].filter(Boolean).map(esc).join(' · ')
const why = (g, cls) => `<div class="rn-why ${cls}"><b>${esc(g.label)}</b><a href="${esc(g.href)}">${esc(g.fix)}</a></div>`

export async function runNextView() {
  setPage('Run Next')
  const nav = routeToken()
  const d = await api.get('/api/run-next')
  if (!routeIsCurrent(nav)) return
  const t = d.totals
  const job = (r, n, showWhy) => {
    const [cls, label] = due(r)
    return `<li class="rn-job"><span class="rn-n">${n ?? ''}</span><div>
      <a class="rn-t" href="#/jobs/${r.id}">${esc(r.title || r.job_number)}</a>${r.rush ? ' <span class="pill red">Rush</span>' : ''}
      <div class="rn-m">${meta(r)}</div>
      ${r.same_setup ? '<span class="rn-same">Same garment as the job above. No changeover.</span>' : ''}
      ${r.waiting.map((g) => why(g, '')).join('')}${showWhy ? '' : r.ask.map((g) => why(g, 'ask')).join('')}
    </div><span class="rn-due ${cls}">${esc(label)}</span></li>`
  }
  $('#view').innerHTML = `<header class="rn-top"><div>
      <h1>${t.ready ? `${t.ready} job${t.ready === 1 ? ' is' : 's are'} cleared to print` : 'Nothing is ready to print yet'}</h1>
      <p>${t.ready ? `${t.ready_pieces.toLocaleString()} pieces${t.ready_minutes ? `, about ${time(t.ready_minutes)} of press time` : ''}. In order by date, with matching garments kept together when there is room.${t.confirm_blanks ? ` Check the blanks for ${t.confirm_blanks === t.ready ? (t.ready === 1 ? 'it' : 'them') : t.confirm_blanks} first: they are not recorded as in.` : ''}` : 'Every open job is waiting on something. The list below says what.'}</p></div></header>
    <div class="rn">
      <section aria-labelledby="rn-ready"><h2 id="rn-ready">Print these, in this order</h2>
        ${d.ready.length ? `<ol class="rn-list">${d.ready.map((r, i) => job(r, i + 1, false)).join('')}</ol>` : empty('run', 'Nothing ready', 'Approve art and check blanks in, and jobs move here by themselves.')}
        ${d.running.length ? `<h2 style="margin-top:var(--sp-10)">On the press</h2><ul class="rn-list">${d.running.map((r) => job(r, null, false)).join('')}</ul>` : ''}
      </section>
      <section aria-labelledby="rn-wait"><h2 id="rn-wait">Waiting on something${t.blocked ? ` (${t.blocked})` : ''}</h2>
        ${d.blocked.length ? `<ul class="rn-list">${d.blocked.map((r) => job(r, null, true)).join('')}</ul>` : empty('check', 'Nothing is stuck', 'Every open job has its art and its blanks.')}
      </section>
    </div>`
}
