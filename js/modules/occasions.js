import { esc, fmt, todayStr, uid } from "../core/utils.js";
import { toLocalDateTimeValue } from "../core/payment-schedule.js";
import { persistAndRender } from "../main.js";
import { state } from "../state.js";
import { closeModal, openModal } from "../ui/modal.js";

function recordOccasionPayment(expense, amount, paymentDate, notes = "") {
    if (amount > 0) {
      if (!paymentDate || Number.isNaN(new Date(paymentDate).getTime())) {
        throw new Error("A valid payment date is required to record an expense payment.");
      }
      state.db.occasionPayments.push({
        Payment_ID: uid("OCP"),
        Expense_ID: expense.Expense_ID,
        Occasion_ID: expense.Occasion_ID,
        Month: paymentDate.slice(0, 7),
        Amount_Paid: amount,
        Payment_Date: paymentDate,
        Notes: notes
      });
      return;
    }

    let reduction = Math.abs(amount);
    const payments = state.db.occasionPayments
      .filter(payment => payment.Expense_ID === expense.Expense_ID)
      .sort((a, b) => String(b.Payment_Date).localeCompare(String(a.Payment_Date)));
    for (const payment of payments) {
      if (!reduction) break;
      const current = Number(payment.Amount_Paid || 0);
      const adjusted = Math.min(current, reduction);
      payment.Amount_Paid = current - adjusted;
      reduction -= adjusted;
    }
    state.db.occasionPayments = state.db.occasionPayments.filter(payment => Number(payment.Amount_Paid || 0) > 0);
  }

function openOccasionModal(occId = null) {
    const occ = occId ? state.db.occasions.find(o => o.Occasion_ID === occId) : null;
    openModal(occ ? "Edit Occasion" : "Setup Occasion Budget", `
      <div class="form-grid">
        <div class="field">
          <label>Occasion / Trip Name</label>
          <input type="text" id="fOccName" value="${esc(occ ? occ.Occasion_Name : "")}" placeholder="Kandy Trip, Home Upgrade" />
        </div>
        <div class="field">
          <label>Target Date</label>
          <input type="date" id="fOccDate" value="${esc(occ ? occ.Event_Date : todayStr())}" />
        </div>
        <div class="field">
          <label>Total Budget</label>
          <input type="number" id="fOccBudget" value="${occ ? occ.Total_Budget : ""}" placeholder="0.00" />
        </div>
        <div class="field">
          <label>Status</label>
          <select id="fOccStatus">
            ${["Active", "Completed", "On Hold"].map(s =>
              `<option value="${s}" ${occ && occ.Status === s ? "selected" : ""}>${s}</option>`
            ).join("")}
          </select>
        </div>
      </div>
      <div class="field" style="margin-top:0.7rem;">
        <label>Notes</label>
        <input type="text" id="fOccNotes" value="${esc(occ ? occ.Notes : "")}" placeholder="Scope or itinerary notes" />
      </div>
      <button class="btn" style="width:100%; margin-top:0.85rem;" onclick="saveOccasionForm('${occId || ""}')">
        ${occ ? "Update Occasion" : "Create Occasion"}
      </button>
    `);
  }

function saveOccasionForm(occId) {
    const name = document.getElementById("fOccName").value.trim();
    const budget = Number(document.getElementById("fOccBudget").value);
    if (!name || budget <= 0) return alert("Occasion name and total budget are required.");

    const rec = {
      Occasion_ID: occId || uid("OCC"),
      Occasion_Name: name,
      Event_Date: document.getElementById("fOccDate").value || todayStr(),
      Total_Budget: budget,
      Status: document.getElementById("fOccStatus").value,
      Notes: document.getElementById("fOccNotes").value.trim()
    };

    if (occId) {
      const idx = state.db.occasions.findIndex(o => o.Occasion_ID === occId);
      if (idx > -1) state.db.occasions[idx] = rec;
    } else {
      state.db.occasions.push(rec);
    }
    closeModal();
    persistAndRender(`${occId ? "Update" : "Create"} occasion: ${name}`, "occasions");
  }

