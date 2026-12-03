import { getMonthlyBudget } from "../core/monthly-budget.js";
import { esc, fmt } from "../core/utils.js";

function showFormError(message) {
  let feedback = document.getElementById("financeFormFeedback");
  if (!feedback) {
    feedback = document.createElement("div");
    feedback.id = "financeFormFeedback";
    document.getElementById("modalBody").prepend(feedback);
  }
  feedback.className = "auth-msg err";
  feedback.setAttribute("role", "alert");
  feedback.innerHTML = esc(message);
  return feedback;
}

function confirmForecastOverride(before, after, months, saveAction, confirmed) {
  if (confirmed) return true;
  const exceeded = [...new Set(months)].filter(Boolean).map(month => ({
    month,
    previous: getMonthlyBudget(before, month).available,
    available: getMonthlyBudget(after, month).available
  })).filter(item => item.available < -0.005 && item.available < item.previous - 0.005);
  if (!exceeded.length) return true;
  const feedback = showFormError(`This plan exceeds the monthly income forecast: ${exceeded.map(item =>
    `${item.month} is over budget by ${fmt(-item.available)}`
  ).join("; ")}. You can revise the amounts or explicitly save this over-budget plan.`);
  feedback.insertAdjacentHTML("beforeend", `<p><button class="btn btn-danger btn-xs" onclick="${esc(saveAction)}">Save anyway</button></p>`);
  feedback.scrollIntoView({ block: "nearest" });
  return false;
}

export { showFormError, confirmForecastOverride };
