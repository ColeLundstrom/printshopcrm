/**
 * The things a shop actually comes here to do, in its own words.
 *
 * The sidebar is a map of the product; this is the list of verbs. Home leads with it and the "New"
 * button in the top bar opens it on every screen, so "I want to make a mockup" is one click from
 * anywhere instead of a hunt through Job Board → job → art card. Each entry lands on a guided
 * screen that asks one question at a time, not on a blank form.
 */
export const TASKS = [
  { key: 'estimate', href: '#/do/estimate', ico: 'estimates', title: 'Make an estimate', sub: 'Pick the customer and the shirts. We do the math.', primary: true },
  { key: 'studio', href: '#/studio', ico: 'studio', title: 'Fix art and make a mockup', sub: 'Drop a logo. Clean it, size it, mock it up, gang it.', primary: true, pro: true },
  { key: 'mockup', href: '#/do/mockup', ico: 'art', title: 'Mock up on your own photo', sub: 'Put their artwork on a product photo.', pro: true },
  { key: 'followups', href: '#/auto-follow-ups', ico: 'followups', title: 'Automatic follow-ups', sub: 'Chase quotes, proofs and invoices for you.', primary: true, manage: true },
  { key: 'invoice', href: '#/do/invoice', ico: 'invoices', title: 'Bill a customer', sub: 'Turn an approved estimate into an invoice.' },
  { key: 'newjob', href: '#/do/job', ico: 'orders', title: 'Start a job', sub: 'No quote needed. Straight onto the board.', pro: true },
  { key: 'customer', href: '#/contacts?new=1', ico: 'customers', title: 'Add a customer', sub: 'Name and email is enough.' },
  { key: 'store', href: '#/stores?new=1', ico: 'products', title: 'Open a team store', sub: 'Share a link. Everyone picks their size.', pro: true },
  { key: 'job', href: '#/board', ico: 'board', title: 'Check on a job', sub: 'See where every order is.', pro: true },
  { key: 'paid', href: '#/followups', ico: 'invoices', title: 'See who owes you', sub: 'Quotes waiting and invoices unpaid.' },
  { key: 'messages', href: '#/conversations', ico: 'conversations', title: 'Reply to customers', sub: 'Texts, emails and web chats in one inbox.', pro: true },
]

/** The tasks this edition and this person can actually finish. */
export function tasksFor(me = {}, edition = 'pro') {
  return TASKS.filter((t) => !(t.pro && edition === 'lite') && !(t.manage && me.can_manage === false))
}

const tile = (t) => `<a class="task-tile${t.primary ? ' primary' : ''}" href="${t.href}" data-task="${t.key}">
  <span class="task-ic"><svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><use href="#i-${t.ico}"></use></svg></span>
  <span class="task-t">${t.title}</span>
  <span class="task-s">${t.sub}</span>
</a>`

/** The big three, then the rest as smaller tiles. */
export function taskTiles(me, edition, { compact = false } = {}) {
  const list = tasksFor(me, edition)
  const big = list.filter((t) => t.primary), small = list.filter((t) => !t.primary)
  // Home with work waiting shows the three everyday tiles only; the rest are one click away under
  // the New button, which opens this same list on every screen.
  if (compact) return `<div class="task-grid small">${big.map(tile).join('')}</div>
    ${small.length ? `<p class="dim" style="margin:var(--sp-4) 0 0;font-size:var(--fs-sm)"><button type="button" class="link" data-more-tasks style="background:none;border:0;padding:0;color:var(--accent-ink,var(--accent));cursor:pointer;font:inherit">${small.length} more things you can do →</button></p>` : ''}`
  return `<div class="task-grid big">${big.map(tile).join('')}</div>
    ${small.length ? `<div class="task-grid small">${small.map(tile).join('')}</div>` : ''}`
}
