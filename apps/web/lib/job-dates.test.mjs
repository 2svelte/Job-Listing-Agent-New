import assert from "node:assert/strict";
import test from "node:test";
import { comparePostedDates, formatPostedDate, sortJobsByRecent } from "./job-dates.ts";

const now = Date.parse("2026-08-09T02:00:00Z");
const ago = (seconds) => new Date(now - seconds * 1000).toISOString();

test("formats posting dates and relative ages", () => {
  assert.match(formatPostedDate(ago(3600), now), /^Posted 9 Aug 2026 \(1 hour ago\)$/);
  assert.match(formatPostedDate(ago(2 * 86400), now), /\(2 days ago\)$/);
  assert.match(formatPostedDate(ago(21 * 86400), now), /\(3 weeks ago\)$/);
  assert.match(formatPostedDate(ago(60 * 86400), now), /\(2 months ago\)$/);
  assert.match(formatPostedDate(ago(30), now), /\(0 mins ago\)$/);
});

test("shows Melbourne dates and a single elapsed-time unit", () => {
  const melbourneElevenPm = Date.parse("2026-01-02T12:00:00Z");
  assert.equal(
    formatPostedDate("2026-01-02T11:00:00Z", melbourneElevenPm),
    "Posted 2 Jan 2026 (1 hour ago)",
  );
  assert.equal(
    formatPostedDate("2026-01-02T11:23:00Z", melbourneElevenPm),
    "Posted 2 Jan 2026 (37 mins ago)",
  );
  assert.equal(
    formatPostedDate("2026-01-01T13:30:00Z", Date.parse("2026-01-01T14:00:00Z")),
    "Posted 2 Jan 2026 (30 mins ago)",
  );
  assert.equal(
    formatPostedDate("2026-07-01T14:30:00Z", Date.parse("2026-07-01T15:00:00Z")),
    "Posted 2 July 2026 (30 mins ago)",
  );
  assert.match(formatPostedDate(ago(80 * 60), now), /\(1 hour ago\)$/);
});

test("formats each requested relative-time boundary", () => {
  const minute = 60000;
  const hour = 60 * minute;
  const day = 24 * hour;
  const cases = [
    [0, "0 mins"],
    [minute - 1, "0 mins"],
    [minute, "1 min"],
    [hour - 1, "59 mins"],
    [hour, "1 hour"],
    [day - 1, "23 hours"],
    [day, "1 day"],
    [7 * day - 1, "6 days"],
    [7 * day, "1 week"],
    [7 * day + 1, "2 weeks"],
    [15 * day - 1, "2 weeks"],
    [15 * day, "3 weeks"],
    [21 * day, "3 weeks"],
    [28 * day - 1, "3 weeks"],
    [28 * day, "1 month"],
    [60 * day, "2 months"],
    [365 * day, "1 year"],
  ];

  for (const [age, expected] of cases) {
    const posted = new Date(now - age).toISOString();
    assert.ok(formatPostedDate(posted, now).endsWith(`(${expected} ago)`), `age: ${age}`);
  }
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
