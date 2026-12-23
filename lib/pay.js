// Yearly pay as { currency, min, max } in whole units of the currency. Shared with the interface.

// Units per euro. European Central Bank euro reference rates of 22 December 2026.
// The bank lists no dirham. It is fixed at 3.6725 to the US dollar.
const perEuro = { INR: 99.1975, USD: 1.0690, EUR: 1, GBP: 0.83609, SGD: 1.3909, AED: 1.0690 * 3.6725, CAD: 1.5345, AUD: 1.6458 };
export const ratesDate = '22 December 2026';
export const currencies = Object.keys(perEuro);
// Pay in rupees is typed and read in lakhs, any other in thousands.
export const unitOf = currency => currency === 'INR' ? { name: 'lakh', size: 100000 } : { name: 'thousand', size: 1000 };

const money = (currency, value, options) => new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US',
  { style: 'currency', currency, minimumFractionDigits: 0, maximumFractionDigits: 5, ...options }).format(value);
const range = ({ min, max }, write) => write(min) + (max === null ? ' a year or more' : `${max === min ? '' : ' to ' + write(max)} a year`);

export const fullPay = pay => range(pay, value => money(pay.currency, value));
// Short, and exact unless `rounded`.
export function payText(pay, rounded) {
  const options = rounded ? { maximumSignificantDigits: 3 } : {};
  return range(pay, value => pay.currency === 'INR' ? money('INR', value / 100000, options) + ' lakh' : money(pay.currency, value, { notation: 'compact', ...options }));
}

const symbols = { '₹': ['INR'], $: ['USD', 'CAD', 'AUD', 'SGD'], '€': ['EUR'], '£': ['GBP'] };
// What a YC posting states, or null. Without K or M a figure is not a yearly amount.
export function readPay(text) {
  const [, symbol, low, lowUnit, high = low, highUnit = lowUnit, code] =
    /^([₹$€£])(\d+(?:\.\d+)?)([KM])(?:\s*[-–]\s*\1(\d+(?:\.\d+)?)([KM]))?(?:\s+([A-Z]{3}))?$/.exec(typeof text === 'string' ? text.trim() : '') ?? [];
  const currency = code ?? symbols[symbol]?.[0];
  if (!symbols[symbol]?.includes(currency)) return null;
  const [min, max] = [[low, lowUnit], [high, highUnit]].map(([n, unit]) => Math.round(n * { K: 1e3, M: 1e6 }[unit])).sort((a, b) => a - b);
  return max ? { currency, min, max } : null;
}

// Where published pay lies against expected pay. `about` is the published range in the expected currency, when that is another one.
export function comparePay(published, expected) {
  if (!expected) return;
  if (!published) return { place: 'unknown' };
  const { currency } = expected, same = published.currency === currency;
  const convert = value => same ? value : Math.round(value / perEuro[published.currency] * perEuro[currency]);
  const about = { currency, min: convert(published.min), max: convert(published.max) }, spare = same ? 0 : 0.1;
  const place = about.max < expected.min * (1 - spare) ? 'below' : expected.max !== null && about.min > expected.max * (1 + spare) ? 'above' : 'in';
  return { place, ...!same && { about } };
}

// Why this is not usable expected pay, or undefined. Null means none.
export function payError(pay) {
  if (pay === null) return;
  if (typeof pay !== 'object' || !currencies.includes(pay.currency)) return 'Choose one of the listed currencies for your expected pay.';
  const { currency, min, max } = pay, unit = unitOf(currency), most = unit.size * (currency === 'INR' ? 1000 : 10000);
  const amounts = max === null ? [min] : [min, max];
  if (!amounts.every(Number.isSafeInteger)) return 'Give your expected pay in whole amounts.';
  if (amounts.some(n => n < 1)) return 'Expected pay must be more than zero.';
  if (amounts.some(n => n > most)) return `Expected pay can be up to ${money(currency, most)} a year. Type it in ${unit.name}s.`;
  if (max !== null && max < min) return 'The maximum is under the minimum. Raise it, or leave it blank.';
}

// The form's text as { pay } or { error }.
export function typedPay({ currency, min, max }) {
  const texts = [min.trim(), max.trim()];
  if (!texts.some(Boolean)) return { pay: null };
  if (!texts[0]) return { error: 'Give a minimum too, or clear both to leave expected pay out.' };
  if (!texts.every(text => /^(\d+\.?\d*|\.\d+)?$/.test(text))) return { error: 'Use digits only, such as 7.5.' };
  const [low, high] = texts.map(text => text ? Math.round(text * unitOf(currency).size) : null);
  const pay = { currency, min: low, max: high }, error = payError(pay);
  return error ? { error } : { pay };
}
