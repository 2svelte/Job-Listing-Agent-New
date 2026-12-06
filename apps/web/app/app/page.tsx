"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { filterVisaRestricted } from "@/lib/filter-jobs";
import { comparePostedDates, formatPostedDate } from "@/lib/job-dates";
import { getSupabaseBrowserClient } from "@/lib/supabase/browser";
import styles from "../dashboard.module.css";

const PAGE_SIZE = 20;

type Job = {
  id: string;
  title: string;
  company_name: string;
  location: string | null;
  source_url: string;
  posted_at: string | null;
  visa_requirement?: string | null;
};

type Recommendation = {
  score: number;
  reasons: string[];
  job: Job;
};

type LiveSearchJob = Job;

const parseApiPayload = async <T extends object>(
  response: Response,
): Promise<Partial<T> & { error?: string }> => {
  const text = await response.text();
  if (!text) {
    return {};
  }

  try {
    return JSON.parse(text) as Partial<T> & { error?: string };
  } catch {
    return { error: text.slice(0, 200) } as Partial<T> & { error?: string };
  }
};

export default function AppHomePage() {
  const router = useRouter();
  const supabase = useMemo(() => getSupabaseBrowserClient(), []);

  const [userId, setUserId] = useState<string | null>(null);
  const [email, setEmail] = useState<string>("");
  const [loadingSession, setLoadingSession] = useState(true);
  const [status, setStatus] = useState("Loading session...");

  const [titleInput, setTitleInput] = useState("");
  const [locationInput, setLocationInput] = useState("");
  const [tagInput, setTagInput] = useState("");
  const [excludeVisaRestricted, setExcludeVisaRestricted] = useState(false);
  const [sortByRecent, setSortByRecent] = useState(false);

  const [recommendations, setRecommendationsState] = useState<Recommendation[]>([]);
  const [resultsSource, setResultsSource] = useState<"search" | "feed">("search");
  const [pageIndex, setPageIndex] = useState(0);
  const setRecommendations = (items: Recommendation[]) => {
    setRecommendationsState(items);
    setPageIndex(0);
  };
  const [searchBusy, setSearchBusy] = useState(false);

  useEffect(() => {
    const init = async () => {
      const { data } = await supabase.auth.getSession();
      const user = data.session?.user;
      if (!user) {
        router.replace("/login");
        return;
      }

      setUserId(user.id);
      setEmail(user.email ?? "");
      setLoadingSession(false);
      setStatus("Session loaded.");

      const prefResponse = await fetch(`/api/user/preferences?userId=${user.id}`);
      const prefPayload = await parseApiPayload<{ preferences?: { exclude_visa_restricted?: boolean } | null }>(
        prefResponse,
      );
      if (prefResponse.ok && prefPayload.preferences?.exclude_visa_restricted) {
        setExcludeVisaRestricted(true);
      }
    };

    void init();
  }, [supabase, router]);

  const splitInput = (value: string) =>
    value
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);

  const isUuid = (value: string) =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

  const loadRecommendations = async () => {
    if (!userId) {
      return;
    }

    setStatus("Refreshing recommendations...");
    const response = await fetch(`/api/recommendations?userId=${userId}&limit=100&excludeVisaRestricted=false`);
    const payload = await parseApiPayload<{
      recommendations?: Recommendation[];
      error?: string;
    }>(response);

    if (!response.ok) {
      setStatus(payload.error ?? "Unable to load recommendations.");
      return;
    }

    setRecommendations(payload.recommendations ?? []);
    setResultsSource("feed");
    setStatus("Recommendations loaded.");
  };

  const addInteraction = async (jobId: string, interactionType: "saved" | "liked" | "disliked") => {
    if (!userId) {
      return;
    }

    const response = await fetch(`/api/jobs/${jobId}/interactions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        userId,
        interactionType,
      }),
    });

    const payload = await parseApiPayload<{ error?: string }>(response);
    if (!response.ok) {
      setStatus(payload.error ?? "Failed to save interaction.");
      return;
    }

    setStatus(`Recorded ${interactionType}.`);
    await loadRecommendations();
  };

  const searchJobs = async () => {
    setSearchBusy(true);
    setStatus("Saving preferences and searching for jobs...");

    // First, save preferences
    const response = await fetch(`/api/user/preferences?userId=${userId}`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        preferredTitles: splitInput(titleInput),
        preferredJobTypes: ["Full-time"],
        preferredLocations: splitInput(locationInput),
        preferredRemoteTypes: ["remote", "hybrid", "onsite"],
        minSalary: 80000,
        maxSalary: 300000,
        preferredTags: splitInput(tagInput),
        excludeVisaRestricted,
      }),
    });

    const prefPayload = await parseApiPayload<{ error?: string }>(response);
    if (!response.ok) {
      setSearchBusy(false);
      setStatus(prefPayload.error ?? "Failed to save preferences.");
      return;
    }

    // Then, fetch live jobs from Adzuna without bulk DB upsert
    setStatus("Searching live jobs...");

    const titles = splitInput(titleInput).join(", ");
    const locations = splitInput(locationInput).join(", ");

    const syncResponse = await fetch("/api/jobs/live-search", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        pages: 2,
        what: titles || undefined,
        where: locations || undefined,
        sortBy: sortByRecent ? "date" : undefined,
        excludeVisaRestricted: false,
      }),
    });

    type SyncResult = {
      fetchedCount?: number;
      jobs?: LiveSearchJob[];
      error?: string;
    };

    const syncResult = await parseApiPayload<SyncResult>(syncResponse);
    if (!syncResponse.ok) {
      setSearchBusy(false);
      setStatus(syncResult.error ?? "Failed to search for jobs.");
      return;
    }

    const liveRecommendations: Recommendation[] = (syncResult.jobs ?? []).map((job) => ({
      score: 0.5,
      reasons: [],
      job: {
        id: job.id,
        title: job.title,
        company_name: job.company_name,
        location: job.location,
        source_url: job.source_url,
        posted_at: job.posted_at,
        visa_requirement: job.visa_requirement,
      },
    }));

    setRecommendations(liveRecommendations);
    setResultsSource("search");
    setStatus("Job search complete.");

    setSearchBusy(false);
  };

  const filteredRecommendations = filterVisaRestricted(recommendations, excludeVisaRestricted);
  const sortedRecommendations = sortByRecent
    ? [...filteredRecommendations].sort((a, b) => comparePostedDates(a.job.posted_at, b.job.posted_at))
    : filteredRecommendations;
  const displayedRecommendations = resultsSource === "feed"
    ? sortedRecommendations.slice(0, 12)
    : sortedRecommendations;
  const totalPages = Math.max(1, Math.ceil(displayedRecommendations.length / PAGE_SIZE));
  const currentPage = Math.min(pageIndex, totalPages - 1);
  const visibleRecommendations = displayedRecommendations.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);

  const goToPage = (next: number) => {
    setPageIndex(next);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  };

  if (loadingSession) {
    return (
      <main className={styles.page}>
        <p>Loading your dashboard...</p>
      </main>
    );
  }

  if (!userId) {
    return (
      <main className={styles.page}>
        <section className={styles.emptyState}>
          <h1>Your app home is ready.</h1>
          <p>{status}</p>
          <div className={styles.navActions}>
            <Link href="/login">Log in</Link>
            <Link href="/signup">Create account</Link>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div>
          <p className={styles.kicker}>Dashboard</p>
          <h1>Welcome{email ? `, ${email}` : ""}</h1>
          <p>{status}</p>
        </div>
        <div className={styles.headerButtons}>
          <button onClick={loadRecommendations}>Refresh feed</button>
          <button onClick={signOut}>Sign out</button>
        </div>
      </header>

      <section className={styles.preferences}>
        <h2>Preference Inputs</h2>
        <div className={styles.prefGrid}>
          <label>
            Job titles
            <input value={titleInput} onChange={(event) => setTitleInput(event.target.value)} />
          </label>
          <label>
            Locations
            <input
              placeholder="All"
              value={locationInput}
              onChange={(event) => setLocationInput(event.target.value)}
            />
          </label>
          <label>
            Skills/tags
            <input value={tagInput} onChange={(event) => setTagInput(event.target.value)} />
          </label>
        </div>
        <details className={styles.filters}>
          <summary>Filters</summary>
          <label className={styles.checkboxRow}>
            <input
              type="checkbox"
              checked={sortByRecent}
              onChange={(event) => {
                setSortByRecent(event.target.checked);
                setPageIndex(0);
              }}
            />
            Sort by most recent
          </label>
          <label className={styles.checkboxRow}>
            <input
              type="checkbox"
              checked={excludeVisaRestricted}
              onChange={(event) => {
                setExcludeVisaRestricted(event.target.checked);
                setPageIndex(0);
              }}
            />
            Remove permanent visa / citizenship requirement
          </label>
        </details>
        <button disabled={searchBusy} onClick={searchJobs}>
          {searchBusy ? "Searching..." : "Search Jobs"}
        </button>
      </section>

      <section className={styles.results}>
        <h2>Recommended Jobs</h2>
        {displayedRecommendations.length === 0 ? (
          <p>{recommendations.length === 0 ? "No jobs to display. Search for jobs or refresh the feed." : "No jobs match the selected filters."}</p>
        ) : (
          <div className={styles.cards}>
            {visibleRecommendations.map((item) => (
              <article className={styles.card} key={item.job.id}>
                <h3>{item.job.title}</h3>
                <p className={styles.cardMeta}>
                  {item.job.company_name}
                  {item.job.location ? ` · ${item.job.location}` : ""}
                </p>
                <p className={styles.cardMeta}>{formatPostedDate(item.job.posted_at, Date.now())}</p>
                {item.job.visa_requirement === "restricted" ? (
                  <p className={styles.visaTag}>PR / citizens only</p>
                ) : null}
                <p className={styles.score}>Match score: {(item.score * 100).toFixed(1)}%</p>
                {item.reasons.length > 0 ? (
                  <ul>
                    {item.reasons.slice(0, 3).map((reason) => (
                      <li key={reason}>{reason}</li>
                    ))}
                  </ul>
                ) : null}
                <div className={styles.cardActions}>
                  <button disabled={!isUuid(item.job.id)} onClick={() => addInteraction(item.job.id, "saved")}>Save</button>
                  <button disabled={!isUuid(item.job.id)} onClick={() => addInteraction(item.job.id, "liked")}>Like</button>
                  <button disabled={!isUuid(item.job.id)} onClick={() => addInteraction(item.job.id, "disliked")}>Dislike</button>
                  <a href={item.job.source_url} rel="noreferrer" target="_blank">
                    Apply now
                  </a>
                </div>
              </article>
            ))}
          </div>
        )}
        {totalPages > 1 ? (
          <nav className={styles.pagination} aria-label="Job results pages">
            <button disabled={currentPage === 0} onClick={() => goToPage(currentPage - 1)}>
              Previous
            </button>
            <span>
              Page {currentPage + 1} of {totalPages} · {displayedRecommendations.length} jobs
            </span>
            <button disabled={currentPage >= totalPages - 1} onClick={() => goToPage(currentPage + 1)}>
              Next
            </button>
          </nav>
        ) : null}
      </section>
    </main>
  );
}
