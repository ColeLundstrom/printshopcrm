import { api, $, $$, el, esc, go, on, trapTab, focusKeeper } from '../core.js'

/**
 * ⌘K command palette — "go to anything, do anything".
 *
 * Two things in one box: fuzzy-matched COMMANDS (create, navigate, toggle) that run
 * instantly and locally, plus live entity SEARCH (jobs, customers, estimates, invoices,
 * deals) from the server. Commands are the click-saver; nothing here is the only way to do
 * a thing — every command is also a button somewhere, and the palette shows its shortcut.
 */
let box = null
let items = []
let cursor = 0
let seq = 0
// Where focus goes when the palette closes. `box.remove()` used to drop it on <body>, so opening
// the app's own front door and pressing Escape dumped a keyboard user at the top of the document.
let boxReturnFocus = null

const themeToggle = () => $('#theme-toggle')?.click()

/** The static command set. `run` fires the action; `hint` shows the keyboard equivalent. */
const COMMANDS = [
  { icon: '◍', title: 'Ask the assistant', kw: 'ask assistant ai help chat message', run: () => window.dispatchEvent(new Event('psc:assistant')), hint: 'a' },
  { icon: '▤', title: 'Make an estimate', kw: 'create quote new estimate price', run: () => go('/do/estimate'), hint: 'n' },
  { icon: '◈', title: 'Make a mockup', kw: 'mockup proof artwork logo shirt photo preview', run: () => go('/do/mockup') },
  { icon: '⟳', title: 'Automatic follow-ups', kw: 'follow up chase nudge reminder automatic email quote invoice', run: () => go('/auto-follow-ups') },
  { icon: '▦', title: 'New job', kw: 'create job board production', run: () => go('/board?new=1') },
  { icon: '◉', title: 'New customer', kw: 'create contact customer add', run: () => go('/contacts?new=1') },
  { icon: '◱', title: 'New opportunity', kw: 'create deal pipeline lead', run: () => go('/pipeline?new=1') },
  { icon: '◆', title: 'Run autopilot', kw: 'autopilot email automate front office', run: () => go('/autopilot') },
  { icon: '⟳', title: 'New automation', kw: 'create automation rule workflow', run: () => go('/automations?new=1') },
  { icon: '◳', title: 'DTF Resize — trim art to print size', kw: 'dtf resize trim transparent png dpi print size film', run: () => go('/dtf') },
  { icon: '◷', title: 'Screen print capacity', kw: 'capacity promise date schedule deadline can we hit press hours booked', run: () => go('/capacity'), hint: 'g y' },
  { icon: '⊛', title: 'Reorder Radar — who\'s due to reorder', kw: 'reorder radar repeat customers due follow up cadence returning', run: () => go('/reorders'), hint: 'g r' },
  { icon: '◐', title: 'Toggle light / dark', kw: 'theme dark light mode toggle', run: themeToggle, hint: 't' },
  { icon: '⌨', title: 'Keyboard shortcuts', kw: 'help shortcuts keys cheatsheet', run: () => window.dispatchEvent(new Event('psc:help')), hint: '?' },
  // Navigation — same targets as `g <key>`.
  { icon: '◧', title: 'Go to Home', kw: 'dashboard home today', run: () => go('/'), hint: 'g d' },
  { icon: '▦', title: 'Go to Job Board', kw: 'board jobs production kanban', run: () => go('/board'), hint: 'g b' },
  { icon: '▤', title: 'Go to Estimates', kw: 'estimates quotes', run: () => go('/estimates'), hint: 'g e' },
  { icon: '▣', title: 'Go to Invoices', kw: 'invoices money billing', run: () => go('/invoices'), hint: 'g v' },
  { icon: '◱', title: 'Go to Pipeline', kw: 'pipeline deals sales opportunities', run: () => go('/pipeline'), hint: 'g p' },
  { icon: '▭', title: 'Go to Conversations', kw: 'inbox messages conversations chat', run: () => go('/conversations'), hint: 'g i' },
  { icon: '◉', title: 'Go to Customers', kw: 'customers contacts crm', run: () => go('/contacts'), hint: 'g c' },
  { icon: '◎', title: 'Go to Follow-ups', kw: 'followups chase money quotes', run: () => go('/followups'), hint: 'g f' },
  { icon: '⟳', title: 'Go to Automations', kw: 'automations rules workflows', run: () => go('/automations'), hint: 'g u' },
  // Every other screen, under the words people type for it. "Calendar" and "reports" found nothing.
  { icon: '▦', title: 'Go to Calendar', kw: 'calendar schedule due dates month week', run: () => go('/calendar') },
  { icon: '▦', title: 'Go to Job statuses', kw: 'status statuses custom stage column color', run: () => go('/job-statuses') },
  { icon: '▣', title: 'Go to Blanks to order', kw: 'blanks order garments shirts buy purchasing shopping list', run: () => go('/to-order') },
  { icon: '▣', title: 'Go to Purchase orders', kw: 'purchase order po receiving receive supplier purchasing', run: () => go('/purchasing') },
  { icon: '◈', title: 'Go to Studio', kw: 'studio art background remove gang sheet mockup clean', run: () => go('/studio') },
  { icon: '▦', title: 'Go to Run Next', kw: 'run next print ready press queue', run: () => go('/run') },
  { icon: '◈', title: 'Go to Art & proofs', kw: 'art proofs approval waiting', run: () => go('/art') },
  { icon: '▦', title: 'Go to Department queue', kw: 'department queue tasks production', run: () => go('/production') },
  { icon: '▣', title: 'Go to Reports', kw: 'reports sales tax revenue top customers', run: () => go('/reports'), manage: true },
  { icon: '▣', title: 'Go to Books & A/R', kw: 'books receivable aging quickbooks statement owed', run: () => go('/books') },
  { icon: '▣', title: 'Go to Profitability', kw: 'profitability profit margin roi', run: () => go('/roi') },
  { icon: '▤', title: 'Go to Pricing', kw: 'pricing price matrix sheet rates', run: () => go('/pricing') },
  { icon: '▤', title: 'Go to Orders', kw: 'orders tracking', run: () => go('/orders') },
  { icon: '▤', title: 'Go to Merch stores', kw: 'store team merch shop online', run: () => go('/stores') },
  { icon: '⚙', title: 'Bring your data in', kw: 'import printavo csv migrate move', run: () => go('/move-in'), manage: true },
  { icon: '⚙', title: 'Setup & connections', kw: 'setup connect email stripe card payments twilio supplier', run: () => go('/setup'), manage: true },
  { icon: '⚙', title: 'Go to Settings', kw: 'settings config shop preferences', run: () => go('/settings'), hint: 'g ,' },
]

