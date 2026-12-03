import { getIncomeProjection, normalizeFrequency } from "../core/cashflow.js";
import { getMonthlyBudget } from "../core/monthly-budget.js";
import {
  dateInMonth, getDeadlineDate, getMonthlyAllocation, getMonthlyAllocations, getPlanningMonths,
  resolveMonthlyPlan, setAllocationActual, updateMonthlyPlan, validateMonthRange
} from "../core/monthly-plans.js";
import { esc, fmt, uid } from "../core/utils.js";
import { persistAndRender, renderAllUserViews } from "../main.js";
import { currentYM, state } from "../state.js";
import { closeModal, openModal } from "../ui/modal.js";
import { confirmForecastOverride, showFormError } from "../ui/form-feedback.js";
import { showToast } from "../ui/toast.js";

const INCOME_FREQUENCIES = [
  ["once", "One-time"],
  ["minute", "Every minute"],
  ["hourly", "Hourly"],
  ["daily", "Daily"],
  ["monthly", "Monthly"],
  ["yearly", "Yearly"]
];

function localDateTimeInput(date = new Date()) {
  const pad = value => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function incomeFrequencyLabel(frequency) {
  return INCOME_FREQUENCIES.find(([value]) => value === normalizeFrequency(frequency))?.[1] || "One-time";
}

function openSalaryModal(id = null) {
    const record = id ? state.db.salaries.find(s => s.ID === id) : null;
    if (id && !record) return showToast("This income entry no longer exists. Refresh the workspace.");
    const ym = document.getElementById("activeMonth").value || currentYM;
    const from = record ? [ym, resolveMonthlyPlan(record, ym, "income").Start_Month].sort().at(-1) : ym;
    const item = record ? resolveMonthlyPlan(record, from, "income") : null;
    const defaultDate = dateInMonth(localDateTimeInput(), from);
    const itemDate = item?.Date
      ? item.Date.length === 10 ? `${item.Date}T09:00` : item.Date.slice(0, 16)
      : defaultDate;
    openModal(item ? "Edit Income Entry" : "Add Salary / Income", `
      <div class="form-grid">
        <div class="field">
          <label>${item ? "Apply Changes From" : "Start Month"}</label>
          <input type="month" id="fSalFrom" min="1900-01" value="${esc(from)}" ${item ? "" : 'onchange="syncSalaryStart()"'} />
        </div>
        <div class="field">
          <label>End Month (blank = ongoing)</label>
          <input type="month" id="fSalEnd" min="${esc(from)}" value="${esc(item?.End_Month >= from ? item.End_Month : "")}" />
        </div>
        <div class="field">
          <label>First Receipt / Recurrence Anchor</label>
          <input type="datetime-local" id="fSalDate" value="${esc(itemDate)}" />
        </div>
        <div class="field">
          <label>Income Source</label>
          <input type="text" id="fSalSource" value="${esc(item ? item.Source_Name : "")}" placeholder="Primary Salary, Bonus" />
        </div>
        <div class="field">
          <label>Amount</label>
          <input type="number" id="fSalAmt" min="0.01" step="0.01" value="${item ? item.Amount : ""}" placeholder="0.00" />
        </div>
        <div class="field">
          <label>Auto-renew</label>
          <select id="fSalFrequency">
            ${INCOME_FREQUENCIES.map(([value, label]) =>
              `<option value="${value}" ${normalizeFrequency(item ? item.Frequency || "once" : "monthly") === value ? "selected" : ""}>${label}</option>`
            ).join("")}
          </select>
        </div>
      </div>
      <p class="item-meta">Choose January through December for a full year, or leave the end month blank for ongoing income. Receipt timing repeats from the anchor date.${item ? " Earlier months stay unchanged. Saving replaces any planned changes from the selected month onward." : ""}</p>
      <div class="field" style="margin-top:0.7rem;">
        <label>Notes</label>
        <input type="text" id="fSalNotes" value="${esc(item ? item.Notes : "")}" placeholder="Optional reference" />
      </div>
      <button class="btn" style="width:100%; margin-top:0.85rem;" onclick="saveSalaryForm('${id || ""}')">
        ${item ? "Update Income" : "Save Income"}
      </button>
    `);
  }

function saveSalaryForm(id, confirmed = false) {
    const source = document.getElementById("fSalSource").value.trim();
    const amt = Number(document.getElementById("fSalAmt").value);
    const startDate = document.getElementById("fSalDate").value;
    if (!source || !Number.isFinite(amt) || amt <= 0 || !startDate || Number.isNaN(new Date(startDate).getTime())) {
      return showFormError("Enter a valid income source, amount, and start date.");
    }

    const from = document.getElementById("fSalFrom").value;
    const end = document.getElementById("fSalEnd").value;
    const frequency = normalizeFrequency(document.getElementById("fSalFrequency").value);
    if (!INCOME_FREQUENCIES.some(([value]) => value === frequency)) return showFormError("Select a valid renewal frequency.");
    const previous = id ? state.db.salaries.find(income => income.ID === id) : null;
    if (id && !previous) return showFormError("This income entry no longer exists. Reopen the form.");
    const values = {
      Start_Month: from,
      End_Month: end,
      Source_Name: source,
      Amount: amt,
      Date: startDate,
      Frequency: frequency,
      Notes: document.getElementById("fSalNotes").value.trim()
    };
    let record;
    try {
      validateMonthRange(from, end);
      if (startDate.slice(0, 7) > from) throw new Error("The first receipt must be in or before the start month.");
      record = previous ? updateMonthlyPlan(previous, values, from, "income")
        : { ID: uid("SAL"), Month: from, ...values };
    } catch (error) {
      return showFormError(error.message);
    }

    const salaries = id ? state.db.salaries.map(income => income.ID === id ? record : income) : [...state.db.salaries, record];
    const selectedMonth = document.getElementById("activeMonth").value || currentYM;
    const after = { ...state.db, salaries };
    if (!confirmForecastOverride(state.db, after, [...getPlanningMonths(after, from, end), selectedMonth],
      `saveSalaryForm('${id || ""}', true)`, confirmed)) return;
    state.db.salaries = salaries;
    closeModal();
    persistAndRender(`${id ? "Update" : "Add"} income: ${source}`, "salary");
  }

function deleteSalary(id) {
    if (!confirm("Delete this income entry for all months, including its change history?")) return;
    state.db.salaries = state.db.salaries.filter(s => s.ID !== id);
    persistAndRender(`Delete income ${id}`, "salary");
  }

function openAllocModal(id = null) {
    const record = id ? state.db.allocations.find(a => a.ID === id) : null;
    if (id && !record) return showToast("This expense no longer exists. Refresh the workspace.");
    const ym = document.getElementById("activeMonth").value || currentYM;
    const from = record ? [ym, resolveMonthlyPlan(record, ym, "allocation").Start_Month].sort().at(-1) : ym;
    const item = record ? resolveMonthlyPlan(record, from, "allocation") : null;
    const actual = record ? getMonthlyAllocation(record, from)?.Actual_Used || 0 : 0;
    openModal(item ? "Edit Allocation" : "Add Expense / Allocation", `
      <div class="form-grid">
        <div class="field">
          <label>${item ? "Apply Changes From" : "Start Month"}</label>
          <input type="month" id="fAlcMonth" min="1900-01" value="${esc(from)}" onchange="syncAllocationStart('${id || ""}')" />
        </div>
        <div class="field">
          <label>End Month (blank = ongoing)</label>
          <input type="month" id="fAlcEnd" min="${esc(from)}" value="${esc(item?.End_Month >= from ? item.End_Month : "")}" />
        </div>
        <div class="field">
          <label>Category Type</label>
          <input type="text" id="fAlcType" list="expenseTypes" value="${esc(item?.Bucket_Type || "Bills")}" placeholder="Choose or enter a new expense type" />
          <datalist id="expenseTypes">${[...new Set(["Savings", "Bills", "Living", "Investment", "Debt", "Other", ...state.db.allocations.map(allocation => allocation.Bucket_Type)])]
            .filter(Boolean).map(type => `<option value="${esc(type)}"></option>`).join("")}</datalist>
        </div>
        <div class="field">
          <label>Sub-type (optional)</label>
          <input type="text" id="fAlcSubType" value="${esc(item?.Sub_Type || "")}" placeholder="Electricity, Groceries, Emergency fund" />
        </div>
        <div class="field">
          <label>First Due Date &amp; Time (optional)</label>
          <input type="datetime-local" id="fAlcDue" value="${esc(dateInMonth(item?.Due_Date || "", from))}" />
        </div>
        <div class="field">
          <label>Allocation / Task Name</label>
          <input type="text" id="fAlcName" value="${esc(item ? item.Category_Name : "")}" placeholder="Savings Goal, Utilities" />
        </div>
        <div class="field">
          <label>Target Allocation</label>
          <input type="number" id="fAlcAlloc" value="${item ? item.Allocated_Amount : ""}" placeholder="0.00" />
        </div>
        <div class="field">
          <label>Actual Paid in Selected Start Month</label>
          <input type="number" id="fAlcUsed" min="0" step="0.01" value="${actual}" placeholder="0.00" />
        </div>
        <p class="item-meta">The target repeats each month in this range. Payments are separate for each month. Deadlines repeat on the same day and time (or the last day of a shorter month).${item ? " Earlier months and recorded payments stay unchanged. Saving replaces planned changes from the selected month onward." : ""}</p>
        <div class="field">
          <label>Payment Status</label>
          <p>Calculated automatically from the target and actual paid amount.</p>
        </div>
      </div>
      <div class="field" style="margin-top:0.7rem;">
        <label>Notes</label>
        <input type="text" id="fAlcNotes" value="${esc(item ? item.Notes : "")}" placeholder="Optional notes" />
      </div>
      <button class="btn btn-accent" style="width:100%; margin-top:0.85rem;" onclick="saveAllocForm('${id || ""}')">
        ${item ? "Update Allocation" : "Save Allocation"}
      </button>
    `);
  }

function saveAllocForm(id, confirmed = false) {
    const name = document.getElementById("fAlcName").value.trim();
    const alloc = Number(document.getElementById("fAlcAlloc").value);
    const used = Number(document.getElementById("fAlcUsed").value || 0);
    const month = document.getElementById("fAlcMonth").value;
    const end = document.getElementById("fAlcEnd").value;
    if (!name || !Number.isFinite(alloc) || alloc <= 0 || !Number.isFinite(used) || used < 0 || !month) {
      return showFormError("Enter a valid allocation name, target amount, contributed amount, and period.");
    }

    const type = document.getElementById("fAlcType").value.trim();
    const due = document.getElementById("fAlcDue").value;
    if (!type || (due && Number.isNaN(new Date(due).getTime()))) return showFormError("Enter an expense type and a valid optional due date.");
    const values = {
      Start_Month: month,
      End_Month: end,
      Category_Name: name,
      Bucket_Type: type,
      Sub_Type: document.getElementById("fAlcSubType").value.trim(),
      Due_Date: due,
      Allocated_Amount: alloc,
      Notes: document.getElementById("fAlcNotes").value.trim()
    };
    const previous = id ? state.db.allocations.find(allocation => allocation.ID === id) : null;
    if (id && !previous) return showFormError("This allocation no longer exists. Reopen the form.");
    let record;
    try {
      validateMonthRange(month, end);
      if (due && due.slice(0, 7) !== month) throw new Error("Choose the first deadline within the selected start month.");
      const previousDue = previous && resolveMonthlyPlan(previous, month, "allocation").Due_Date;
      if (end !== month && due && previousDue && dateInMonth(previousDue, month) === due) {
        values.Due_Date = previousDue;
      }
      record = previous ? updateMonthlyPlan(previous, values, month, "allocation")
        : { ID: uid("ALC"), Month: month, Actual_Used: 0, ...values };
      record = setAllocationActual(record, month, used);
    } catch (error) {
      return showFormError(error.message);
    }
    const allocations = id ? state.db.allocations.map(allocation => allocation.ID === id ? record : allocation) : [...state.db.allocations, record];
    const after = { ...state.db, allocations };
    if (!confirmForecastOverride(state.db, after, getPlanningMonths(after, month, end),
      `saveAllocForm('${id || ""}', true)`, confirmed)) return;
    state.db.allocations = allocations;
    changeActiveMonth(month);
    closeModal();
    persistAndRender(`${id ? "Update" : "Add"} allocation: ${name}`, "salary");
  }

function deleteAlloc(id) {
    if (!confirm("Delete this allocation for all months, including its recorded payments?")) return;
    state.db.allocations = state.db.allocations.filter(a => a.ID !== id);
    persistAndRender(`Delete allocation ${id}`, "salary");
  }

function openAllocationPayment(id, month = document.getElementById("activeMonth").value || currentYM) {
  const record = state.db.allocations.find(item => item.ID === id);
  const allocation = record && getMonthlyAllocation(record, month);
  if (!allocation) return showToast("This expense is not available in that month. Refresh the workspace.");
  const remaining = Math.max(0, Number(allocation.Allocated_Amount) - Number(allocation.Actual_Used || 0));
  openModal(`Record payment - ${allocation.Category_Name}`, `
    <p>Month: <strong>${esc(month)}</strong>. Remaining: <strong>${fmt(remaining)}</strong>. Enter the full amount or a partial payment.</p>
    <div class="field"><label>Payment amount</label><input id="fAllocationPayment" type="number" min="0.01" step="0.01" value="${remaining}" /></div>
    <button class="btn btn-success" onclick="saveAllocationPayment('${id}', '${esc(month)}')">Record Payment</button>
  `);
}

function saveAllocationPayment(id, month) {
  const record = state.db.allocations.find(item => item.ID === id);
  const allocation = record && getMonthlyAllocation(record, month);
  const amount = Number(document.getElementById("fAllocationPayment").value);
  if (!allocation || !Number.isFinite(amount) || amount <= 0 ||
      amount > Number(allocation.Allocated_Amount) - Number(allocation.Actual_Used || 0)) {
    return showFormError("Enter a payment amount no greater than the remaining allocation.");
  }
  const updated = setAllocationActual(record, month, Number(allocation.Actual_Used || 0) + amount);
  state.db.allocations = state.db.allocations.map(item => item.ID === id ? updated : item);
  closeModal();
  persistAndRender(`Pay allocation ${id}`, "salary");
}

function syncSalaryStart() {
  const month = document.getElementById("fSalFrom").value;
  if (month) document.getElementById("fSalDate").value = dateInMonth(document.getElementById("fSalDate").value, month);
}

function syncAllocationStart(id) {
  const month = document.getElementById("fAlcMonth").value;
  if (!month) return;
  const due = document.getElementById("fAlcDue");
  const record = state.db.allocations.find(item => item.ID === id);
  const anchor = record ? resolveMonthlyPlan(record, month, "allocation").Due_Date : due.value;
  due.value = dateInMonth(anchor || "", month);
  document.getElementById("fAlcUsed").value = record ? getMonthlyAllocation(record, month)?.Actual_Used || 0 : 0;
}

function renderSalaryView() {
    const ym = document.getElementById("activeMonth").value || currentYM;
    const expenseMonth = document.getElementById("expenseMonth");
    if (expenseMonth && expenseMonth.value !== ym) expenseMonth.value = ym;
    const monthlyBudget = getMonthlyBudget(state.db, ym);
    const incomeProjection = getIncomeProjection(state.db.salaries, ym);
    const mSals = state.db.salaries.map(record => incomeProjection.sources.find(source => source.income.ID === record.ID) ||
      { income: resolveMonthlyPlan(record, ym, "income"), occurrences: 0, projected: 0, accrued: 0 });
    const mAllocs = getMonthlyAllocations(state.db.allocations, ym);

    const totSalary = monthlyBudget.projectedIncome;
    const accruedIncome = incomeProjection.accrued;
    const totAlloc = monthlyBudget.allocated;
    const unallocated = monthlyBudget.available;
    document.getElementById("salKpis").innerHTML = `
      <div class="kpi"><div class="lbl">Projected Income</div><div class="val">${fmt(totSalary)}</div><div class="sub">${incomeProjection.sources.length} active source(s) in ${ym}</div></div>
      <div class="kpi"><div class="lbl">Allocated</div><div class="val">${fmt(totAlloc)}</div><div class="sub">${mAllocs.length} item(s)</div></div>
      <div class="kpi ${unallocated < 0 ? "danger" : ""}"><div class="lbl">Unallocated</div><div class="val">${fmt(unallocated)}</div><div class="sub">${unallocated < 0 ? "Over-allocated" : "Available"}</div></div>
      <div class="kpi"><div class="lbl">Accrued to Date</div><div class="val">${fmt(accruedIncome)}</div><div class="sub">Estimated received so far</div></div>
    `;

    document.getElementById("salariesTable").innerHTML = mSals.length ? mSals.map(({ income, occurrences, projected, accrued }) => `
      <div class="item-box">
        <div class="item-box-top">
          <div>
            <div class="item-title">${esc(income.Source_Name)} <span class="badge b-teal">${esc(incomeFrequencyLabel(income.Frequency || "once"))}</span></div>
            <div class="item-meta">Range: <strong>${esc(income.Start_Month)} to ${esc(income.End_Month || "Ongoing")}</strong> | Receipt anchor: ${esc(String(income.Date || "").replace("T", " "))}</div>
            <div class="item-meta">Per receipt: <strong>${fmt(income.Amount)}</strong> | Receipts in ${esc(ym)}: <strong>${occurrences}</strong></div>
            <div class="item-meta">Accrued this month: <strong>${fmt(accrued)}</strong> | Monthly projection: <strong>${fmt(projected)}</strong></div>
            ${income.Notes ? `<div class="item-meta">${esc(income.Notes)}</div>` : ""}
          </div>
          <div class="actions-cell">
            <button class="btn btn-xs btn-outline" onclick="openSalaryModal('${income.ID}')">Edit</button>
            <button class="btn btn-xs btn-danger" onclick="deleteSalary('${income.ID}')">Delete</button>
          </div>
        </div>
      </div>
    `).join("") : `<div class="empty-state">No income recorded for ${ym}.</div>`;

  }

function renderExpensesView() {
    const ym = document.getElementById("activeMonth").value || currentYM;
    const monthInput = document.getElementById("expenseMonth");
    if (monthInput && monthInput.value !== ym) monthInput.value = ym;
    const monthlyBudget = getMonthlyBudget(state.db, ym);
    const allocations = getMonthlyAllocations(state.db.allocations, ym);
    const allocated = monthlyBudget.allocated;
    const available = monthlyBudget.available;

    document.getElementById("expenseKpis").innerHTML = `
      <div class="kpi"><div class="lbl">Monthly Income Forecast</div><div class="val">${fmt(monthlyBudget.projectedIncome)}</div></div>
      <div class="kpi"><div class="lbl">Planned Allocations</div><div class="val">${fmt(allocated)}</div><div class="sub">${allocations.length} item(s)</div></div>
      <div class="kpi"><div class="lbl">Loan & Occasion Commitments</div><div class="val">${fmt(monthlyBudget.loanCommitments + monthlyBudget.occasionCommitments)}</div></div>
      <div class="kpi ${available < 0 ? "danger" : ""}"><div class="lbl">Available to Allocate</div><div class="val">${fmt(available)}</div></div>
    `;

    document.getElementById("allocTable").innerHTML = allocations.length ? allocations.map(allocation => {
      const due = getDeadlineDate(allocation.Due_Date);
      const unpaid = Number(allocation.Actual_Used) < Number(allocation.Allocated_Amount);
      const status = unpaid && due && due <= new Date() ? "Overdue" : allocation.Status;
      const badgeClass = status === "Overdue" ? "b-red" : status === "Achieved" ? "b-green" : status === "In Progress" ? "b-yellow" : "b-teal";
      const pct = Number(allocation.Allocated_Amount) > 0
        ? Math.min(100, Math.round(Number(allocation.Actual_Used) / Number(allocation.Allocated_Amount) * 100)) : 100;
      return `
        <div class="item-box">
          <div class="item-box-top">
            <div>
              <div class="item-title">${esc(allocation.Category_Name)} <span class="badge ${badgeClass}">${esc(status)}</span></div>
              <div class="item-meta">${esc(allocation.Bucket_Type)}${allocation.Sub_Type ? ` / ${esc(allocation.Sub_Type)}` : ""} | Range: <strong>${esc(allocation.Start_Month)} to ${esc(allocation.End_Month || "Ongoing")}</strong></div>
              <div class="item-meta">${esc(ym)} target: <strong>${fmt(allocation.Allocated_Amount)}</strong> | Paid: <strong>${fmt(allocation.Actual_Used)}</strong> | Remaining: <strong>${fmt(Math.max(0, Number(allocation.Allocated_Amount) - Number(allocation.Actual_Used)))}</strong></div>
              ${allocation.Due_Date ? `<div class="item-meta">Due: <strong>${esc(allocation.Due_Date.replace("T", " "))}</strong></div>` : ""}
              ${allocation.Notes ? `<div class="item-meta">${esc(allocation.Notes)}</div>` : ""}
            </div>
            <div class="actions-cell">
              ${unpaid ? `<button class="btn btn-xs btn-success" onclick="openAllocationPayment('${allocation.ID}', '${esc(ym)}')">Pay / Partial</button>` : ""}
              <button class="btn btn-xs btn-outline" onclick="openAllocModal('${allocation.ID}')">Edit</button>
              <button class="btn btn-xs btn-danger" onclick="deleteAlloc('${allocation.ID}')">Delete</button>
            </div>
          </div>
          <div class="pbar"><div class="pfill ${status === "Overdue" ? "over" : !unpaid ? "done" : ""}" style="width:${pct}%"></div></div>
        </div>
      `;
    }).join("") : `<div class="empty-state">No allocations configured for ${ym}.</div>`;
  }

function changeActiveMonth(month) {
  if (!month) return;
  document.getElementById("activeMonth").value = month;
  renderAllUserViews();
}

export {
  openSalaryModal,
  saveSalaryForm,
  deleteSalary,
  openAllocModal,
  saveAllocForm,
  deleteAlloc,
  renderSalaryView,
  renderExpensesView,
  changeActiveMonth,
  openAllocationPayment,
  saveAllocationPayment,
  syncSalaryStart,
  syncAllocationStart
};
