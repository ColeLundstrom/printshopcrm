/** Copy a saved fee into this document. Later preset changes never reprice the document. */
export function feeLineSnapshot(preset) {
  return { description: preset.name, detail: preset.description, qty: 1, unit_price: preset.amount, taxable: preset.taxable }
}