/** Does the command literally contain what was typed (in its name or its keywords)? */
const saysIt = (q, c) => { const n = q.toLowerCase(); return c.title.toLowerCase().includes(n) || ` ${c.kw} `.includes(` ${n}`) }

/** Subsequence fuzzy score: matches "tgldk" → "Toggle dark", rewards start + consecutive hits. */
function fuzzy(query, text) {
  const q = query.toLowerCase(), t = text.toLowerCase()
  if (!q) return 0
  let qi = 0, score = 0, streak = 0, prevMatch = -2
  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) {
      streak = ti === prevMatch + 1 ? streak + 1 : 0
      score += 1 + streak * 2 + (ti === 0 ? 4 : t[ti - 1] === ' ' ? 3 : 0)
      prevMatch = ti; qi++
    }
  }
  return qi === q.length ? score : -1
}

/** The six best commands for what was typed. One that says the word beats any scatter of letters. */
export const matchCommands = (q, manager = true) => COMMANDS.filter((c) => manager || !c.manage)
  .map((c) => ({ ...c, strong: saysIt(q, c), s: Math.max(fuzzy(q, c.title), fuzzy(q, c.kw) - 1) }))
  .filter((x) => x.s >= 0).sort((a, b) => b.strong - a.strong || b.s - a.s).slice(0, 6)

/**
 * The palette is offered as the app's front door — ⌘K from anywhere, the header search button, and
 * `/` — and it was a full-screen overlay with none of the semantics modal() has had since v11.
 * A screen-reader user opening it was told only "edit text, blank": no dialog role, so the page
 * behind was never announced as blocked; the results were plain <div>s, so arrowing through them
 * spoke nothing at all; and Tab walked invisibly out into the sidebar behind a dimmed backdrop
 * where Enter fired whatever it landed on.
 */
