import { validPercent } from '../public/js/shared/fee-presets.js'

function validPrice(p) {
  if (p.kind === undefined) return Number.isFinite(p.amount) && p.amount >= 0 && p.amount <= 1_000_000
  return p.kind === 'percent' && validPercent(p.rate) && Number.isFinite(p.minimum) &&
    p.minimum >= 0 && p.minimum <= 1_000_000 && typeof p.after_discounts === 'boolean'
}

/** Shop-owned fees. Applied lines are price snapshots, never links to a mutable preset. */
export const MAX_FEE_PRESETS = 100

export function readFeePresets(raw) {
  const items = JSON.parse(raw || '[]')
  if (!Array.isArray(items) || items.length > MAX_FEE_PRESETS || items.some((p) =>
    !p || !Number.isSafeInteger(p.id) || p.id < 1 || typeof p.name !== 'string' ||
    typeof p.description !== 'string' || !validPrice(p) ||
    typeof p.taxable !== 'boolean' || typeof p.archived !== 'boolean')) {
    throw new Error('Stored fee presets need repair; no changes were made.')
  }
  if (new Set(items.map((p) => p.id)).size !== items.length) throw new Error('Stored fee presets need repair; no changes were made.')
  return items
}

export function feePresetInput(input, current = null, digits = 2) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Enter a fee name and amount.')
  if (input.name !== undefined && typeof input.name !== 'string') throw new Error('Fee name must be text.')
  if (input.description !== undefined && typeof input.description !== 'string') throw new Error('Fee description must be text.')
  const name = String(input.name ?? current?.name ?? '').trim()
  const description = String(input.description ?? current?.description ?? '').trim()
  const kind = input.kind === undefined ? (current?.kind || 'flat') : input.kind
  if (!['flat', 'percent'].includes(kind)) throw new Error('Choose a flat or percentage fee.')
  const percent = kind === 'percent'
  if (percent ? input.amount !== undefined : ['rate', 'minimum', 'after_discounts'].some(k => input[k] !== undefined))
    throw new Error('Fee fields do not match the chosen type.')
  const key = percent ? 'minimum' : 'amount'
  const amountRaw = input[key] === undefined ? (current?.[key] ?? (percent ? 0 : undefined)) : input[key]
  const amount = typeof amountRaw === 'number' || typeof amountRaw === 'string' && amountRaw.trim()
    ? Number(amountRaw) : NaN
  const changedAmount = !current || input[key] !== undefined
  if (!name || name.length > 80 || /[\u0000-\u001f]/.test(name)) throw new Error('Fee name must be 1–80 characters without control characters.')
  if (description.length > 240 || /[\u0000-\u001f]/.test(description)) throw new Error('Fee description must be at most 240 characters without control characters.')
  const scale = 10 ** digits
  if (!Number.isFinite(amount) || amount < 0 || amount > 1_000_000 || changedAmount && Math.abs(amount * scale - Math.round(amount * scale)) > 1e-6)
    throw new Error(`Fee amount must be between 0 and 1,000,000 with at most ${digits} decimal places for this shop currency.`)
  const taxable = input.taxable ?? current?.taxable ?? false
  const archived = input.archived ?? current?.archived ?? false
  if (typeof taxable !== 'boolean' || typeof archived !== 'boolean') throw new Error('Taxable and archived must be true or false.')
  const value = changedAmount ? Math.round(amount * scale) / scale : amount
  if (!percent) return { name, description, amount: value, taxable, archived }
  const raw = input.rate === undefined ? current?.rate : input.rate
  const rate = typeof raw === 'string' ? Number(raw) : raw
  if (!validPercent(rate)) throw new Error('Enter a percentage from 0.01 to 100 with up to two decimal places.')
  const after_discounts = input.after_discounts === undefined ? (current?.after_discounts ?? false) : input.after_discounts
  if (typeof after_discounts !== 'boolean') throw new Error('Choose whether to subtract discounts.')
  return { name, description, kind, rate, minimum: value, after_discounts, taxable, archived }
}

export function createFeePreset(items, input, digits = 2) {
  if (items.length >= MAX_FEE_PRESETS) throw new Error(`A shop can save at most ${MAX_FEE_PRESETS} fee presets.`)
  const preset = feePresetInput(input, null, digits)
  if (items.some((p) => p.name.toLowerCase() === preset.name.toLowerCase())) throw new Error('A fee with that name already exists.')
  const id = Math.max(0, ...items.map((p) => p.id)) + 1
  return { ...preset, id }
}

export function updateFeePreset(items, id, input, digits = 2) {
  const current = items.find((p) => p.id === id)
  if (!current) return null
  const preset = { ...feePresetInput(input, current, digits), id }
  if (items.some((p) => p.id !== id && p.name.toLowerCase() === preset.name.toLowerCase())) throw new Error('A fee with that name already exists.')
  return preset
}
