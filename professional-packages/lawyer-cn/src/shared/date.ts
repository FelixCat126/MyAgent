interface CivilDate {
  year: number;
  month: number;
  day: number;
}

function floorDiv(left: number, right: number): number {
  return Math.floor(left / right);
}

function parseCivilDate(value: string): CivilDate {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) throw new Error(`日期必须使用 YYYY-MM-DD：${value}`);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (month < 1 || month > 12 || day < 1 || day > days[month - 1]) throw new Error(`无效日期：${value}`);
  return { year, month, day };
}

/** Days since 1970-01-01 using civil calendar arithmetic, with no host timezone. */
export function daysFromIsoDate(value: string): number {
  const { year: inputYear, month, day } = parseCivilDate(value);
  const year = inputYear - (month <= 2 ? 1 : 0);
  const era = floorDiv(year, 400);
  const yearOfEra = year - era * 400;
  const adjustedMonth = month + (month > 2 ? -3 : 9);
  const dayOfYear = floorDiv(153 * adjustedMonth + 2, 5) + day - 1;
  const dayOfEra = yearOfEra * 365 + floorDiv(yearOfEra, 4) - floorDiv(yearOfEra, 100) + dayOfYear;
  return era * 146097 + dayOfEra - 719468;
}

export function isoDateFromDays(input: number): string {
  if (!Number.isSafeInteger(input)) throw new Error('日期序数无效');
  let days = input + 719468;
  const era = floorDiv(days, 146097);
  const dayOfEra = days - era * 146097;
  const yearOfEra = floorDiv(dayOfEra - floorDiv(dayOfEra, 1460) + floorDiv(dayOfEra, 36524) - floorDiv(dayOfEra, 146096), 365);
  let year = yearOfEra + era * 400;
  const dayOfYear = dayOfEra - (365 * yearOfEra + floorDiv(yearOfEra, 4) - floorDiv(yearOfEra, 100));
  const adjustedMonth = floorDiv(5 * dayOfYear + 2, 153);
  const day = dayOfYear - floorDiv(153 * adjustedMonth + 2, 5) + 1;
  const month = adjustedMonth + (adjustedMonth < 10 ? 3 : -9);
  year += month <= 2 ? 1 : 0;
  days = 0;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function addDaysToIsoDate(value: string, days: number): string {
  if (!Number.isSafeInteger(days)) throw new Error('日期偏移必须是整数');
  return isoDateFromDays(daysFromIsoDate(value) + days);
}

/** 0 is Sunday, matching Date#getUTCDay. */
export function isoWeekday(value: string): number {
  const days = daysFromIsoDate(value);
  return ((days + 4) % 7 + 7) % 7;
}
