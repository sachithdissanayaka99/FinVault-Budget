import assert from "node:assert/strict";
import test from "node:test";
import { getIncomeOccurrenceCount, getIncomeProjection } from "../js/core/cashflow.js";

test("monthly projections count hourly and minute income through month end", () => {
  const hourly = { Amount: 10, Date: "2026-01-01T00:00", Frequency: "hourly" };
  const everyMinute = { Amount: 10, Date: "2026-01-01T00:00", Frequency: "minute" };

  assert.equal(getIncomeOccurrenceCount(hourly, "2026-01"), 31 * 24);
  assert.equal(getIncomeOccurrenceCount(everyMinute, "2026-01"), 31 * 24 * 60);
  assert.equal(getIncomeProjection([hourly, everyMinute], "2026-01").projected, 31 * 24 * 10 + 31 * 24 * 60 * 10);
});

test("accrued projection stops at the supplied current time", () => {
  const income = { Amount: 10, Date: "2026-01-01T00:00", Frequency: "hourly" };
  const projection = getIncomeProjection([income], "2026-01", new Date(2026, 0, 2, 2, 0));

  assert.equal(projection.accrued, 27 * 10);
  assert.equal(projection.projected, 31 * 24 * 10);
});

test("daily, monthly, yearly, one-time, and legacy income use their start date", () => {
  assert.equal(getIncomeOccurrenceCount({ Amount: 10, Date: "2026-01-10T09:00", Frequency: "daily" }, "2026-01"), 22);
  assert.equal(getIncomeOccurrenceCount({ Amount: 10, Date: "2026-01-31T09:00", Frequency: "monthly" }, "2026-02"), 1);
  assert.equal(getIncomeOccurrenceCount({ Amount: 10, Date: "2024-02-29T09:00", Frequency: "yearly" }, "2025-02"), 1);
  assert.equal(getIncomeOccurrenceCount({ Amount: 10, Date: "2025-12-31" }, "2026-01"), 0);
  assert.equal(getIncomeOccurrenceCount({ Amount: 10, Date: "2026-01-05" }, "2026-01"), 1);
});

test("income saved with old select labels still calculates correctly", () => {
  assert.equal(getIncomeOccurrenceCount({ Date: "2026-01-01", Frequency: "One-time" }, "2026-01"), 1);
  assert.equal(getIncomeOccurrenceCount({ Date: "2026-01-01", Frequency: "Every minute" }, "2026-01"), 31 * 24 * 60);
});

test("minute income accrues on refresh and each month's totals exclude previous months", () => {
  const income = { Amount: 2, Date: "2026-01-31T23:58", Frequency: "minute" };
  assert.equal(getIncomeProjection([income], "2026-01", new Date("2026-01-31T23:58")).accrued, 2);
  assert.equal(getIncomeProjection([income], "2026-01", new Date("2026-01-31T23:59")).accrued, 4);
  assert.equal(getIncomeProjection([income], "2026-02", new Date("2026-02-01T00:02")).accrued, 6);
  assert.equal(getIncomeProjection([income], "2026-02", new Date("2026-01-31T23:59")).accrued, 0);
});
