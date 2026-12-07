import assert from "node:assert/strict";
import test from "node:test";
import { scoreJobs } from "./score.ts";

test("title, location and skills preferences match regardless of capitalization", () => {
  const jobs = [{
    id: "job",
    title: "Business Analyst",
    location: "Melbourne",
    tags: ["JavaScript"],
    is_active: true,
    remote_type: null,
    employment_type: null,
    salary_min: null,
    salary_max: null,
    posted_at: null,
  }];
  const preferences = {
    preferred_titles: ["bUSINESS aNALYST"],
    preferred_locations: ["mELBOURNE"],
    preferred_tags: ["jAVAsCRIPT"],
    preferred_remote_types: [],
    preferred_job_types: [],
    min_salary: null,
    max_salary: null,
  };
  const [result] = scoreJobs(jobs, preferences, []);
  assert.deepEqual(result.reasons, [
    "Title aligns with your preferences",
    "Location match",
    "Skills/tag overlap",
  ]);
});
