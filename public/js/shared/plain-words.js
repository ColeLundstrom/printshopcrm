/**
 * Print-shop shorthand said in plain words. "2/0 Front + 1/0 Back" is how an old hand writes ink
 * colors per side; to a customer, or somebody in their first week at the front desk, it is noise.
 * Display only. The stored line, the PDF and the work ticket keep the shop's own wording.
 */
export const plainPrintSpec = (text) => String(text ?? '')
  .replace(/\b(\d{1,2})\/0\s+(?=[A-Za-z])/g, (_m, n) => `${n}-color `)
  .replace(/\bunderbase incl\./gi, 'white underbase included')
