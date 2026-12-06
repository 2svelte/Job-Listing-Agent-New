import assert from "node:assert/strict";
import test from "node:test";
import { filterVisaRestricted } from "./filter-jobs.ts";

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
