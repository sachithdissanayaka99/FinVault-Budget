import assert from "node:assert/strict";
import test from "node:test";
import { getIncomeProjection } from "../js/core/cashflow.js";
import { getMonthlyBudget } from "../js/core/monthly-budget.js";
import {
  getMonthlyAllocation, getMonthlyAllocations, getPlanningMonths,
  setAllocationActual, updateMonthlyPlan, validateMonthRange
} from "../js/core/monthly-plans.js";

const salary = {
  ID: "salary", Date: "2026-01-31T09:00", Amount: 2000, Frequency: "monthly",
  Start_Month: "2026-01", End_Month: "2027-12"
};
const expense = {
  ID: "rent", Month: "2026-01", Start_Month: "2026-01", End_Month: "2027-12",
  Allocated_Amount: 500, Actual_Used: 50, Due_Date: "2026-01-31T09:00"
};

function db(incomes = [salary], allocations = [expense]) {
  return { salaries: incomes, allocations, loans: [], loanPayments: [], occasions: [], occasionExpenses: [] };
}

test("income ranges include their first and last months across years and ongoing has no end", () => {
  for (const month of ["2026-01", "2026-02", "2027-12"]) {
    assert.equal(getIncomeProjection([salary], month).projected, 2000);
  }
  assert.equal(getIncomeProjection([salary], "2025-12").projected, 0);
  assert.equal(getIncomeProjection([salary], "2028-01").projected, 0);
  assert.equal(getIncomeProjection([{ ...salary, End_Month: "" }], "2035-01").projected, 2000);
});

test("effective-month salary edits preserve earlier amounts and the original yearly receipt anchor", () => {
  const updated = updateMonthlyPlan(salary, { ...salary, Amount: 2500 }, "2026-06", "income");
  assert.equal(getIncomeProjection([updated], "2026-05").projected, 2000);
  assert.equal(getIncomeProjection([updated], "2026-06").projected, 2500);
  assert.equal(getIncomeProjection([updated], "2027-12").projected, 2500);
  const yearly = updateMonthlyPlan({ ...salary, Frequency: "yearly" },
    { Amount: 3000, Date: salary.Date, Frequency: "yearly", End_Month: "" }, "2026-06", "income");
  assert.equal(getIncomeProjection([yearly], "2026-01").projected, 2000);
  assert.equal(getIncomeProjection([yearly], "2026-06").projected, 0);
  assert.equal(getIncomeProjection([yearly], "2027-01").projected, 3000);
});

test("minute income respects a bounded range and a future rate edit without carrying earlier months", () => {
  const minute = { ...salary, Date: "2026-01-01T00:00", Frequency: "minute", Amount: 1 };
  const changed = updateMonthlyPlan(minute, { ...minute, Amount: 2, End_Month: "2026-02" }, "2026-02", "income");
  assert.equal(getIncomeProjection([changed], "2026-01", new Date(2026, 0, 1, 0, 2)).accrued, 3);
  assert.equal(getIncomeProjection([changed], "2026-02", new Date(2026, 1, 1, 0, 2)).accrued, 6);
  assert.equal(getIncomeProjection([changed], "2026-03").projected, 0);
});

test("expense ranges repeat their target but not payments and retain the month-end deadline anchor", () => {
  assert.equal(getMonthlyAllocation(expense, "2026-01").Actual_Used, 50);
  const february = getMonthlyAllocation(expense, "2026-02");
  assert.equal(february.Allocated_Amount, 500);
  assert.equal(february.Actual_Used, 0);
  assert.equal(february.Due_Date, "2026-02-28T09:00");
  assert.equal(getMonthlyAllocation(expense, "2026-03").Due_Date, "2026-03-31T09:00");
  assert.equal(getMonthlyAllocation(expense, "2028-01"), null);
});

