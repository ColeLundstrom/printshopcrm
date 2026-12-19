import { computeTotals, lineAmount, moneyDigits, raiseToSubtotal, sizeTotal } from './pricing.js'

export function validPercent(rate) {
  return Number.isFinite(rate) && rate >= 0.01 && rate <= 100 &&
    Math.round(rate * 100) / 100 === rate
}

export function feeLabel(p, money) {
  if (p.kind !== 'percent') return money(p.amount)
  return p.rate + '% of sized items' + (p.after_discounts ? ' after discounts' : ' before discounts') +
    (p.minimum ? ' · ' + money(p.minimum) + ' minimum' : '')
}

// Calculate once per edit, in minor units. Other charges never compound. A zero base
// cannot trigger a minimum. Existing saved documents use their stored prices on reads.
export function pricePercentageFees(items, upcharges) {
  if (!items.some(it => it?.fee_rule != null)) return []
  const scale = 10 ** moneyDigits()
  let garments = 0, credits = 0
  const fees = []
  for (const [index, it] of items.entries()) {
    if (it?.fee_rule != null) {
      const rule = it.fee_rule
      if (it.qty !== 1 || it.quantity != null || it.sizes || it.matrix || it.decoration_pricing ||
          !validPercent(rule.rate) || !Number.isFinite(rule.minimum) || rule.minimum < 0 ||
          rule.minimum > 1_000_000 || Math.round(rule.minimum * scale) / scale !== rule.minimum ||
          typeof rule.after_discounts !== 'boolean') {
        throw new Error('Check the percentage, minimum and quantity on the fee line.')
      }
      fees.push({ index, rule })
    } else if (it) {
      const amount = Math.round(lineAmount(it, upcharges) * scale)
      if (amount < 0) credits += amount
      else if (it.sizes && sizeTotal(it.sizes) > 0) garments += amount
    }
  }
  if (!Number.isSafeInteger(garments) || !Number.isSafeInteger(credits)) throw new Error('Fee base is too large.')
  return fees.map(({ index, rule }) => {
    const base = Math.max(0, garments + (rule.after_discounts ? credits : 0))
    const basisPoints = Math.round(rule.rate * 100)
    const percent = Number((BigInt(base) * BigInt(basisPoints) + 5000n) / 10000n)
    const minimum = base ? Math.round(rule.minimum * scale) : 0
    return { index, base: base / scale, amount: Math.max(minimum, percent) / scale, minimumApplied: minimum > percent }
  })
}

// The margin tool raises garment prices. As those prices rise, the percentage fee
// may cover some of the gap. Search for the smallest raise that reaches the target.
export function raiseWithFees(items, target, up) {
  let plan = raiseToSubtotal(items, target, up)
  if (!plan || !items.some(it => it.fee_rule)) return plan
  let low = computeTotals(items, 0, up).subtotal
  let high = target
  for (let n = 0; n < 40 && high - low > 0.001; n++) {
    const mid = (low + high) / 2
    const candidate = raiseToSubtotal(items, mid, up)
    if (!candidate) break
    const preview = items.map(it => ({ ...it }))
    for (const change of candidate.changes) preview[change.index].unit_price = change.to
    for (const fee of pricePercentageFees(preview, up)) preview[fee.index].unit_price = fee.amount
    if (computeTotals(preview, 0, up).subtotal >= target) {
      high = mid
      plan = candidate
    } else low = mid
  }
  return plan
}

/** Copy a saved fee into this document. Later preset changes never reprice the document. */
export function feeLineSnapshot(preset) {
  const line = { description: preset.name, detail: preset.description, qty: 1, unit_price: preset.amount, taxable: preset.taxable }
  if (preset.kind === 'percent') {
    line.unit_price = 0
    line.fee_rule = { rate: preset.rate, minimum: preset.minimum, after_discounts: preset.after_discounts }
  }
  return line
}
