import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { serverEnv } from "@/lib/server-env";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { classifyVisaByRules } from "@/lib/visa/rules";
import { isMetroMelbourne, SYNC_LOCATION } from "@/lib/sync-targets";
import {
  escapeLikePattern,
  matchesJobSearch,
  postgresWordPattern,
  quotePostgrestValue,
  searchTerms,
  type SearchCriteria,
} from "@/lib/search-jobs";

const ADZUNA_API_BASE_URL = "https://api.adzuna.com/v1/api/jobs";
const ADZUNA_SOURCE = "adzuna";

const searchBodySchema = z.object({
  pages: z.number().int().positive().max(5).optional().default(1),
  what: z.string().min(1).max(120).optional(),
  company: z.string().trim().min(1).max(120).optional(),
  postedWithinDays: z.union([z.literal(1), z.literal(7), z.literal(21)]).optional(),
  whatExclude: z.string().min(1).max(120).optional(),
  where: z.string().min(1).max(120).optional(),
  sortBy: z.enum(["salary", "date", "relevance"]).optional(),
  salaryMin: z.number().int().nonnegative().optional(),
  fullTime: z.boolean().optional(),
  permanent: z.boolean().optional(),
  excludeVisaRestricted: z.boolean().optional().default(false),
});

type AdzunaJob = {
  id: string | number;
  title: string;
  description: string;
  redirect_url: string;
  created: string;
  company?: { display_name?: string };
  location?: { display_name?: string; area?: string[] };
  category?: { label?: string };
  contract_type?: string;
  salary_min?: number;
  salary_max?: number;
};

type AdzunaResponse = {
  results?: AdzunaJob[];
};

const normalizeRemoteType = (title: string, description: string) => {
  const text = `${title} ${description}`.toLowerCase();
  if (text.includes("remote")) {
    return "remote";
  }

  if (text.includes("hybrid")) {
    return "hybrid";
  }

  return "onsite";
};

const buildTags = (job: AdzunaJob) => {
  const tags = new Set<string>();

  if (job.category?.label) {
    tags.add(job.category.label);
  }

  if (job.contract_type) {
    tags.add(job.contract_type);
  }

  return Array.from(tags);
};

const termsOf = (value?: string) =>
  (value ?? "")
    .split(",")
    // strip characters that have meaning inside PostgREST filter strings
    .map((term) => term.replace(/[,()%*\\]/g, " ").trim())
    .filter(Boolean);

type DbJob = {
  id: string;
  source: string;
  source_job_id: string;
  source_url: string;
  title: string;
  company_name: string;
  description: string | null;
  location: string | null;
  remote_type: string | null;
  employment_type: string | null;
  salary_min: number | null;
  salary_max: number | null;
  currency: string | null;
  tags: string[] | null;
  category: string | null;
  posted_at: string | null;
  visa_requirement: string | null;
};