test("monthly expense payments and future edits preserve earlier targets and all recorded payments", () => {
  let record = setAllocationActual(expense, "2026-02", 125);
  record = setAllocationActual(record, "2026-03", 200);
  record = updateMonthlyPlan(record, { ...expense, Allocated_Amount: 750 }, "2026-03", "allocation");
  assert.equal(getMonthlyAllocation(record, "2026-02").Allocated_Amount, 500);
  assert.equal(getMonthlyAllocation(record, "2026-02").Actual_Used, 125);
  assert.equal(getMonthlyAllocation(record, "2026-03").Allocated_Amount, 750);
  assert.equal(getMonthlyAllocation(record, "2026-03").Actual_Used, 200);
  assert.equal(getMonthlyAllocation(record, "2026-04").Actual_Used, 0);
  assert.equal(getMonthlyBudget(db([salary], [record]), "2026-03").available, 1250);
});

test("ending a plan does not remove a payment already recorded outside its revised range", () => {
  let record = setAllocationActual(expense, "2026-04", 100);
  record = updateMonthlyPlan(record, { Allocated_Amount: 500, End_Month: "2026-03" }, "2026-03", "allocation");
  const april = getMonthlyAllocation(record, "2026-04");
  assert.equal(april.Allocated_Amount, 0);
  assert.equal(april.Actual_Used, 100);
  assert.equal(getMonthlyBudget(db([salary], [record]), "2026-04").available, 1900);
});

test("legacy expenses remain single-month until explicitly renewed, without filling a gap", () => {
  const legacy = { ID: "old", Month: "2026-01", Allocated_Amount: 100, Actual_Used: 25 };
  assert.equal(getMonthlyAllocation(legacy, "2026-01").Actual_Used, 25);
  assert.deepEqual(getMonthlyAllocations([legacy], "2026-02"), []);
  const renewed = updateMonthlyPlan(legacy, { Allocated_Amount: 200, End_Month: "" }, "2026-06", "allocation");
  assert.equal(getMonthlyAllocation(renewed, "2026-01").Allocated_Amount, 100);
  assert.equal(getMonthlyAllocation(renewed, "2026-03"), null);
  assert.equal(getMonthlyAllocation(renewed, "2026-06").Allocated_Amount, 200);
  assert.equal(getMonthlyAllocation(renewed, "2027-01").Actual_Used, 0);
});

test("replacing planned future changes preserves earlier versions and validates ranges/history", () => {
  let record = updateMonthlyPlan(salary, { Amount: 2500, End_Month: "" }, "2026-06", "income");
  record = updateMonthlyPlan(record, { Amount: 3000, End_Month: "" }, "2026-12", "income");
  record = updateMonthlyPlan(record, { Amount: 2700, End_Month: "" }, "2026-09", "income");
  assert.equal(getIncomeProjection([record], "2026-08").projected, 2500);
  assert.equal(getIncomeProjection([record], "2027-01").projected, 2700);
  assert.throws(() => validateMonthRange("2026-05", "2026-04"), /end month/);
  assert.throws(() => validateMonthRange("2026-13"), /valid start/);
  assert.throws(() => updateMonthlyPlan(salary, { Amount: 100 }, "2025-12", "income"), /before the original/);
  assert.throws(() => getMonthlyAllocation({ ...expense, Monthly_Actuals_JSON: "bad" }, "2026-01"), /invalid monthly payments/);
  assert.throws(() => getIncomeProjection([{ ...salary, Plan_Changes_JSON: "bad" }], "2026-01"), /invalid monthly change/);
});

test("range forecast validation covers each bounded month and known later commitments for ongoing plans", () => {
  const database = db();
  database.occasions.push({ Event_Date: "2030-07-12" });
  const months = getPlanningMonths(database, "2026-01", "2026-12");
  for (let month = 1; month <= 12; month++) assert.ok(months.includes(`2026-${String(month).padStart(2, "0")}`));
  assert.ok(getPlanningMonths(database, "2026-01", "").includes("2030-07"));
  assert.ok(getPlanningMonths(db([], []), "9999-12", "9999-12").includes("9999-12"));
});
