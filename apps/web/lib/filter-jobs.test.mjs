import assert from "node:assert/strict";
import test from "node:test";
import { filterAppliedJobs, filterVisaRestricted, isAppliedJob } from "./filter-jobs.ts";

test("toggling the visa filter hides and restores restricted jobs", () => {
  const jobs = [
    { job: { visa_requirement: "restricted" } },
    { job: { visa_requirement: "open" } },
    { job: { visa_requirement: null } },
  ];

  assert.deepEqual(filterVisaRestricted(jobs, true), jobs.slice(1));
  assert.deepEqual(filterVisaRestricted(jobs, false), jobs);
  assert.equal(jobs.length, 3);
});

test("filters recorded applications by stored ID, live source ID, or URL", () => {
  const applied = [{ id: "stored-id", source: "adzuna", source_job_id: "123", source_url: "https://example.com/job" }];
  const jobs = [
    { job: { id: "stored-id", source_url: "https://example.com/old" } },
    { job: { id: "adzuna:123", source_url: "https://example.com/new" } },
    { job: { id: "other", source_url: "https://example.com/job" } },
    { job: { id: "new-stored-id", source: "adzuna", source_job_id: "123", source_url: "https://example.com/changed" } },
    { job: { id: "unapplied", source_url: "https://example.com/unapplied" } },
  ];

  assert.deepEqual(filterAppliedJobs(jobs, applied, true), jobs.slice(4));
  assert.deepEqual(filterAppliedJobs(jobs, applied, false), jobs);
  assert.equal(isAppliedJob(jobs[4].job, applied), false);
});
