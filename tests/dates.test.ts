import { describe, expect, it } from "vitest";
import { latestLastmod, realLastmod } from "../src/index.js";

const now = new Date("2026-06-15T12:00:00Z");

describe("realLastmod", () => {
  it("keeps a real date as a date and a date-time as a date-time", () => {
    expect(realLastmod("2026-03-09", now)).toBe("2026-03-09");
    expect(realLastmod(" 2026-03-09 ", now)).toBe("2026-03-09");
    expect(realLastmod("2026-03-09T10:00:00Z", now)).toBe("2026-03-09T10:00:00Z");
    expect(realLastmod("2026-03-09T10:00:00.123+02:00", now)).toBe("2026-03-09T10:00:00.123+02:00");
    expect(realLastmod("2026-03-09T10:00+05:30", now)).toBe("2026-03-09T10:00+05:30");
    expect(realLastmod("2024-02-29", now)).toBe("2024-02-29");
  });

  it("turns a Date or a number of milliseconds into an ISO date-time", () => {
    expect(realLastmod(new Date("2026-03-09T10:00:00Z"), now)).toBe("2026-03-09T10:00:00.000Z");
    expect(realLastmod(Date.UTC(2026, 2, 9), now)).toBe("2026-03-09T00:00:00.000Z");
  });

  it("drops anything that is not a real date", () => {
    for (const value of [
      undefined,
      null,
      "",
      "yesterday",
      "2026-3-9",
      "09/03/2026",
      "2026-02-30",
      "2026-13-01",
      "2025-02-29",
      "2026-03-09 10:00",
      "2026-03-09T10:00:00",
      "2026-02-30T10:00:00Z",
      "2026-03-09T25:00:00Z",
    ]) {
      expect(realLastmod(value, now), String(value)).toBeUndefined();
    }
    for (const value of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, new Date("nope")]) {
      expect(realLastmod(value, now), String(value)).toBeUndefined();
    }
  });

  it("drops dates in the future, with a day of tolerance for time zones", () => {
    expect(realLastmod("2026-06-16", now)).toBe("2026-06-16");
    expect(realLastmod("2026-06-17", now)).toBeUndefined();
    expect(realLastmod("2027-01-01", now)).toBeUndefined();
    expect(realLastmod("2026-06-16T11:59:00Z", now)).toBe("2026-06-16T11:59:00Z");
    expect(realLastmod("2026-06-16T12:01:00Z", now)).toBeUndefined();
    expect(realLastmod(now.getTime() + 3 * 86_400_000, now)).toBeUndefined();
  });

  it("never invents a date: it has no fallback to now", () => {
    expect(realLastmod(undefined)).toBeUndefined();
  });
});

describe("latestLastmod", () => {
  it("picks the latest real value across dates and date-times", () => {
    expect(latestLastmod(["2026-03-09", undefined, "nope", "2026-04-01", "2026-01-01"], now)).toBe("2026-04-01");
    expect(latestLastmod(["2026-04-01", "2026-04-01T08:00:00Z"], now)).toBe("2026-04-01T08:00:00Z");
    expect(latestLastmod(["2026-04-02", "2026-04-01T08:00:00Z"], now)).toBe("2026-04-02");
    expect(latestLastmod(["2026-04-01", "2099-01-01"], now)).toBe("2026-04-01");
    expect(latestLastmod([undefined, "x"], now)).toBeUndefined();
    expect(latestLastmod([], now)).toBeUndefined();
  });
});

describe("realLastmod and seconds", () => {
  it("drops a number that is really a Unix time in seconds", () => {
    expect(realLastmod(1_767_000_000, now)).toBeUndefined();
    expect(realLastmod(1_767_000_000_000, now)).toBe("2025-12-29T09:20:00.000Z");
  });
});
