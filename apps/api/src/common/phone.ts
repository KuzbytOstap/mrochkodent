/**
 * Зводить номер до E.164. Місцевий український запис (0XXXXXXXXX або
 * 380XXXXXXXXX) доповнюється до +380. Повертає null, якщо номер некоректний.
 */
export function normalizePhone(raw: string): string | null {
  let value = raw.replace(/[\s().-]/g, '');
  if (/^0\d{9}$/.test(value)) value = `+38${value}`;
  else if (/^380\d{9}$/.test(value)) value = `+${value}`;
  if (!/^\+[1-9]\d{7,14}$/.test(value)) return null;
  if (value.startsWith('+380') && value.length !== 13) return null;
  return value;
}