function deleteOccasion(occId) {
    if (!confirm("Delete this occasion and its expense items?")) return;
    const expenseIds = new Set(state.db.occasionExpenses
      .filter(expense => expense.Occasion_ID === occId)
      .map(expense => expense.Expense_ID));
    state.db.occasions = state.db.occasions.filter(o => o.Occasion_ID !== occId);
    state.db.occasionExpenses = state.db.occasionExpenses.filter(e => e.Occasion_ID !== occId);
    state.db.occasionPayments = state.db.occasionPayments.filter(payment => !expenseIds.has(payment.Expense_ID));
    persistAndRender(`Delete occasion ${occId}`, "occasions");
  }

function openOccExpenseModal(occId, expId = null) {
    const exp = expId ? state.db.occasionExpenses.find(e => e.Expense_ID === expId) : null;
    const occasion = state.db.occasions.find(item => item.Occasion_ID === occId);
    const paymentDate = toLocalDateTimeValue(new Date());
    openModal(exp ? "Edit Expense Item" : "Add Planned Expense", `
      <div class="form-grid">
        <div class="field">
          <label>Expense Item</label>
          <input type="text" id="fExpName" value="${esc(exp ? exp.Item_Name : "")}" placeholder="Accommodation, Transport" />
        </div>
        <div class="field">
          <label>Planned Amount</label>
          <input type="number" id="fExpPlan" value="${exp ? exp.Planned_Amount : ""}" placeholder="0.00" />
        </div>
        <div class="field">
          <label>Due Date</label>
          <input type="date" id="fExpDue" value="${esc(exp?.Due_Date || occasion?.Event_Date || todayStr())}" />
        </div>
        <div class="field">
          <label>Paid Amount</label>
          <input type="number" id="fExpPaid" value="${exp ? exp.Paid_Amount : 0}" placeholder="0.00" />
        </div>
        <div class="field">
          <label>Payment Date & Time (if amount changes)</label>
          <input type="datetime-local" id="fExpPaymentDate" value="${paymentDate}" />
        </div>
        <div class="field">
          <label>Notes</label>
          <input type="text" id="fExpNotes" value="${esc(exp ? exp.Notes : "")}" placeholder="Vendor or remark" />
        </div>
      </div>
      <button class="btn btn-accent" style="width:100%; margin-top:0.85rem;" onclick="saveOccExpenseForm('${occId}', '${expId || ""}')">
        ${exp ? "Update Expense" : "Save Expense"}
      </button>
    `);
  }

function saveOccExpenseForm(occId, expId) {
    const name = document.getElementById("fExpName").value.trim();
    const plan = Number(document.getElementById("fExpPlan").value);
    const paid = Number(document.getElementById("fExpPaid").value || 0);
    const paymentDate = document.getElementById("fExpPaymentDate").value;
    const previousPaid = Number(expId
      ? state.db.occasionExpenses.find(expense => expense.Expense_ID === expId)?.Paid_Amount || 0
      : 0);
    if (!name || !Number.isFinite(plan) || plan <= 0 || !Number.isFinite(paid) || paid < 0 ||
        (paid > previousPaid && (!paymentDate || Number.isNaN(new Date(paymentDate).getTime())))) {
      return alert("Enter a valid item name, planned amount, paid amount, and payment date.");
    }

    const status = paid >= plan ? "Completed" : (paid > 0 ? "Partial" : "Planned");
    const rec = {
      Expense_ID: expId || uid("EXP"),
      Occasion_ID: occId,
      Item_Name: name,
      Planned_Amount: plan,
      Paid_Amount: paid,
      Due_Date: document.getElementById("fExpDue").value,
      Status: status,
      Notes: document.getElementById("fExpNotes").value.trim()
    };

    if (expId) {
      const idx = state.db.occasionExpenses.findIndex(e => e.Expense_ID === expId);
      if (idx > -1) {
        recordOccasionPayment(rec, paid - Number(state.db.occasionExpenses[idx].Paid_Amount || 0), paymentDate);
        state.db.occasionExpenses[idx] = rec;
      }
    } else {
      state.db.occasionExpenses.push(rec);
      recordOccasionPayment(rec, paid, paymentDate);
    }
    closeModal();
    persistAndRender(`${expId ? "Update" : "Add"} expense: ${name}`, "occasions");
  }

