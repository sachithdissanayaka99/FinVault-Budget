import { getIncomeOccurrenceCount } from "./cashflow.js";

function getLoanDueDate(loan) {
  const date = String(loan.Next_Due_Date || "");
  const time = String(loan.Next_Due_Time || "09:00");
  const due = new Date(date.length === 10 ? `${date}T${time}` : date);
  return Number.isNaN(due.getTime()) ? null : due;
}

function getLoanSchedule(loan) {
  return {
    due: getLoanDueDate(loan),
    frequency: String(loan.Payment_Frequency || "monthly").toLowerCase(),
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
  if (loan.Status === "Settled") return 0;
  const schedule = getLoanSchedule(loan);
  if (!schedule.due || !Number.isSafeInteger(schedule.interval) || schedule.interval < 1) return 0;
  const remainingPrincipal = Math.max(0, Number(loan.Total_Amount || 0) - Number(loan.Amount_Paid || 0));
  if (!remainingPrincipal) return 0;
  if (schedule.frequency === "monthly") {
    const [targetYear, targetMonth] = month.split("-").map(Number);
    const monthOffset = (targetYear - schedule.due.getFullYear()) * 12 + targetMonth - 1 - schedule.due.getMonth();
    if (monthOffset < 0 || monthOffset % schedule.interval !== 0) return 0;
    const occurrence = monthlyOccurrence(schedule.due, monthOffset, schedule.anchorDay);
    const monthEnd = new Date(targetYear, targetMonth, 0, 23, 59, 59, 999);
    if (occurrence < schedule.due || occurrence > monthEnd || (cutoff && occurrence > cutoff)) return 0;
    const remainingInstallments = Math.ceil(remainingPrincipal / Math.max(1, Number(loan.Installment_Amount || remainingPrincipal)));
    return Math.min(1, remainingInstallments);
  }
  const scheduledCount = getIncomeOccurrenceCount({
    Date: `${schedule.due.getFullYear()}-${String(schedule.due.getMonth() + 1).padStart(2, "0")}-${String(schedule.due.getDate()).padStart(2, "0")}T${String(schedule.due.getHours()).padStart(2, "0")}:${String(schedule.due.getMinutes()).padStart(2, "0")}`,
    Frequency: schedule.frequency,
    FrequencyInterval: schedule.interval,
    Amount: Number(loan.Installment_Amount || 0)
  }, month, cutoff);
  const remainingInstallments = Math.ceil(remainingPrincipal / Math.max(1, Number(loan.Installment_Amount || remainingPrincipal)));
  return Math.min(scheduledCount, remainingInstallments);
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

function getNextDueAfterPayment(loan, paidAt) {
  const schedule = getLoanSchedule(loan);
  if (!schedule.due) throw new Error("The loan next due date is invalid.");
  if (!Number.isSafeInteger(schedule.interval) || schedule.interval < 1) {
    throw new Error("The payment interval must be a positive whole number.");
  }

  const after = paidAt > schedule.due ? paidAt : schedule.due;
  if (schedule.frequency === "minute" || schedule.frequency === "hourly") {
    const intervalMilliseconds = schedule.interval * (schedule.frequency === "minute" ? 60_000 : 3_600_000);
    const periods = Math.floor((after.getTime() - schedule.due.getTime()) / intervalMilliseconds) + 1;
    return new Date(schedule.due.getTime() + periods * intervalMilliseconds);
  }

  if (schedule.frequency === "monthly") {
    let periods = Math.max(1, Math.floor(
      ((after.getFullYear() - schedule.due.getFullYear()) * 12 + after.getMonth() - schedule.due.getMonth()) /
      schedule.interval
    ));
    let nextDue = monthlyOccurrence(schedule.due, periods * schedule.interval, schedule.anchorDay);
    while (nextDue <= after) {
      periods += 1;
      nextDue = monthlyOccurrence(schedule.due, periods * schedule.interval, schedule.anchorDay);
    }
    return nextDue;
  }

  if (schedule.frequency === "daily") {
    const nextDue = new Date(schedule.due);
    do {
      nextDue.setDate(nextDue.getDate() + schedule.interval);
    } while (nextDue <= after);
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
  getNextDueAfterPayment,
  toLocalDateTimeValue
};
