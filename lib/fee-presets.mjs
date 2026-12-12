/** Shop-owned flat fees. Applied lines are price snapshots, never links to a mutable preset. */
export const MAX_FEE_PRESETS = 100

export function readFeePresets(raw) {
  const items = JSON.parse(raw || '[]')
  if (!Array.isArray(items) || items.length > MAX_FEE_PRESETS || items.some((p) =>
    !p || !Number.isSafeInteger(p.id) || p.id < 1 || typeof p.name !== 'string' ||
    typeof p.description !== 'string' || !Number.isFinite(p.amount) ||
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
  const amountRaw = input.amount ?? current?.amount
  const amount = typeof amountRaw === 'number' || typeof amountRaw === 'string' && amountRaw.trim()
    ? Number(amountRaw) : NaN
  const changedAmount = !current || input.amount !== undefined
  if (!name || name.length > 80 || /[\u0000-\u001f]/.test(name)) throw new Error('Fee name must be 1–80 characters without control characters.')
  if (description.length > 240 || /[\u0000-\u001f]/.test(description)) throw new Error('Fee description must be at most 240 characters without control characters.')
  const scale = 10 ** digits
  if (!Number.isFinite(amount) || amount < 0 || amount > 1_000_000 || changedAmount && Math.abs(amount * scale - Math.round(amount * scale)) > 1e-6)
    throw new Error(`Fee amount must be between 0 and 1,000,000 with at most ${digits} decimal places for this shop currency.`)
  const taxable = input.taxable ?? current?.taxable ?? false
  const archived = input.archived ?? current?.archived ?? false
  if (typeof taxable !== 'boolean' || typeof archived !== 'boolean') throw new Error('Taxable and archived must be true or false.')
  return { name, description, amount: changedAmount ? Math.round(amount * scale) / scale : amount, taxable, archived }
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
