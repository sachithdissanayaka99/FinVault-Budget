import { getLoanDueDate, getNextDueAfterPayment, toLocalDateTimeValue } from "./payment-schedule.js";
import { uid } from "./utils.js";

function applyLoanPayment(loan, amount, paymentDate, comment = "") {
  const cents = value => Math.round(Number(value || 0) * 100);
  const remaining = cents(loan.Total_Amount) - cents(loan.Amount_Paid);
  const installment = cents(loan.Installment_Amount);
  if (!Number.isFinite(amount) || cents(amount) <= 0 || cents(amount) > remaining ||
      !paymentDate || Number.isNaN(new Date(paymentDate).getTime()) || installment <= 0 || !getLoanDueDate(loan)) {
    throw new Error("Enter a valid payment amount within the remaining balance and a valid payment date.");
  }
  const updated = { ...loan };
  const paidTowardInstallment = cents(loan.Current_Installment_Paid) + cents(amount);
  const completed = Math.floor(paidTowardInstallment / installment);
  if (completed) {
    const date = getNextDueAfterPayment(updated, completed);
    if (Number.isNaN(date.getTime())) throw new Error("This payment advances the schedule beyond a valid date.");
    const next = toLocalDateTimeValue(date);
    updated.Next_Due_Date = next.slice(0, 10);
    updated.Next_Due_Time = next.slice(11, 16);
  }
  updated.Amount_Paid = (cents(loan.Amount_Paid) + cents(amount)) / 100;
  updated.Current_Installment_Paid = (paidTowardInstallment % installment) / 100;
  updated.Paid_Installments = Number(loan.Paid_Installments || 0) + completed;
  updated.Status = updated.Amount_Paid >= Number(loan.Total_Amount) ? "Settled" : "Active";
  if (updated.Status === "Settled" && updated.Current_Installment_Paid > 0) {
    updated.Paid_Installments += 1;
    updated.Current_Installment_Paid = 0;
  }
  return {
    loan: updated,
    payment: {
      Payment_ID: uid("PAY"), Loan_ID: loan.Loan_ID, Month: paymentDate.slice(0, 7),
      Amount_Paid: cents(amount) / 100,
      Due_Date: toLocalDateTimeValue(getLoanDueDate(loan)),
      Previous_Due_Date: toLocalDateTimeValue(getLoanDueDate(loan)),
      Previous_Amount_Paid: Number(loan.Amount_Paid || 0),
      Previous_Paid_Installments: Number(loan.Paid_Installments || 0),
      Previous_Installment_Paid: Number(loan.Current_Installment_Paid || 0),
      Payment_Date: paymentDate, Comment: comment
    }
  };
}

function revertLoanPayment(loan, payment) {
  return {
    ...loan,
    Amount_Paid: payment.Previous_Amount_Paid ?? Math.max(0, Number(loan.Amount_Paid) - Number(payment.Amount_Paid)),
    Paid_Installments: payment.Previous_Paid_Installments ?? Math.max(0, Number(loan.Paid_Installments || 1) - 1),
    Current_Installment_Paid: payment.Previous_Installment_Paid ?? 0,
    Next_Due_Date: payment.Previous_Due_Date?.slice(0, 10) || loan.Next_Due_Date,
    Next_Due_Time: payment.Previous_Due_Date?.slice(11, 16) || loan.Next_Due_Time || "09:00",
    Status: "Active"
  };
}

export { applyLoanPayment, revertLoanPayment };
