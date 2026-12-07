import assert from "node:assert/strict";
import test from "node:test";
import { escapeLikePattern, matchesJobSearch, postgresWordPattern, quotePostgrestValue } from "./search-jobs.ts";

const now = Date.parse("2026-12-07T10:00:00Z");
const job = {
  title: "Software Engineer",
  description: "Build systems for Deloitte using C++.",
  company_name: "Example Software",
  posted_at: new Date(now - 3600000).toISOString(),
};

test("company searches only the company field, and titles search title or description", () => {
  assert.equal(matchesJobSearch(job, { company: "deloitte" }, now), false);
  assert.equal(matchesJobSearch(job, { company: "EXAMPLE" }, now), true);
  assert.equal(matchesJobSearch(job, { what: "example" }, now), false);
  assert.equal(matchesJobSearch(job, { what: "engineer" }, now), true);
  assert.equal(matchesJobSearch(job, { what: "Deloitte" }, now), true);
  assert.equal(matchesJobSearch(job, { what: "C++" }, now), true);
  assert.equal(matchesJobSearch(job, { what: "soft" }, now), false);
  assert.equal(matchesJobSearch(job, { what: "designer, engineer", company: "example" }, now), true);
});

test("company and title matching ignores input and listing capitalization", () => {
  for (const company of ["deloitte", "DELOITTE", "DEloitte"]) {
    for (const name of ["Deloitte", "DELOITTE", "deloitte"]) {
      assert.equal(matchesJobSearch({ ...job, company_name: name }, { company }, now), true);
    }
  }
  assert.equal(matchesJobSearch(job, { what: "sOFtWARE eNGINEER" }, now), true);
  assert.equal(matchesJobSearch(job, { what: "bUILd sYSTEMS" }, now), true);
});

test("date filters honor their boundaries and include future timestamps", () => {
  const atAge = (days) => ({ ...job, posted_at: new Date(now - days * 86400000).toISOString() });
  assert.equal(matchesJobSearch(atAge(1 - 1 / 86400000), { postedWithinDays: 1 }, now), true);
  assert.equal(matchesJobSearch(atAge(1), { postedWithinDays: 1 }, now), false);
  assert.equal(matchesJobSearch(atAge(7), { postedWithinDays: 7 }, now), true);
  assert.equal(matchesJobSearch(atAge(7 + 1 / 86400000), { postedWithinDays: 7 }, now), false);
  assert.equal(matchesJobSearch(atAge(21), { postedWithinDays: 21 }, now), true);
  assert.equal(matchesJobSearch(atAge(21 + 1 / 86400000), { postedWithinDays: 21 }, now), false);
  assert.equal(matchesJobSearch(atAge(-1), { postedWithinDays: 1 }, now), true);
  assert.equal(matchesJobSearch({ ...job, posted_at: null }, { postedWithinDays: 7 }, now), false);
  assert.equal(matchesJobSearch({ ...job, posted_at: "invalid" }, { postedWithinDays: 7 }, now), false);
});

test("escapes special characters in database search patterns", () => {
  assert.equal(escapeLikePattern("50%_off*\\x"), "50\\%\\_off\\*\\\\x");
  assert.equal(quotePostgrestValue('a"b\\c'), '"a\\"b\\\\c"');
  assert.equal(postgresWordPattern("C++"), "(^|[^[:alnum:]])C\\+\\+([^[:alnum:]]|$)");
});
