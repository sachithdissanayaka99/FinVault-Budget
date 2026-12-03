import { isPlanActive, resolveMonthlyPlan } from "./monthly-plans.js";

const FIXED_INTERVALS = {
  minute: 60_000,
  hourly: 60 * 60_000
};

function normalizeFrequency(value = "once") {
  const frequency = String(value).trim().toLowerCase();
  return {
    "one-time": "once",
    "every minute": "minute",
    "minute(s)": "minute",
    "hour(s)": "hourly",
    "day(s)": "daily",
    "month(s)": "monthly",
    "year(s)": "yearly"
  }[frequency] || frequency;
}

function parseLocalDateTime(value, fallbackTime = "00:00") {
  const raw = String(value || "");
  const normalized = raw.length === 10 ? `${raw}T${fallbackTime}` : raw;
  const date = new Date(normalized);
  return Number.isNaN(date.getTime()) ? null : date;
}

function monthBounds(month) {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new Error("Invalid month.");
  const [year, monthIndex] = month.split("-").map(Number);
  if (monthIndex < 1 || monthIndex > 12) throw new Error("Invalid month.");
  return {
    start: new Date(year, monthIndex - 1, 1, 0, 0, 0, 0),
    end: new Date(year, monthIndex, 0, 23, 59, 59, 999)
  };
}

function isWithinRange(date, start, end) {
  return date >= start && date <= end;
}

function getIncomeOccurrenceCount(income, month, cutoff = null) {
  const bounds = monthBounds(month);
  income = resolveMonthlyPlan(income, month, "income");
  if (!isPlanActive(income, month)) return 0;
  const end = cutoff && cutoff < bounds.end ? cutoff : bounds.end;
  const start = parseLocalDateTime(income.Date);
  if (!start || start > end) return 0;

  const frequency = normalizeFrequency(income.Frequency || "once");
  const frequencyInterval = Number(income.FrequencyInterval || 1);
  if (!Number.isSafeInteger(frequencyInterval) || frequencyInterval < 1) {
    throw new Error("Recurrence interval must be a positive whole number.");
  }
  if (frequency === "once") return isWithinRange(start, bounds.start, end) ? 1 : 0;

  if (frequency === "monthly" || frequency === "yearly") {
    if (frequency === "yearly" && start.getMonth() !== bounds.start.getMonth()) return 0;
    if (bounds.end < start) return 0;
    const elapsedIntervals = frequency === "monthly"
      ? (bounds.start.getFullYear() - start.getFullYear()) * 12 + bounds.start.getMonth() - start.getMonth()
      : bounds.start.getFullYear() - start.getFullYear();
    if (elapsedIntervals < 0 || elapsedIntervals % frequencyInterval !== 0) return 0;
    const anchorDay = start.getDate();
    const lastDay = new Date(bounds.start.getFullYear(), bounds.start.getMonth() + 1, 0).getDate();
    const occurrence = new Date(
      bounds.start.getFullYear(),
      bounds.start.getMonth(),
      Math.min(anchorDay, lastDay),
      start.getHours(),
      start.getMinutes(),
      start.getSeconds(),
      start.getMilliseconds()
    );
    if (occurrence < start) return 0;
    if (frequency === "yearly" && occurrence.getFullYear() < start.getFullYear()) return 0;
    return isWithinRange(occurrence, bounds.start, end) ? 1 : 0;
  }

  if (frequency === "daily") {
    const dayStart = Date.UTC(start.getFullYear(), start.getMonth(), start.getDate());
    const dayBounds = Date.UTC(bounds.start.getFullYear(), bounds.start.getMonth(), bounds.start.getDate());
    const firstInterval = Math.max(0, Math.ceil((dayBounds - dayStart) / 86_400_000 / frequencyInterval));
    const occurrence = new Date(start);
    occurrence.setDate(occurrence.getDate() + firstInterval * frequencyInterval);
    let count = 0;
    while (occurrence <= end) {
      if (isWithinRange(occurrence, bounds.start, end)) count += 1;
      occurrence.setDate(occurrence.getDate() + frequencyInterval);
    }
    return count;
  }

  const baseInterval = FIXED_INTERVALS[frequency];
  if (!baseInterval) throw new Error(`Unsupported recurrence frequency: ${frequency}`);
  const interval = baseInterval * frequencyInterval;
  const firstInRange = Math.max(0, Math.ceil((bounds.start.getTime() - start.getTime()) / interval));
  const lastInRange = Math.floor((end.getTime() - start.getTime()) / interval);
  return Math.max(0, lastInRange - firstInRange + 1);
}

function getIncomeProjection(incomes, month, now = new Date()) {
  const bounds = monthBounds(month);
  const asOf = now < bounds.end ? now : bounds.end;
  const sources = incomes.map(record => {
    const income = resolveMonthlyPlan(record, month, "income");
    const amount = Number(income.Amount || 0);
    if (!Number.isFinite(amount) || amount <= 0) {
      return { income, accrued: 0, projected: 0, occurrences: 0 };
    }
    const occurrences = getIncomeOccurrenceCount(income, month);
    const accruedOccurrences = getIncomeOccurrenceCount(income, month, asOf);
    return {
      income,
      occurrences,
      accrued: Math.round(amount * accruedOccurrences * 100) / 100,
      projected: Math.round(amount * occurrences * 100) / 100
    };
  });

  return {
    sources: sources.filter(source => source.occurrences > 0),
    accrued: Math.round(sources.reduce((sum, source) => sum + source.accrued, 0) * 100) / 100,
    projected: Math.round(sources.reduce((sum, source) => sum + source.projected, 0) * 100) / 100
  };
}

export { getIncomeOccurrenceCount, getIncomeProjection, normalizeFrequency };
