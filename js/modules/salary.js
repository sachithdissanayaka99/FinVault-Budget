import { getIncomeProjection } from "../core/cashflow.js";
import { getMonthlyBudget } from "../core/monthly-budget.js";
import { esc, fmt, todayStr, uid } from "../core/utils.js";
import { persistAndRender } from "../main.js";
import { currentYM, state } from "../state.js";
import { closeModal, openModal } from "../ui/modal.js";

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
  return INCOME_FREQUENCIES.find(([value]) => value === frequency)?.[1] || "One-time";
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
              `<option value="${value}" ${(item?.Frequency || "once") === value ? "selected" : ""}>${label}</option>`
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

function saveSalaryForm(id) {
    const source = document.getElementById("fSalSource").value.trim();
    const amt = Number(document.getElementById("fSalAmt").value);
    const startDate = document.getElementById("fSalDate").value;
    if (!source || !Number.isFinite(amt) || amt <= 0 || !startDate) return alert("Enter a valid income source, amount, and start date.");

    const record = {
      ID: id || uid("SAL"),
      Month: startDate.slice(0, 7),
      Source_Name: source,
      Amount: amt,
      Date: startDate,
      Frequency: document.getElementById("fSalFrequency").value,
      Notes: document.getElementById("fSalNotes").value.trim()
    };

    if (id) {
      const idx = state.db.salaries.findIndex(s => s.ID === id);
      if (idx > -1) state.db.salaries[idx] = record;
    } else {
      state.db.salaries.push(record);
    }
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
          <select id="fAlcType">
            ${["Savings", "Bills", "Living", "Investment", "Debt", "Other"].map(t =>
              `<option value="${t}" ${item && item.Bucket_Type === t ? "selected" : ""}>${t}</option>`
            ).join("")}
          </select>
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
          <label>Status</label>
          <select id="fAlcStatus">
            ${["Pending", "In Progress", "Achieved"].map(s =>
              `<option value="${s}" ${item && item.Status === s ? "selected" : ""}>${s}</option>`
            ).join("")}
          </select>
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

function saveAllocForm(id) {
    const name = document.getElementById("fAlcName").value.trim();
    const alloc = Number(document.getElementById("fAlcAlloc").value);
    const used = Number(document.getElementById("fAlcUsed").value || 0);
    const month = document.getElementById("fAlcMonth").value;
    if (!name || !Number.isFinite(alloc) || alloc <= 0 || !Number.isFinite(used) || used < 0 || !month) {
      return alert("Enter a valid allocation name, target amount, contributed amount, and period.");
    }

    const available = getMonthlyBudget(state.db, month, id).available;
    if (Math.max(alloc, used) > available) {
      return alert(`This allocation exceeds the projected amount available for ${month} (${fmt(Math.max(0, available))}).`);
    }

    let status = document.getElementById("fAlcStatus").value;
    if (used >= alloc) status = "Achieved";

    const record = {
      ID: id || uid("ALC"),
      Month: month,
      Category_Name: name,
      Bucket_Type: document.getElementById("fAlcType").value,
      Allocated_Amount: alloc,
      Actual_Used: used,
      Status: status,
      Notes: document.getElementById("fAlcNotes").value.trim()
    };

    if (id) {
      const idx = state.db.allocations.findIndex(a => a.ID === id);
      if (idx > -1) state.db.allocations[idx] = record;
    } else {
      state.db.allocations.push(record);
    }
    closeModal();
    persistAndRender(`${id ? "Update" : "Add"} allocation: ${name}`, "salary");
  }

function deleteAlloc(id) {
    if (!confirm("Delete this allocation?")) return;
    state.db.allocations = state.db.allocations.filter(a => a.ID !== id);
    persistAndRender(`Delete allocation ${id}`, "salary");
  }

function openCloseMonthModal(editId = null) {
    const ym = document.getElementById("activeMonth").value || currentYM;
    const existing = editId ? state.db.monthlyHistory.find(h => h.ID === editId) : null;

    const monthlyBudget = getMonthlyBudget(state.db, ym);
    const mAllocs = state.db.allocations.filter(a => a.Month === ym);
    const totSal = monthlyBudget.projectedIncome;
    const totAlloc = mAllocs.reduce((s, r) => s + Number(r.Allocated_Amount || 0), 0);
    const savAchieved = mAllocs.filter(a => a.Bucket_Type === "Savings").reduce((s, r) => s + Number(r.Actual_Used || 0), 0);
    const nonSavExp = mAllocs.filter(a => a.Bucket_Type !== "Savings").reduce((s, r) => s + Number(r.Actual_Used || 0), 0);

    openModal(existing ? "Edit Monthly Record" : `Archive Period (${ym})`, `
      <div class="form-grid">
        <div class="field">
          <label>Period</label>
          <input type="month" id="fHisMonth" value="${esc(existing ? existing.Month : ym)}" />
        </div>
        <div class="field">
          <label>Goal Status</label>
          <select id="fHisStatus">
            ${["Achieved", "Partially Achieved", "Missed"].map(st =>
              `<option value="${st}" ${existing && existing.Goal_Status === st ? "selected" : ""}>${st}</option>`
            ).join("")}
          </select>
        </div>
        <div class="field">
          <label>Total Income</label>
          <input type="number" id="fHisSal" value="${existing ? existing.Total_Salary : totSal}" />
        </div>
        <div class="field">
          <label>Total Expenses</label>
          <input type="number" id="fHisExp" value="${existing ? existing.Total_Expenses : nonSavExp}" />
        </div>
        <div class="field">
          <label>Savings Achieved</label>
          <input type="number" id="fHisSav" value="${existing ? existing.Savings_Achieved : savAchieved}" />
        </div>
        <div class="field">
          <label>Total Allocated</label>
          <input type="number" id="fHisAlloc" value="${existing ? existing.Total_Allocated : totAlloc}" />
        </div>
      </div>
      <div class="field" style="margin-top:0.7rem;">
        <label>Summary Notes</label>
        <input type="text" id="fHisNotes" value="${esc(existing ? existing.Notes : "")}" placeholder="Monthly review remarks" />
      </div>
      <button class="btn btn-success" style="width:100%; margin-top:0.85rem;" onclick="saveMonthHistory('${editId || ""}')">
        ${existing ? "Update Record" : "Save to History"}
      </button>
    `);
  }

function saveMonthHistory(editId) {
    const m = document.getElementById("fHisMonth").value;
    if (!m) return alert("Period is required.");

    const rec = {
      ID: editId || uid("HIS"),
      Month: m,
      Total_Salary: Number(document.getElementById("fHisSal").value || 0),
      Total_Allocated: Number(document.getElementById("fHisAlloc").value || 0),
      Total_Expenses: Number(document.getElementById("fHisExp").value || 0),
      Savings_Achieved: Number(document.getElementById("fHisSav").value || 0),
      Goal_Status: document.getElementById("fHisStatus").value,
      Saved_On: todayStr(),
      Notes: document.getElementById("fHisNotes").value.trim()
    };

    if (editId) {
      const idx = state.db.monthlyHistory.findIndex(h => h.ID === editId);
      if (idx > -1) state.db.monthlyHistory[idx] = rec;
    } else {
      const sameIdx = state.db.monthlyHistory.findIndex(h => h.Month === m);
      if (sameIdx > -1) state.db.monthlyHistory[sameIdx] = rec;
      else state.db.monthlyHistory.push(rec);
    }
    closeModal();
    persistAndRender(`Archive monthly record: ${m}`, "salary");
  }

function deleteHistory(id) {
    if (!confirm("Delete this historical record?")) return;
    state.db.monthlyHistory = state.db.monthlyHistory.filter(h => h.ID !== id);
    persistAndRender(`Delete history ${id}`, "salary");
  }

function renderSalaryView() {
    const ym = document.getElementById("activeMonth").value || currentYM;
    const expenseMonth = document.getElementById("expenseMonth");
    if (expenseMonth && expenseMonth.value !== ym) expenseMonth.value = ym;
    const monthlyBudget = getMonthlyBudget(state.db, ym);
    const incomeProjection = getIncomeProjection(state.db.salaries, ym);
    const mSals = incomeProjection.sources;
    const mAllocs = state.db.allocations.filter(a => a.Month === ym);

    const totSalary = monthlyBudget.projectedIncome;
    const accruedIncome = incomeProjection.accrued;
    const totAlloc = monthlyBudget.allocated;
    const unallocated = monthlyBudget.available;
    document.getElementById("salKpis").innerHTML = `
      <div class="kpi"><div class="lbl">Projected Income</div><div class="val">${fmt(totSalary)}</div><div class="sub">${mSals.length} active source(s) in ${ym}</div></div>
      <div class="kpi"><div class="lbl">Allocated</div><div class="val">${fmt(totAlloc)}</div><div class="sub">${mAllocs.length} item(s)</div></div>
      <div class="kpi ${unallocated < 0 ? "danger" : ""}"><div class="lbl">Unallocated</div><div class="val">${fmt(unallocated)}</div><div class="sub">${unallocated < 0 ? "Over-allocated" : "Available"}</div></div>
      <div class="kpi"><div class="lbl">Accrued to Date</div><div class="val">${fmt(accruedIncome)}</div><div class="sub">Estimated received so far</div></div>
    `;

    document.getElementById("salariesTable").innerHTML = mSals.length ? `
      <table>
        <thead><tr><th>Source</th><th>Starts</th><th>Per Receipt</th><th>Renewal</th><th>Receipts</th><th>Monthly Projection</th><th>Actions</th></tr></thead>
        <tbody>
          ${mSals.map(({ income, occurrences, projected }) => `
            <tr>
              <td><strong>${esc(income.Source_Name)}</strong><br><small style="color:var(--slate-500)">${esc(income.Notes)}</small></td>
              <td>${esc(String(income.Date || ""))}</td>
              <td><strong>${fmt(income.Amount)}</strong></td>
              <td><span class="badge b-teal">${esc(incomeFrequencyLabel(income.Frequency || "once"))}</span></td>
              <td>${occurrences}</td>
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

    const sortedHist = [...state.db.monthlyHistory].sort((a, b) => String(b.Month).localeCompare(String(a.Month)));
    document.getElementById("historyTable").innerHTML = sortedHist.length ? `
      <table>
        <thead><tr><th>Period</th><th>Income</th><th>Expenses</th><th>Savings</th><th>Status</th><th>Notes</th><th>Actions</th></tr></thead>
        <tbody>
          ${sortedHist.map(h => `
            <tr>
              <td><strong>${esc(h.Month)}</strong></td>
              <td>${fmt(h.Total_Salary)}</td>
              <td>${fmt(h.Total_Expenses)}</td>
              <td><strong>${fmt(h.Savings_Achieved)}</strong></td>
              <td><span class="badge ${h.Goal_Status === "Achieved" ? "b-green" : "b-yellow"}">${esc(h.Goal_Status)}</span></td>
              <td>${esc(h.Notes)}</td>
              <td class="actions-cell">
                <button class="btn btn-xs btn-outline" onclick="openCloseMonthModal('${h.ID}')">Edit</button>
                <button class="btn btn-xs btn-danger" onclick="deleteHistory('${h.ID}')">Delete</button>
              </td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    ` : `<div class="empty-state">No monthly history archived yet.</div>`;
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
                <td><span class="badge b-teal">${esc(allocation.Bucket_Type)}</span></td>
                <td>${fmt(allocation.Allocated_Amount)}</td>
                <td><strong>${fmt(allocation.Actual_Used)}</strong></td>
                <td><span class="badge ${badgeClass}">${esc(allocation.Status)}</span></td>
                <td class="actions-cell">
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
  renderSalaryView();
  renderExpensesView();
}

export {
  openSalaryModal,
  saveSalaryForm,
  deleteSalary,
  openAllocModal,
  saveAllocForm,
  deleteAlloc,
  openCloseMonthModal,
  saveMonthHistory,
  deleteHistory,
  renderSalaryView,
  renderExpensesView,
  changeActiveMonth
};
