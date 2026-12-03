import { normalizeFrequency } from "./cashflow.js";

function getLoanDueDate(loan) {
  const date = String(loan.Next_Due_Date || "");
  const time = String(loan.Next_Due_Time || "09:00");
  const due = new Date(date.length === 10 ? `${date}T${time}` : date);
  return Number.isNaN(due.getTime()) ? null : due;
}

function getLoanSchedule(loan) {
  return {
    due: getLoanDueDate(loan),
    frequency: normalizeFrequency(loan.Payment_Frequency || "monthly"),
    interval: Number(loan.Payment_Interval || 1),
    anchorDay: Number(loan.Payment_Anchor_Day || String(loan.Next_Due_Date || "").slice(8, 10)) || 1
  };
}

function getLoanDueStatus(loan, now = new Date()) {
  if (loan.Status === "Settled" || Number(loan.Amount_Paid || 0) >= Number(loan.Total_Amount || 0)) {
    return { status: "Settled", due: getLoanDueDate(loan) };
  }
  const due = getLoanDueDate(loan);
  return { status: due && due <= now ? "Overdue" : "Upcoming", due };
}

function getLoanScheduleCount(loan, month, cutoff = null) {
  const { before, through, slots } = loanMonthOccurrences(loan, month, cutoff);
  return Math.max(0, Math.min(slots, through) - Math.min(slots, before));
}

function occurrencesThrough(schedule, cutoff) {
  const { due, frequency, interval, anchorDay } = schedule;
  if (!due || cutoff < due) return 0;
  if (frequency === "minute" || frequency === "hourly") {
    return Math.floor((cutoff - due) / (interval * (frequency === "minute" ? 60_000 : 3_600_000))) + 1;
  }
  if (frequency === "daily") {
    const days = (Date.UTC(cutoff.getFullYear(), cutoff.getMonth(), cutoff.getDate()) -
      Date.UTC(due.getFullYear(), due.getMonth(), due.getDate())) / 86_400_000;
    let periods = Math.floor(days / interval);
    const occurrence = new Date(due);
    occurrence.setDate(occurrence.getDate() + periods * interval);
    if (occurrence > cutoff) periods -= 1;
    return Math.max(0, periods + 1);
  }
  if (frequency === "monthly") {
    const months = (cutoff.getFullYear() - due.getFullYear()) * 12 + cutoff.getMonth() - due.getMonth();
    let periods = Math.floor(months / interval);
    if (monthlyOccurrence(due, periods * interval, anchorDay) > cutoff) periods -= 1;
    return Math.max(0, periods + 1);
  }
  throw new Error(`Unsupported payment frequency: ${frequency}`);
}

function loanMonthOccurrences(loan, month, cutoff) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error("Invalid month.");
  const schedule = getLoanSchedule(loan);
  const empty = { before: 0, through: 0, slots: 0 };
  if (loan.Status === "Settled" || !schedule.due ||
      !Number.isSafeInteger(schedule.interval) || schedule.interval < 1) return empty;
  const remainingPrincipal = Math.max(0, Number(loan.Total_Amount || 0) - Number(loan.Amount_Paid || 0));
  const installment = Number(loan.Installment_Amount || 0);
  if (!remainingPrincipal || !Number.isFinite(installment) || installment <= 0) return empty;
  const [year, monthNumber] = month.split("-").map(Number);
  const start = new Date(year, monthNumber - 1, 1);
  const end = new Date(year, monthNumber, 0, 23, 59, 59, 999);
  const through = occurrencesThrough(schedule, cutoff && cutoff < end ? cutoff : end);
  return {
    before: occurrencesThrough(schedule, new Date(start.getTime() - 1)),
    through,
    slots: Math.ceil((remainingPrincipal + Number(loan.Current_Installment_Paid || 0)) / installment)
  };
}

function getLoanScheduledAmount(loan, month, includeOverdue = false) {
  const { before, through } = loanMonthOccurrences(loan, month);
  const remaining = Math.max(0, Number(loan.Total_Amount || 0) - Number(loan.Amount_Paid || 0));
  const amountThrough = count => Math.min(remaining, Math.max(0,
    count * Number(loan.Installment_Amount || 0) - Number(loan.Current_Installment_Paid || 0)
  ));
  return Math.round(Math.max(0, amountThrough(through) - (includeOverdue ? 0 : amountThrough(before))) * 100) / 100;
}

function monthlyOccurrence(due, monthOffset, anchorDay) {
  const monthDate = new Date(due.getFullYear(), due.getMonth() + monthOffset, 1);
  const lastDay = new Date(monthDate.getFullYear(), monthDate.getMonth() + 1, 0).getDate();
  return new Date(
    monthDate.getFullYear(),
    monthDate.getMonth(),
    Math.min(anchorDay, lastDay),
    due.getHours(),
    due.getMinutes(),
    due.getSeconds(),
    due.getMilliseconds()
  );
}

function getNextDueAfterPayment(loan, periods = 1) {
  const schedule = getLoanSchedule(loan);
  if (!schedule.due) throw new Error("The loan next due date is invalid.");
  if (!Number.isSafeInteger(schedule.interval) || schedule.interval < 1 ||
      !Number.isSafeInteger(periods) || periods < 1) {
    throw new Error("The payment interval must be a positive whole number.");
  }

  if (schedule.frequency === "minute" || schedule.frequency === "hourly") {
    const intervalMilliseconds = schedule.interval * (schedule.frequency === "minute" ? 60_000 : 3_600_000);
    return new Date(schedule.due.getTime() + periods * intervalMilliseconds);
  }

  if (schedule.frequency === "monthly") {
    return monthlyOccurrence(schedule.due, periods * schedule.interval, schedule.anchorDay);
  }

  if (schedule.frequency === "daily") {
    const nextDue = new Date(schedule.due);
    nextDue.setDate(nextDue.getDate() + periods * schedule.interval);
    return nextDue;
  }

  throw new Error(`Unsupported payment frequency: ${schedule.frequency}`);
}

function toLocalDateTimeValue(date) {
  const pad = value => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export {
  getLoanDueDate,
  getLoanDueStatus,
  getLoanSchedule,
  getLoanScheduleCount,
  getLoanScheduledAmount,
  getNextDueAfterPayment,
  toLocalDateTimeValue
};
