// All money maths is done in integer paise to avoid floating-point errors.
// Values are stored as NUMERIC(10,2) and returned to clients as "123.45" strings.

export function toPaise(value) {
  if (value === null || value === undefined || value === '') return 0;
  return Math.round(Number(value) * 100);
}

export function fromPaise(paise) {
  return (Math.round(paise) / 100).toFixed(2);
}

/** price (string) × quantity (number, may be fractional e.g. 0.5 kg) → paise */
export function lineTotalPaise(unitPrice, quantity) {
  return Math.round(toPaise(unitPrice) * Number(quantity));
}
