function isValidMonth(month) {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(month) && Number(month.slice(0, 4)) >= 1900;
}

function validateMonthRange(start, end = "") {
  if (!isValidMonth(start) || (end && (!isValidMonth(end) || end < start))) {
    throw new Error("Choose a valid start month and an end month on or after it, or leave the end month blank for ongoing.");
  }
}

function shiftMonth(month, offset) {
  const [year, number] = month.split("-").map(Number);
  const date = new Date(year, number - 1 + offset, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function monthsBetween(start, end) {
  validateMonthRange(start, end);
  const months = [];
  for (let month = start; month <= end; month = shiftMonth(month, 1)) {
    months.push(month);
    if (month === end) break;
  }
  return months;
}

function dateInMonth(value, month) {
  if (!value) return "";
  const [year, number] = month.split("-").map(Number);
  const lastDay = new Date(year, number, 0).getDate();
  const day = Math.min(Number(value.slice(8, 10)), lastDay);
  return `${month}-${String(day).padStart(2, "0")}${value.slice(10)}`;
}

function getDeadlineDate(value) {
  if (!value) return null;
  const raw = String(value);
  const date = new Date(raw.length === 10 ? `${raw}T23:59` : raw);
  return Number.isNaN(date.getTime()) ? null : date;
}

function planChanges(record) {
  let changes;
  try {
    changes = JSON.parse(record.Plan_Changes_JSON || "[]");
  } catch {
    throw new Error(`Plan ${record.ID} has invalid monthly change history.`);
  }
  if (!Array.isArray(changes) || changes.some((change, index) =>
    !change || !isValidMonth(change.Effective_Month) ||
    (index > 0 && change.Effective_Month <= changes[index - 1].Effective_Month)
  )) throw new Error(`Plan ${record.ID} has invalid monthly change history.`);
  return changes;
}

function basePlanRange(record, kind) {
  const start = record.Start_Month || (kind === "income" ? String(record.Date || "").slice(0, 7)
    : record.Month || String(record.Due_Date || "").slice(0, 7));
  const end = record.Start_Month || kind === "income" ? record.End_Month || "" : start;
  return { Start_Month: start, End_Month: end };
}

function resolveMonthlyPlan(record, month, kind) {
  const change = planChanges(record).filter(item => item.Effective_Month <= month).at(-1);
  return { ...record, ...basePlanRange(record, kind), ...change, ID: record.ID, Month: record.Month };
}

function isPlanActive(plan, month) {
  return Boolean(plan.Start_Month && month >= plan.Start_Month && (!plan.End_Month || month <= plan.End_Month));
}

function updateMonthlyPlan(record, values, fromMonth, kind) {
  validateMonthRange(fromMonth, values.End_Month);
  if (fromMonth < basePlanRange(record, kind).Start_Month) {
    throw new Error("Changes cannot start before the original plan. Add a separate entry for earlier months.");
  }
  const changes = planChanges(record).filter(change => change.Effective_Month < fromMonth);
  changes.push({ ...values, Start_Month: fromMonth, Effective_Month: fromMonth });
  return { ...record, Plan_Changes_JSON: JSON.stringify(changes) };
}

function allocationActuals(record) {
  let actuals;
  try {
    actuals = JSON.parse(record.Monthly_Actuals_JSON || "{}");
  } catch {
    throw new Error(`Expense ${record.ID} has invalid monthly payments.`);
  }
  if (!actuals || Array.isArray(actuals) || typeof actuals !== "object" ||
      Object.entries(actuals).some(([month, amount]) => !isValidMonth(month) ||
        typeof amount !== "number" || !Number.isFinite(amount) || amount < 0)) {
    throw new Error(`Expense ${record.ID} has invalid monthly payments.`);
  }
  return actuals;
}

function getMonthlyAllocation(record, month) {
  const plan = resolveMonthlyPlan(record, month, "allocation");
  const active = isPlanActive(plan, month);
  const actuals = allocationActuals(record);
  const originalMonth = record.Month || basePlanRange(record, "allocation").Start_Month;
  const actual = actuals[month] ?? (originalMonth === month ? Number(record.Actual_Used || 0) : 0);
  if (!active && !actual) return null;
  const due = plan.Start_Month !== plan.End_Month ? dateInMonth(plan.Due_Date, month) : plan.Due_Date;
  const target = active ? Number(plan.Allocated_Amount) : 0;
  return {
    ...plan,
    Month: month,
    Actual_Used: actual,
    Allocated_Amount: target,
    Due_Date: active ? due : "",
    Status: actual >= target ? "Achieved" : actual > 0 ? "In Progress" : "Pending"
  };
}

function getMonthlyAllocations(records, month) {
  return records.map(record => getMonthlyAllocation(record, month)).filter(Boolean);
}

function setAllocationActual(record, month, amount) {
  if (!getMonthlyAllocation(record, month)) throw new Error("This expense is not active in that month.");
  if (!Number.isFinite(amount) || amount < 0) throw new Error("Enter a valid non-negative paid amount.");
  const actuals = { ...allocationActuals(record), [month]: Math.round(amount * 100) / 100 };
  return {
    ...record,
    ...(record.Month === month ? { Actual_Used: actuals[month] } : {}),
    Monthly_Actuals_JSON: JSON.stringify(actuals)
  };
}

function getAllocationDueOccurrences(records, throughMonth) {
  return records.flatMap(record => {
    const start = basePlanRange(record, "allocation").Start_Month;
    if (!start || start > throughMonth) return [];
    return monthsBetween(start, throughMonth).map(month => getMonthlyAllocation(record, month))
      .filter(item => item?.Due_Date && Number(item.Actual_Used) < Number(item.Allocated_Amount));
  });
}

function getPlanningMonths(db, start, end) {
  const horizon = shiftMonth(start, 11);
  const months = new Set(monthsBetween(start, end || (isValidMonth(horizon) ? horizon : "9999-12")));
  const records = [...db.salaries, ...db.allocations];
  const plans = records.flatMap(record => [record, ...planChanges(record)]);
  [...plans, ...db.loans, ...db.occasions, ...db.occasionExpenses].forEach(record => {
    for (const field of ["Month", "Start_Month", "End_Month", "Date", "Due_Date", "Next_Due_Date", "Event_Date"]) {
      const month = String(record[field] || "").slice(0, 7);
      if (!isValidMonth(month)) continue;
      for (const candidate of [shiftMonth(month, -1), month, shiftMonth(month, 1)]) {
        if (candidate >= start && isValidMonth(candidate)) months.add(candidate);
      }
    }
  });
  return [...months].sort();
}

export {
  dateInMonth, getDeadlineDate, getAllocationDueOccurrences, getMonthlyAllocation, getMonthlyAllocations,
  getPlanningMonths, isPlanActive, resolveMonthlyPlan, setAllocationActual,
  updateMonthlyPlan, validateMonthRange
};
