import { getIncomeProjection, normalizeFrequency } from "../core/cashflow.js";
import { getMonthlyBudget } from "../core/monthly-budget.js";
import { esc, fmt, todayStr, uid } from "../core/utils.js";
import { persistAndRender, renderAllUserViews } from "../main.js";
import { currentYM, state } from "../state.js";
import { closeModal, openModal } from "../ui/modal.js";
import { confirmForecastOverride, showFormError } from "../ui/form-feedback.js";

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
    const item = id ? state.db.salaries.find(s => s.ID === id) : null;
    const defaultDate = localDateTimeInput();
    const itemDate = item?.Date
      ? item.Date.length === 10 ? `${item.Date}T09:00` : item.Date.slice(0, 16)
      : defaultDate;
    openModal(item ? "Edit Income Entry" : "Add Salary / Income", `
      <div class="form-grid">
        <div class="field">
          <label>Date Received / Starts</label>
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
              `<option value="${value}" ${normalizeFrequency(item?.Frequency || "once") === value ? "selected" : ""}>${label}</option>`
            ).join("")}
          </select>
        </div>
      </div>
      <p class="item-meta">Recurring income is projected from the start date through the selected month.</p>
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

    const record = {
      ID: id || uid("SAL"),
      Month: startDate.slice(0, 7),
      Source_Name: source,
      Amount: amt,
      Date: startDate,
      Frequency: normalizeFrequency(document.getElementById("fSalFrequency").value),
      Notes: document.getElementById("fSalNotes").value.trim()
    };

    const salaries = id ? state.db.salaries.map(income => income.ID === id ? record : income) : [...state.db.salaries, record];
    if (id && !state.db.salaries.some(income => income.ID === id)) return showFormError("This income entry no longer exists. Reopen the form.");
    const selectedMonth = document.getElementById("activeMonth").value || currentYM;
    if (!confirmForecastOverride(state.db, { ...state.db, salaries }, [selectedMonth],
      `saveSalaryForm('${id || ""}', true)`, confirmed)) return;
    state.db.salaries = salaries;
    closeModal();
    persistAndRender(`${id ? "Update" : "Add"} income: ${source}`, "salary");
  }

function deleteSalary(id) {
    if (!confirm("Delete this income entry?")) return;
    state.db.salaries = state.db.salaries.filter(s => s.ID !== id);
    persistAndRender(`Delete income ${id}`, "salary");
  }

function openAllocModal(id = null) {
    const item = id ? state.db.allocations.find(a => a.ID === id) : null;
    const ym = document.getElementById("activeMonth").value || currentYM;
    openModal(item ? "Edit Allocation" : "Add Salary Contribution", `
      <div class="form-grid">
        <div class="field">
          <label>Period (Month)</label>
          <input type="month" id="fAlcMonth" value="${esc(item ? item.Month : ym)}" />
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
          <label>Due Date &amp; Time (optional)</label>
          <input type="datetime-local" id="fAlcDue" value="${esc(item?.Due_Date || "")}" />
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
          <label>Actual Contributed / Paid</label>
          <input type="number" id="fAlcUsed" value="${item ? item.Actual_Used : 0}" placeholder="0.00" />
        </div>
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
    if (!name || !Number.isFinite(alloc) || alloc <= 0 || !Number.isFinite(used) || used < 0 || !month) {
      return showFormError("Enter a valid allocation name, target amount, contributed amount, and period.");
    }

    const type = document.getElementById("fAlcType").value.trim();
    const due = document.getElementById("fAlcDue").value;
    if (!type || (due && Number.isNaN(new Date(due).getTime()))) return showFormError("Enter an expense type and a valid optional due date.");
    const status = used >= alloc ? "Achieved" : used > 0 ? "In Progress" : "Pending";

    const record = {
      ID: id || uid("ALC"),
      Month: month,
      Category_Name: name,
      Bucket_Type: type,
      Sub_Type: document.getElementById("fAlcSubType").value.trim(),
      Due_Date: due,
      Allocated_Amount: alloc,
      Actual_Used: used,
      Status: status,
      Notes: document.getElementById("fAlcNotes").value.trim()
    };

    if (id && !state.db.allocations.some(allocation => allocation.ID === id)) return showFormError("This allocation no longer exists. Reopen the form.");
    const allocations = id ? state.db.allocations.map(allocation => allocation.ID === id ? record : allocation) : [...state.db.allocations, record];
    if (!confirmForecastOverride(state.db, { ...state.db, allocations }, [month],
      `saveAllocForm('${id || ""}', true)`, confirmed)) return;
    state.db.allocations = allocations;
    changeActiveMonth(month);
    closeModal();
    persistAndRender(`${id ? "Update" : "Add"} allocation: ${name}`, "salary");
  }

