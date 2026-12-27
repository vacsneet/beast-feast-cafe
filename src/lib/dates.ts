const IST_TZ = "Asia/Kolkata";

/** Returns today's date in YYYY-MM-DD format in Asia/Kolkata timezone */
export function getTodayIST(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: IST_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/** Shifts a YYYY-MM-DD string by N days */
export function shiftDate(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

/** Formats number as Indian Rupee currency */
export function formatINR(value: number | string, decimals = 2): string {
  const num = Number(value) || 0;
  const formatted = new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: Math.abs(num % 1) < 0.005 ? 0 : decimals,
    maximumFractionDigits: decimals,
  }).format(Math.abs(num));
  return `${num < 0 ? "-" : ""}₹${formatted}`;
}

/** Formats numeric quantity without noisy trailing zeroes */
export function formatQty(value: number | string): string {
  const num = Number(value);
  if (!Number.isFinite(num)) return "0";
  return Number.isInteger(num)
    ? num.toLocaleString("en-IN")
    : Number(num.toFixed(2)).toLocaleString("en-IN", {
        minimumFractionDigits: 0,
        maximumFractionDigits: 2,
      });
}

/** Formats YYYY-MM-DD or timestamp into readable short date */
export function formatDateShort(input: string): string {
  if (!input) return "";
  const datePart = input.slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(datePart);
  if (!match) return input;
  const [, y, m, d] = match;
  const dt = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(dt);
}

/** Formats ISO timestamp in IST */
export function formatDateTimeIST(input: string): string {
  if (!input) return "";
  const dt = new Date(input);
  if (Number.isNaN(dt.getTime())) return input;
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: IST_TZ,
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(dt);
}

export function isValidDateStr(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}