export function openSearch() {
  if (box) return
  boxReturnFocus = focusKeeper()
  box = el(`<div class="cmd-bg">
    <div class="cmd" role="dialog" aria-modal="true" aria-label="Search and run commands">
      <div class="cmd-in"><span class="cmd-ico" aria-hidden="true">⌕</span>
        <input id="cmd-q" placeholder="Search or run a command…" autocomplete="off" spellcheck="false"
          role="combobox" aria-expanded="true" aria-controls="cmd-list" aria-autocomplete="list" aria-label="Search or run a command">
        <kbd>esc</kbd></div>
      <div class="cmd-list" id="cmd-list" role="listbox" aria-label="Results"></div>
    </div></div>`)
  document.body.appendChild(box)
  box.addEventListener('mousedown', (e) => { if (e.target === box) closeSearch() })
  const input = $('#cmd-q', box)
  // The palette is Arrow-driven and its only focusable control is the input, so trapTab's
  // first/last wrap collapses to "stay here" — which is exactly right, and is the same rule
  // rather than a second one.
  box.addEventListener('keydown', (e) => trapTab(box, e))

  const draw = () => {
    if (!items.length) {
      $('#cmd-list', box).innerHTML = '<div class="cmd-empty">No matches</div>'
      input.setAttribute('aria-activedescendant', '')
      return
    }
    $('#cmd-list', box).innerHTML = items.map((r, i) => `<div class="cmd-i ${i === cursor ? 'on' : ''}" role="option" id="cmd-i-${i}" aria-selected="${i === cursor}" data-i="${i}">
      <span class="ci" aria-hidden="true">${r.icon}</span>
      <div class="ct"><div class="c1">${esc(r.title)}</div>${r.sub ? `<div class="c2">${esc(r.sub)}</div>` : ''}</div>
      ${r.hint ? `<span class="cmd-hintkey">${r.hint.split(' ').map((k) => `<kbd>${esc(k)}</kbd>`).join('')}</span>` : `<span class="cty">${r.type || 'go'}</span>`}</div>`).join('')
    // The highlight is drawn with a class; aria-activedescendant is how a screen reader is told
    // which row that class is on, so Arrow-Down actually reads the next result out.
    input.setAttribute('aria-activedescendant', `cmd-i-${cursor}`)
  }
  // Bound ONCE: #cmd-list outlives every draw(), and binding inside it stacked a listener per
  // keystroke — so one click on "Toggle light / dark" after typing five letters toggled it five times.
  on($('#cmd-list', box), '[data-i]', (_e, t) => pick(+t.dataset.i))

  // Default view: the commands a shop reaches for most.
  const showDefault = () => {
    items = COMMANDS.slice(0, 6).map((c) => ({ ...c, isCmd: true }))
    cursor = 0; draw()
  }

  const pick = (i) => {
    const r = items[i]; if (!r) return
    closeSearch()
    if (r.isCmd) r.run(); else go(r.href)
  }

  let timer
  input.oninput = () => {
    clearTimeout(timer)
    const q = input.value.trim()
    if (!q) return showDefault()
    // Commands match instantly and locally; entities stream in from the server.
    const cmds = matchCommands(q, window.__me?.can_manage !== false).map((c) => ({ ...c, isCmd: true }))
    items = cmds; cursor = 0; draw()
    timer = setTimeout(async () => {
      const mine = ++seq
      try {
        const rows = await api.get(`/api/search?q=${encodeURIComponent(q)}`)
        if (mine !== seq || input.value.trim() !== q) return
        // A name somebody typed is nearly always a record. "dana" used to list DTF Resize, Screen
        // print capacity and New opportunity — scattered-letter matches — above the customer Dana.
        // Commands that actually contain what was typed still lead; the loose ones follow the records.
        items = [...cmds.filter((c) => c.strong), ...rows, ...cmds.filter((c) => !c.strong)]; cursor = 0; draw()
      } catch { /* keep the commands even if search fails */ }
    }, 120)
  }

  input.onkeydown = (e) => {
    if (e.key === 'Escape') return closeSearch()
    if (e.key === 'ArrowDown') { e.preventDefault(); cursor = Math.min(cursor + 1, items.length - 1); draw(); scrollTo() }
    if (e.key === 'ArrowUp') { e.preventDefault(); cursor = Math.max(cursor - 1, 0); draw(); scrollTo() }
    if (e.key === 'Enter') { e.preventDefault(); pick(cursor) }
  }
  const scrollTo = () => $('.cmd-i.on', box)?.scrollIntoView({ block: 'nearest' })

  showDefault()
  input.focus()
}

export function closeSearch() {
  const back = boxReturnFocus
  boxReturnFocus = null
  box?.remove(); box = null; items = []; cursor = 0
  back?.()
}

/** ⌘K / Ctrl-K anywhere. (`/` and other keys are handled by the keyboard system.) */
export function wireSearchHotkey() {
  window.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); box ? closeSearch() : openSearch() }
  })
}
