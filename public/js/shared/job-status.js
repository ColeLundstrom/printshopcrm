import { api, esc } from '../core.js'

/**
 * The one control for "where is this job": the seven columns with the shop's own statuses under
 * the column each belongs to. The board card, the job page and the calendar all read it, so a
 * status looks and behaves the same everywhere. Values are `stage:<key>` or `status:<id>`.
 */
export const statusValue = (j) => (j.shop_status ? `status:${j.shop_status.id}` : `stage:${j.stage}`)

export const statusOptions = (stages, statuses, j) => stages.map((s) => {
  const now = statusValue(j)
  const own = statuses.filter((x) => x.stage === s.key)
  return `<option value="stage:${s.key}"${now === `stage:${s.key}` ? ' selected' : ''}>${esc(s.label)}</option>${own
    .map((x) => `<option value="status:${x.id}"${now === `status:${x.id}` ? ' selected' : ''}>\u00a0\u00a0\u00a0${esc(x.name)}</option>`).join('')}`
}).join('')

export const statusChip = (s) => (s ? `<span class="jst jst-${esc(s.color)}">${esc(s.name)}</span>` : '')

/** Which column a choice lands in, before it is saved: the job page asks about risky moves first. */
export const stageOfChoice = (value, statuses, fallback = '') => (value.startsWith('stage:') ? value.slice(6)
  : statuses.find((s) => `status:${s.id}` === value)?.stage || fallback)

/** Save a choice. Picking the plain column a job is already in means "take the status off". */
export function saveJobStatus(j, value) {
  if (value.startsWith('status:')) return api.put(`/api/jobs/${j.id}/status`, { status_id: Number(value.slice(7)) })
  const stage = value.slice(6)
  return stage === j.stage ? api.put(`/api/jobs/${j.id}/status`, { status_id: null }) : api.patch(`/api/jobs/${j.id}/stage`, { stage })
}
