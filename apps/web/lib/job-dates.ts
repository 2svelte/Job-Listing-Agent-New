const minute = 60 * 1000;
const hour = 60 * minute;
const day = 24 * hour;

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
    timeZone: "Australia/Melbourne",
  }).format(posted);
  const age = now - posted;
  if (age < 0) return `Posted ${date}`;

  let amount: number;
  let unit: string;
  if (age < hour) {
    amount = Math.floor(age / minute);
    unit = "min";
  } else if (age < day) {
    amount = Math.floor(age / hour);
    unit = "hour";
  } else if (age < 7 * day) {
    amount = Math.floor(age / day);
    unit = "day";
  } else if (age <= 7 * day) {
    amount = 1;
    unit = "week";
  } else if (age < 15 * day) {
    amount = 2;
    unit = "week";
  } else if (age < 28 * day) {
    amount = 3;
    unit = "week";
  } else if (age < 365 * day) {
    amount = Math.max(1, Math.floor(age / (30 * day)));
    unit = "month";
  } else {
    amount = Math.floor(age / (365 * day));
    unit = "year";
  }

  return `Posted ${date} (${amount} ${unit}${amount === 1 ? "" : "s"} ago)`;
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