const searchStoredJobs = async (
  criteria: SearchCriteria,
  where: string | undefined,
  excludeVisaRestricted: boolean,
  now: number,
) => {
  let query = getSupabaseAdminClient()
    .from("jobs")
    .select(
      "id,source,source_job_id,source_url,title,company_name,description,location,remote_type,employment_type,salary_min,salary_max,currency,tags,category,posted_at,visa_requirement",
    )
    .eq("is_active", true)
    .order("posted_at", { ascending: false, nullsFirst: false })
    .limit(100);

  if (excludeVisaRestricted) {
    query = query.neq("visa_requirement", "restricted");
  }

  const titleTerms = searchTerms(criteria.what);
  if (titleTerms.length) {
    query = query.or(titleTerms.flatMap((term) => {
      const pattern = quotePostgrestValue(postgresWordPattern(term));
      return [`title.imatch.${pattern}`, `description.imatch.${pattern}`];
    }).join(","));
  }

  if (criteria.company) {
    query = query.ilike("company_name", `%${escapeLikePattern(criteria.company)}%`);
  }

  if (criteria.postedWithinDays) {
    const cutoff = new Date(now - criteria.postedWithinDays * 86400000).toISOString();
    query = criteria.postedWithinDays === 1
      ? query.gt("posted_at", cutoff)
      : query.gte("posted_at", cutoff);
  }

  const locationTerms = termsOf(where);
  if (locationTerms.length) {
    query = query.or(locationTerms.map((t) => `location.ilike.%${t}%`).join(","));
  }

  const { data, error } = await query;
  if (error) {
    throw new Error(error.message);
  }

  return ((data ?? []) as unknown as DbJob[]).filter((job) => matchesJobSearch(job, criteria, now));
};

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const parsed = searchBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid payload", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const { pages, what, company, postedWithinDays, whatExclude, sortBy, salaryMin, fullTime, permanent, excludeVisaRestricted } = parsed.data;
  const criteria: SearchCriteria = { what, company, postedWithinDays };
  const now = Date.now();
  const userWhere = parsed.data.where?.trim() || undefined;
  const where = userWhere ?? SYNC_LOCATION;

  let storedJobs: DbJob[] = [];
  try {
    // Stored jobs are already metro Melbourne from the sync, so only an explicit location narrows them further.
    storedJobs = await searchStoredJobs(criteria, userWhere, excludeVisaRestricted, now);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to search stored jobs" },
      { status: 500 },
    );
  }

  if (!serverEnv.ADZUNA_APP_ID || !serverEnv.ADZUNA_APP_KEY) {
    return NextResponse.json({
      source: "database",
      fetchedCount: storedJobs.length,
      jobs: storedJobs,
    });
  }

  try {
    const adzunaJobs: AdzunaJob[] = [];

    for (let page = 1; page <= pages; page += 1) {
      const params = new URLSearchParams({
        app_id: serverEnv.ADZUNA_APP_ID,
        app_key: serverEnv.ADZUNA_APP_KEY,
        results_per_page: String(serverEnv.ADZUNA_RESULTS_PER_PAGE),
        "content-type": "application/json",
      });

      if (company || what) {
        params.set("what", (company ?? what ?? "").toLowerCase());
      }

      if (where) {
        params.set("where", where.toLowerCase());
      }

      if (whatExclude) {
        params.set("what_exclude", whatExclude);
      }

      if (sortBy) {
        params.set("sort_by", sortBy);
      }

      if (typeof salaryMin === "number") {
        params.set("salary_min", String(salaryMin));
      }

      if (fullTime) {
        params.set("full_time", "1");
      }

      if (permanent) {
        params.set("permanent", "1");
      }

      const response = await fetch(
        `${ADZUNA_API_BASE_URL}/${serverEnv.ADZUNA_COUNTRY}/search/${page}?${params.toString()}`,
        {
          method: "GET",
          headers: {
            Accept: "application/json",
          },
          cache: "no-store",
        },
      );

      if (!response.ok) {
        throw new Error(`Adzuna request failed (page ${page}) with status ${response.status}`);
      }

      const payload = (await response.json()) as AdzunaResponse;
      const pageJobs = payload.results ?? [];
      adzunaJobs.push(...pageJobs);

      if (!pageJobs.length) {
        break;
      }
    }

    const jobs = adzunaJobs
      .filter((job) => userWhere || isMetroMelbourne(job.location?.area))
      .map((job) => {
      const sourceJobId = String(job.id);
      const location = job.location?.display_name ?? null;
      const description = job.description ?? "";
      const title = job.title ?? "Untitled role";

      return {
        id: `${ADZUNA_SOURCE}:${sourceJobId}`,
        source: ADZUNA_SOURCE,
        source_job_id: sourceJobId,
        source_url: job.redirect_url,
        title,
        company_name: job.company?.display_name ?? "Unknown company",
        description,
        location,
        remote_type: normalizeRemoteType(title, description),
        employment_type: job.contract_type ?? null,
        salary_min: Number.isFinite(job.salary_min) ? job.salary_min : null,
        salary_max: Number.isFinite(job.salary_max) ? job.salary_max : null,
        currency: "AUD",
        tags: buildTags(job),
        category: job.category?.label ?? null,
        posted_at: job.created ?? null,
        visa_requirement: classifyVisaByRules(title, description).requirement,
      };
    })
      .filter((job) => (!excludeVisaRestricted || job.visa_requirement !== "restricted") &&
        matchesJobSearch(job, criteria, now));

    const seenUrls = new Set(storedJobs.map((job) => job.source_url));
    const liveOnly = jobs.filter((job) => !seenUrls.has(job.source_url));
    const merged = [...storedJobs, ...liveOnly];

    return NextResponse.json({
      source: "database+adzuna",
      fetchedCount: merged.length,
      jobs: merged,
    });
  } catch (error) {
    // Adzuna failing should not hide the jobs we already have stored
    if (storedJobs.length) {
      return NextResponse.json({ source: "database", fetchedCount: storedJobs.length, jobs: storedJobs });
    }

    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to fetch jobs from Adzuna" },
      { status: 500 },
    );
  }
}
