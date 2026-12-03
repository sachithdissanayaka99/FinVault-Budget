import { uid } from "./utils.js";

function updateOccasionPayments(payments, expense, amount, paymentDate, notes = "") {
  if (!Number.isFinite(amount)) throw new Error("Enter a valid expense payment amount.");
  const updated = payments.map(payment => ({ ...payment }));
  const cents = Math.round(amount * 100);
  if (cents > 0) {
    if (!paymentDate || Number.isNaN(new Date(paymentDate).getTime())) {
      throw new Error("A valid payment date is required to record an expense payment.");
    }
    updated.push({
      Payment_ID: uid("OCP"),
      Expense_ID: expense.Expense_ID,
      Occasion_ID: expense.Occasion_ID,
      Month: paymentDate.slice(0, 7),
      Amount_Paid: cents / 100,
      Payment_Date: paymentDate,
      Notes: notes
    });
  } else if (cents < 0) {
    let reduction = -cents;
    const latestFirst = updated.filter(payment => payment.Expense_ID === expense.Expense_ID)
      .sort((a, b) => String(b.Payment_Date).localeCompare(String(a.Payment_Date)));
    for (const payment of latestFirst) {
      if (!reduction) break;
      const current = Math.round(Number(payment.Amount_Paid || 0) * 100);
      const adjusted = Math.min(current, reduction);
      payment.Amount_Paid = (current - adjusted) / 100;
      reduction -= adjusted;
    }
  }
  return updated.filter(payment => Number(payment.Amount_Paid || 0) > 0);
}

export { updateOccasionPayments };
