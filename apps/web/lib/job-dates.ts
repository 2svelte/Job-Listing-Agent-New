const units = [
  { name: "year", seconds: 365 * 24 * 60 * 60 },
  { name: "month", seconds: 30 * 24 * 60 * 60 },
  { name: "week", seconds: 7 * 24 * 60 * 60 },
  { name: "day", seconds: 24 * 60 * 60 },
  { name: "hour", seconds: 60 * 60 },
  { name: "minute", seconds: 60 },
] as const;

const timestamp = (value: string | null) => {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : parsed;
};

export function formatPostedDate(value: string | null, now: number): string {
  const posted = timestamp(value);
  if (posted === null) return "Posting date unavailable";

  const date = new Intl.DateTimeFormat("en-AU", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(posted);
  const seconds = Math.floor((now - posted) / 1000);
  if (seconds < 0) return `Posted ${date}`;

  const unit = units.find((item) => seconds >= item.seconds);
  if (!unit) return `Posted ${date} (just now)`;

  const amount = Math.floor(seconds / unit.seconds);
  return `Posted ${date} (${amount} ${unit.name}${amount === 1 ? "" : "s"} ago)`;
}

export function comparePostedDates(a: string | null, b: string | null): number {
  const first = timestamp(a);
  const second = timestamp(b);
  if (first === null) return second === null ? 0 : 1;
  if (second === null) return -1;
  return second - first;
}

export function sortJobsByRecent<T extends { job: { posted_at: string | null } }>(jobs: T[]): T[] {
  return [...jobs].sort((a, b) => comparePostedDates(a.job.posted_at, b.job.posted_at));
}
