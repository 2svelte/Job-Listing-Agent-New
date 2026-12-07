import assert from "node:assert/strict";
import test from "node:test";
import { comparePostedDates, formatPostedDate, sortJobsByRecent } from "./job-dates.ts";

const now = new Date(2026, 7, 9, 12).getTime();
const ago = (seconds) => new Date(now - seconds * 1000).toISOString();

test("formats posting dates and relative ages", () => {
  assert.match(formatPostedDate(ago(3600), now), /^Posted 9 Aug 2026 \(1 hour ago\)$/);
  assert.match(formatPostedDate(ago(2 * 86400), now), /\(2 days ago\)$/);
  assert.match(formatPostedDate(ago(21 * 86400), now), /\(3 weeks ago\)$/);
  assert.match(formatPostedDate(ago(60 * 86400), now), /\(2 months ago\)$/);
  assert.match(formatPostedDate(ago(30), now), /\(just now\)$/);
});

test("handles missing, invalid and future dates", () => {
  assert.equal(formatPostedDate(null, now), "Posting date unavailable");
  assert.equal(formatPostedDate("invalid", now), "Posting date unavailable");
  assert.doesNotMatch(formatPostedDate(new Date(now + 3600000).toISOString(), now), /ago/);
});

test("sorts recent dates first and missing or invalid dates last", () => {
  const dates = [null, ago(86400), "invalid", ago(3600)];
  assert.deepEqual(dates.sort(comparePostedDates), [ago(3600), ago(86400), null, "invalid"]);
});

test("sorts job results newest first without changing the original results", () => {
  const jobs = [
    { job: { posted_at: null } },
    { job: { posted_at: ago(86400) } },
    { job: { posted_at: ago(3600) } },
  ];
  assert.deepEqual(sortJobsByRecent(jobs), [jobs[2], jobs[1], jobs[0]]);
  assert.equal(jobs[0].job.posted_at, null);
});