function deleteAlloc(id) {
    if (!confirm("Delete this allocation?")) return;
    state.db.allocations = state.db.allocations.filter(a => a.ID !== id);
    persistAndRender(`Delete allocation ${id}`, "salary");
  }

function openAllocationPayment(id) {
  const allocation = state.db.allocations.find(item => item.ID === id);
  if (!allocation) return;
  const remaining = Math.max(0, Number(allocation.Allocated_Amount) - Number(allocation.Actual_Used || 0));
  openModal(`Record payment - ${allocation.Category_Name}`, `
    <p>Remaining: <strong>${fmt(remaining)}</strong>. Enter the full amount or a partial payment.</p>
    <div class="field"><label>Payment amount</label><input id="fAllocationPayment" type="number" min="0.01" step="0.01" value="${remaining}" /></div>
    <button class="btn btn-success" onclick="saveAllocationPayment('${id}')">Record Payment</button>
  `);
}

function saveAllocationPayment(id) {
  const allocation = state.db.allocations.find(item => item.ID === id);
  const amount = Number(document.getElementById("fAllocationPayment").value);
  if (!allocation || !Number.isFinite(amount) || amount <= 0 ||
      amount > Number(allocation.Allocated_Amount) - Number(allocation.Actual_Used || 0)) {
    return showFormError("Enter a payment amount no greater than the remaining allocation.");
  }
  allocation.Actual_Used = Math.round((Number(allocation.Actual_Used || 0) + amount) * 100) / 100;
  allocation.Status = allocation.Actual_Used >= Number(allocation.Allocated_Amount) ? "Achieved" : "In Progress";
  closeModal();
  persistAndRender(`Pay allocation ${id}`, "salary");
}