function openExecuteExpenseModal(expId, mode) {
    const exp = state.db.occasionExpenses.find(e => e.Expense_ID === expId);
    if (!exp) return;
    const rem = Math.max(0, Number(exp.Planned_Amount) - Number(exp.Paid_Amount));

    if (mode === "full") {
      const additionalPayment = Math.max(0, Number(exp.Planned_Amount) - Number(exp.Paid_Amount));
      exp.Paid_Amount = Math.max(Number(exp.Planned_Amount), Number(exp.Paid_Amount));
      exp.Status = "Completed";
      recordOccasionPayment(exp, additionalPayment, toLocalDateTimeValue(new Date()));
      persistAndRender(`Complete expense: ${exp.Item_Name}`, "occasions");
      return;
    }

    openModal(`Partial Payment — ${exp.Item_Name}`, `
      <p style="font-size:0.8rem; color:var(--slate-500); margin-top:0;">
        Planned: <strong>${fmt(exp.Planned_Amount)}</strong> | Paid: <strong>${fmt(exp.Paid_Amount)}</strong> | Remaining: <strong>${fmt(rem)}</strong>
      </p>
      <div class="field">
        <label>Payment Amount</label>
        <input type="number" id="fPartAmt" min="0.01" max="${rem}" step="0.01" value="${rem}" />
      </div>
      <div class="field">
        <label>Payment Date & Time</label>
        <input type="datetime-local" id="fPartDate" value="${toLocalDateTimeValue(new Date())}" />
      </div>
      <div class="field">
        <label>Notes</label>
        <input type="text" id="fPartNote" value="${esc(exp.Notes || "")}" />
      </div>
      <button class="btn btn-accent" style="width:100%; margin-top:0.5rem;" onclick="applyPartialExpense('${expId}')">Record Payment</button>
    `);
  }

function applyPartialExpense(expId) {
    const exp = state.db.occasionExpenses.find(e => e.Expense_ID === expId);
    const addAmt = Number(document.getElementById("fPartAmt").value);
    const paymentDate = document.getElementById("fPartDate").value;
    if (!exp || !Number.isFinite(addAmt) || addAmt <= 0 ||
        addAmt > Math.max(0, Number(exp.Planned_Amount) - Number(exp.Paid_Amount)) ||
        !paymentDate || Number.isNaN(new Date(paymentDate).getTime())) {
      return alert("Enter a valid payment amount, no greater than the remaining planned amount, and a valid payment date.");
    }

    exp.Paid_Amount = Number(exp.Paid_Amount) + addAmt;
    exp.Status = exp.Paid_Amount >= Number(exp.Planned_Amount) ? "Completed" : "Partial";
    exp.Notes = document.getElementById("fPartNote").value.trim();
    recordOccasionPayment(exp, addAmt, paymentDate, exp.Notes);
    closeModal();
    persistAndRender(`Partial payment on ${exp.Item_Name}`, "occasions");
  }

function deleteOccExpense(expId) {
    if (!confirm("Delete this expense item?")) return;
    state.db.occasionExpenses = state.db.occasionExpenses.filter(e => e.Expense_ID !== expId);
    state.db.occasionPayments = state.db.occasionPayments.filter(payment => payment.Expense_ID !== expId);
    persistAndRender(`Delete expense ${expId}`, "occasions");
  }

