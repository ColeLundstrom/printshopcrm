import { all, get, run, tx, now, JOB_STAGE_KEYS } from './db.mjs'

/** Named colors, not hex: each has a light and a dark value in public/css/job-status.css. */
export const STATUS_COLORS = ['gray', 'blue', 'teal', 'green', 'amber', 'orange', 'red', 'pink', 'violet']
export const MAX_STATUSES = 40

/** Offered, never installed: a shop that wants none of these starts with none of these. */
export const SUGGESTED_STATUSES = [
  { name: 'Waiting on blanks', color: 'amber', stage: 'prepress' },
  { name: 'Screens to burn', color: 'violet', stage: 'prepress' },
  { name: 'Ready to print', color: 'green', stage: 'prepress' },
  { name: 'On press', color: 'blue', stage: 'production' },
  { name: 'Ready for pickup', color: 'teal', stage: 'shipping' },
]

const bad = (message, code = 'bad_job_status', status = 400) => Object.assign(new Error(message), { status, code, expose: true })
const stageRank = `CASE stage ${JOB_STAGE_KEYS.map((k, i) => `WHEN '${k}' THEN ${i}`).join(' ')} ELSE 99 END`

export const listStatuses = () => all(`SELECT id,name,color,stage FROM shop_job_statuses ORDER BY ${stageRank},position,id`)

/** job_id → { id, name, color, stage } for every marked job, or for the ones asked about. */
export function statusMarks(jobId = null) {
  const rows = all(`SELECT m.job_id,s.id,s.name,s.color,s.stage FROM job_status_marks m
    JOIN shop_job_statuses s ON s.id=m.status_id JOIN jobs j ON j.id=m.job_id
    WHERE s.stage=j.stage${jobId == null ? '' : ' AND m.job_id=?'}`, ...(jobId == null ? [] : [jobId]))
  return new Map(rows.map(({ job_id, ...s }) => [job_id, s]))
}

export const statusesWithCounts = () => {
  const counts = new Map(all("SELECT m.status_id AS id,COUNT(*) AS n FROM job_status_marks m JOIN jobs j ON j.id=m.job_id WHERE j.status='active' GROUP BY m.status_id").map((r) => [r.id, r.n]))
  return listStatuses().map((s) => ({ ...s, jobs: counts.get(s.id) || 0 }))
}

/**
 * Replace the whole list in one go, in the order given. Rows keep their id when the caller sends
 * it, so renaming a status renames it on every job wearing it. A row left out is deleted, and the
 * jobs that wore it stay where they are on the board without it.
 */
export function saveStatuses(rows) {
  if (!Array.isArray(rows)) throw bad('Send the statuses as a list.')
  if (rows.length > MAX_STATUSES) throw bad(`Keep it to ${MAX_STATUSES} statuses or fewer.`)
  const seen = new Set(), ids = new Set()
  const clean = rows.map((r, i) => {
    if (!r || typeof r !== 'object' || Array.isArray(r)) throw bad(`Status ${i + 1} is not readable.`)
    if (typeof r.name !== 'string') throw bad(`Give status ${i + 1} a name.`)
    const name = r.name.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()
    if (!name) throw bad(`Give status ${i + 1} a name.`)
    if (name.length > 40) throw bad(`“${name.slice(0, 40)}…” is too long. Use 40 characters or fewer.`)
    if (!JOB_STAGE_KEYS.includes(r.stage)) throw bad(`Choose which column “${name}” belongs in.`)
    if (!STATUS_COLORS.includes(r.color)) throw bad(`Choose a color for “${name}”.`)
    const key = name.toLowerCase()
    if (seen.has(key)) throw bad(`You already have a status called “${name}”.`)
    seen.add(key)
    let id = null
    if (r.id != null) {
      id = Number(r.id)
      if (!Number.isSafeInteger(id) || id < 1 || ids.has(id)) throw bad(`“${name}” has a bad id.`)
      ids.add(id)
    }
    return { id, name, color: r.color, stage: r.stage }
  })
  return tx(() => {
    const existing = new Map(all('SELECT id,stage FROM shop_job_statuses').map((s) => [s.id, s]))
    for (const s of clean) if (s.id && !existing.has(s.id)) throw bad('The statuses changed in another window. Reopen this page and try again.', 'status_list_changed', 409)
    for (const id of existing.keys()) if (!ids.has(id)) { run('DELETE FROM job_status_marks WHERE status_id=?', id); run('DELETE FROM shop_job_statuses WHERE id=?', id) }
    clean.forEach((s, i) => {
      if (!s.id) return run('INSERT INTO shop_job_statuses(name,color,stage,position,created_at) VALUES(?,?,?,?,?)', s.name, s.color, s.stage, i, now())
      run('UPDATE shop_job_statuses SET name=?,color=?,stage=?,position=? WHERE id=?', s.name, s.color, s.stage, i, s.id)
      // Moving a status to another column must not drag jobs across the board behind the shop's
      // back. The jobs stay put, and simply stop wearing it.
      if (existing.get(s.id).stage !== s.stage) run('DELETE FROM job_status_marks WHERE status_id=? AND job_id IN (SELECT id FROM jobs WHERE stage IS NOT ?)', s.id, s.stage)
    })
    return statusesWithCounts()
  })
}

export function findStatus(id) {
  const n = Number(id)
  if (!Number.isSafeInteger(n) || n < 1) throw bad('Choose a status from the list.')
  const s = get('SELECT id,name,color,stage FROM shop_job_statuses WHERE id=?', n)
  if (!s) throw bad('That status no longer exists. Refresh and choose another.', 'status_not_found', 404)
  return s
}

/** Returns true when this changed anything. The caller has already moved the job to status.stage. */
export function markJob(jobId, statusId, by = '') {
  const cur = get('SELECT status_id FROM job_status_marks WHERE job_id=?', jobId)?.status_id ?? null
  if (cur === (statusId ?? null)) return false
  if (statusId == null) run('DELETE FROM job_status_marks WHERE job_id=?', jobId)
  else run(`INSERT INTO job_status_marks(job_id,status_id,set_by,set_at) VALUES(?,?,?,?)
    ON CONFLICT(job_id) DO UPDATE SET status_id=excluded.status_id,set_by=excluded.set_by,set_at=excluded.set_at`, jobId, statusId, String(by || '').slice(0, 120), now())
  return true
}