function renderSalaryView() {
    const ym = document.getElementById("activeMonth").value || currentYM;
    const expenseMonth = document.getElementById("expenseMonth");
    if (expenseMonth && expenseMonth.value !== ym) expenseMonth.value = ym;
    const monthlyBudget = getMonthlyBudget(state.db, ym);
    const incomeProjection = getIncomeProjection(state.db.salaries, ym);
    const mSals = state.db.salaries.map(income => incomeProjection.sources.find(source => source.income === income) ||
      { income, occurrences: 0, projected: 0, accrued: 0 });
    const mAllocs = state.db.allocations.filter(a => a.Month === ym);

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

    document.getElementById("salariesTable").innerHTML = mSals.length ? `
      <table>
        <thead><tr><th>Source</th><th>Starts</th><th>Per Receipt</th><th>Renewal</th><th>Receipts</th><th>Accrued This Month</th><th>Monthly Projection</th><th>Actions</th></tr></thead>
        <tbody>
          ${mSals.map(({ income, occurrences, projected, accrued }) => `
            <tr>
              <td><strong>${esc(income.Source_Name)}</strong><br><small style="color:var(--slate-500)">${esc(income.Notes)}</small></td>
              <td>${esc(String(income.Date || ""))}</td>
              <td><strong>${fmt(income.Amount)}</strong></td>
              <td><span class="badge b-teal">${esc(incomeFrequencyLabel(income.Frequency || "once"))}</span></td>
              <td>${occurrences}</td>
              <td>${fmt(accrued)}</td>
              <td><strong>${fmt(projected)}</strong></td>
              <td class="actions-cell">
                <button class="btn btn-xs btn-outline" onclick="openSalaryModal('${income.ID}')">Edit</button>
                <button class="btn btn-xs btn-danger" onclick="deleteSalary('${income.ID}')">Delete</button>
              </td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    ` : `<div class="empty-state">No income recorded for ${ym}.</div>`;

  }

function renderExpensesView() {
    const ym = document.getElementById("activeMonth").value || currentYM;
    const monthInput = document.getElementById("expenseMonth");
    if (monthInput && monthInput.value !== ym) monthInput.value = ym;
    const monthlyBudget = getMonthlyBudget(state.db, ym);
    const allocations = state.db.allocations.filter(allocation => allocation.Month === ym);
    const allocated = monthlyBudget.allocated;
    const contributed = allocations.reduce((sum, allocation) => sum + Number(allocation.Actual_Used || 0), 0);
    const available = monthlyBudget.available;

    document.getElementById("expenseKpis").innerHTML = `
      <div class="kpi"><div class="lbl">Monthly Income Forecast</div><div class="val">${fmt(monthlyBudget.projectedIncome)}</div></div>
      <div class="kpi"><div class="lbl">Planned Allocations</div><div class="val">${fmt(allocated)}</div><div class="sub">${allocations.length} item(s)</div></div>
      <div class="kpi"><div class="lbl">Loan & Occasion Commitments</div><div class="val">${fmt(monthlyBudget.loanCommitments + monthlyBudget.occasionCommitments)}</div></div>
      <div class="kpi ${available < 0 ? "danger" : ""}"><div class="lbl">Available to Allocate</div><div class="val">${fmt(available)}</div></div>
    `;

    document.getElementById("allocTable").innerHTML = allocations.length ? `
      <table>
        <thead><tr><th>Allocation</th><th>Type</th><th>Target</th><th>Actual</th><th>Status</th><th>Actions</th></tr></thead>
        <tbody>
          ${allocations.map(allocation => {
            const badgeClass = allocation.Status === "Achieved" ? "b-green" : allocation.Status === "In Progress" ? "b-yellow" : "b-teal";
            return `
              <tr>
                <td><strong>${esc(allocation.Category_Name)}</strong><br><small style="color:var(--slate-500)">${esc(allocation.Notes)}</small></td>
                <td><span class="badge b-teal">${esc(allocation.Bucket_Type)}</span>${allocation.Sub_Type ? `<br>${esc(allocation.Sub_Type)}` : ""}${allocation.Due_Date ? `<br><small>Due ${esc(allocation.Due_Date.replace("T", " "))}</small>` : ""}</td>
                <td>${fmt(allocation.Allocated_Amount)}</td>
                <td><strong>${fmt(allocation.Actual_Used)}</strong></td>
                <td><span class="badge ${badgeClass}">${esc(allocation.Status)}</span></td>
                <td class="actions-cell">
                  ${Number(allocation.Actual_Used || 0) < Number(allocation.Allocated_Amount) ? `<button class="btn btn-xs btn-success" onclick="openAllocationPayment('${allocation.ID}')">Pay / Partial</button>` : ""}
                  <button class="btn btn-xs btn-outline" onclick="openAllocModal('${allocation.ID}')">Edit</button>
                  <button class="btn btn-xs btn-danger" onclick="deleteAlloc('${allocation.ID}')">Delete</button>
                </td>
              </tr>
            `;
          }).join("")}
        </tbody>
      </table>
    ` : `<div class="empty-state">No allocations configured for ${ym}.</div>`;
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
  saveAllocationPayment
};
