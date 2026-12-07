export type PostedWithinDays = 1 | 7 | 21;

export type SearchCriteria = {
  what?: string;
  company?: string;
  postedWithinDays?: PostedWithinDays;
};

type SearchJob = {
  title: string;
  company_name: string;
  description?: string | null;
  posted_at: string | null;
};

export const searchTerms = (value?: string) =>
  (value ?? "").split(",").map((term) => term.trim()).filter(Boolean);

const escapeRegex = (term: string) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function matchesTerm(text: string, term: string): boolean {
  const escaped = escapeRegex(term);
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "iu").test(text);
}

export function postgresWordPattern(term: string): string {
  return `(^|[^[:alnum:]])${escapeRegex(term)}([^[:alnum:]]|$)`;
}

export function matchesJobSearch(job: SearchJob, criteria: SearchCriteria, now: number): boolean {
  const company = criteria.company?.trim().toLowerCase();
  if (company && !job.company_name.toLowerCase().includes(company)) return false;

  const terms = searchTerms(criteria.what);
  if (terms.length && !terms.some((term) =>
    matchesTerm(job.title, term) || matchesTerm(job.description ?? "", term),
  )) return false;

  if (criteria.postedWithinDays) {
    const posted = job.posted_at ? Date.parse(job.posted_at) : NaN;
    if (Number.isNaN(posted)) return false;
    const age = now - posted;
    const maxAge = criteria.postedWithinDays * 24 * 60 * 60 * 1000;
    if (criteria.postedWithinDays === 1 ? age >= maxAge : age > maxAge) return false;
  }
  return true;
}

export function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_*]/g, "\\$&");
}

export function quotePostgrestValue(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}