function renderOccasionsView() {
    const totOccBudget = state.db.occasions.reduce((s, o) => s + Number(o.Total_Budget || 0), 0);
    const totOccPaid = state.db.occasionExpenses.reduce((s, e) => s + Number(e.Paid_Amount || 0), 0);
    const totOccRem = totOccBudget - totOccPaid;

    document.getElementById("occKpis").innerHTML = `
      <div class="kpi"><div class="lbl">Occasions</div><div class="val">${state.db.occasions.length}</div></div>
      <div class="kpi"><div class="lbl">Total Budget</div><div class="val">${fmt(totOccBudget)}</div></div>
      <div class="kpi"><div class="lbl">Executed</div><div class="val">${fmt(totOccPaid)}</div></div>
      <div class="kpi ${totOccRem < 0 ? "danger" : ""}"><div class="lbl">Remaining</div><div class="val">${fmt(totOccRem)}</div></div>
    `;

    const container = document.getElementById("occasionsContainer");
    if (!state.db.occasions.length) {
      container.innerHTML = `<div class="empty-state">No occasions planned. Select <strong>New Occasion</strong> to begin.</div>`;
      return;
    }

    container.innerHTML = state.db.occasions.map(occ => {
      const items = state.db.occasionExpenses.filter(e => e.Occasion_ID === occ.Occasion_ID);
      const plannedSum = items.reduce((s, e) => s + Number(e.Planned_Amount || 0), 0);
      const paidSum = items.reduce((s, e) => s + Number(e.Paid_Amount || 0), 0);
      const pct = Number(occ.Total_Budget) > 0 ? Math.min(100, Math.round((paidSum / Number(occ.Total_Budget)) * 100)) : 0;

      return `
        <div class="item-box">
          <div class="item-box-top">
            <div>
              <div class="item-title">${esc(occ.Occasion_Name)} <span class="badge b-teal">${esc(occ.Status)}</span></div>
              <div class="item-meta">Date: ${esc(occ.Event_Date)} | Budget: <strong>${fmt(occ.Total_Budget)}</strong> | Planned: ${fmt(plannedSum)} | Paid: <strong>${fmt(paidSum)}</strong> (${pct}%)</div>
              ${occ.Notes ? `<div class="item-meta">${esc(occ.Notes)}</div>` : ""}
            </div>
            <div class="actions-cell">
              <button class="btn btn-xs btn-accent" onclick="openOccExpenseModal('${occ.Occasion_ID}')">Add Expense</button>
              <button class="btn btn-xs btn-outline" onclick="openOccasionModal('${occ.Occasion_ID}')">Edit</button>
              <button class="btn btn-xs btn-danger" onclick="deleteOccasion('${occ.Occasion_ID}')">Delete</button>
            </div>
          </div>
          <div class="pbar"><div class="pfill ${paidSum > Number(occ.Total_Budget) ? "over" : pct >= 100 ? "done" : ""}" style="width:${pct}%"></div></div>

          ${items.length ? `
            <div class="table-wrap" style="margin-top:0.75rem;">
              <table>
                <thead><tr><th>Item</th><th>Planned</th><th>Paid</th><th>Status</th><th>Actions</th></tr></thead>
                <tbody>
                  ${items.map(e => {
                    const bCls = e.Status === "Completed" ? "b-green" : e.Status === "Partial" ? "b-yellow" : "b-teal";
                    return `
                      <tr>
                        <td><strong>${esc(e.Item_Name)}</strong><br><small style="color:var(--slate-500)">Due ${esc(e.Due_Date || occ.Event_Date)} - ${esc(e.Notes)}</small></td>
                        <td>${fmt(e.Planned_Amount)}</td>
                        <td><strong>${fmt(e.Paid_Amount)}</strong></td>
                        <td><span class="badge ${bCls}">${esc(e.Status)}</span></td>
                        <td class="actions-cell">
                          ${e.Status !== "Completed" ? `
                            <button class="btn btn-xs btn-warn" onclick="openExecuteExpenseModal('${e.Expense_ID}', 'partial')">Partial</button>
                            <button class="btn btn-xs btn-success" onclick="openExecuteExpenseModal('${e.Expense_ID}', 'full')">Full</button>
                          ` : ""}
                          <button class="btn btn-xs btn-outline" onclick="openOccExpenseModal('${occ.Occasion_ID}', '${e.Expense_ID}')">Edit</button>
                          <button class="btn btn-xs btn-danger" onclick="deleteOccExpense('${e.Expense_ID}')">Delete</button>
                        </td>
                      </tr>
                    `;
                  }).join("")}
                </tbody>
              </table>
            </div>
          ` : `<div style="font-size:0.77rem; color:var(--slate-500); margin-top:0.6rem;">No expense items added yet.</div>`}
        </div>
      `;
    }).join("");
  }

export { openOccasionModal, saveOccasionForm, deleteOccasion, openOccExpenseModal, saveOccExpenseForm, openExecuteExpenseModal, applyPartialExpense, deleteOccExpense, renderOccasionsView };
