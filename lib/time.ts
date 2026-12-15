// All user-facing times are shown in IST. Using an explicit timeZone keeps
// server and client renders identical (no hydration mismatch).
export const TZ = "Asia/Kolkata";

const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-IN", { timeZone: TZ, ...opts });

const timeFmt = fmt({ hour: "numeric", minute: "2-digit", hour12: true });
const clockFmt = fmt({ hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
const dayFmt = fmt({ weekday: "short", day: "numeric", month: "short" });
const shortDateFmt = fmt({ day: "numeric", month: "short" });
const ymdFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });

export const fmtTime = (d: string | Date) => timeFmt.format(new Date(d)).toUpperCase();
export const fmtClock = (d: string | Date) => clockFmt.format(new Date(d));
export const fmtDay = (d: string | Date) => dayFmt.format(new Date(d));
export const fmtShortDate = (d: string | Date) => shortDateFmt.format(new Date(d));
export const ymdIST = (d: string | Date) => ymdFmt.format(new Date(d));
export const isTodayIST = (d: string | Date) => ymdIST(d) === ymdIST(new Date());

export function fmtDuration(sec: number) {
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  if (m >= 60) return `${Math.floor(m / 60)}h ${m % 60}m`;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export function fmtRelative(d: string | Date, now = Date.now()) {
  const diff = Math.round((new Date(d).getTime() - now) / 60000);
  const abs = Math.abs(diff);
  const unit = abs < 60 ? `${abs}m` : abs < 1440 ? `${Math.round(abs / 60)}h` : `${Math.round(abs / 1440)}d`;
  return diff >= 0 ? `in ${unit}` : `${unit} ago`;
}

export function fmtCompact(n: number) {
  return new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n);
}

export function fmtNumber(n: number) {
  return new Intl.NumberFormat("en-IN").format(Math.round(n));
}
