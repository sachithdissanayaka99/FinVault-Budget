import { esc, fmt, uid } from "../core/utils.js";
import {
  getLoanDueDate,
  getLoanDueStatus,
  getLoanSchedule,
  getLoanScheduleCount,
  getNextDueAfterPayment,
  toLocalDateTimeValue
} from "../core/payment-schedule.js";
import { persistAndRender } from "../main.js";
import { state } from "../state.js";
import { closeModal, openModal } from "../ui/modal.js";

function openLoanModal(loanId = null) {
    const ln = loanId ? state.db.loans.find(l => l.Loan_ID === loanId) : null;
    const defaultDueDate = toLocalDateTimeValue(new Date());
    const storedDueDate = String(ln?.Next_Due_Date || "");
    const nextDueDate = ln
      ? storedDueDate.length > 10
        ? storedDueDate.slice(0, 16)
        : `${storedDueDate}T${ln.Next_Due_Time || "09:00"}`
      : defaultDueDate;
    openModal(ln ? "Edit Loan Facility" : "Setup New Loan", `
      <div class="form-grid">
        <div class="field">
          <label>Loan / Facility Name</label>
          <input type="text" id="fLnName" value="${esc(ln ? ln.Loan_Name : "")}" placeholder="Vehicle Lease, Personal Loan" />
        </div>
        <div class="field">
          <label>Total Principal Amount</label>
          <input type="number" id="fLnTotal" value="${ln ? ln.Total_Amount : ""}" placeholder="0.00" />
        </div>
        <div class="field">
          <label>Installment Amount</label>
          <input type="number" id="fLnInst" value="${ln ? ln.Installment_Amount : ""}" placeholder="0.00" />
        </div>
        <div class="field">
          <label>Total Installments</label>
          <input type="number" id="fLnCount" value="${ln ? ln.Total_Installments : 12}" />
        </div>
        <div class="field">
          <label>Amount Already Paid</label>
          <input type="number" id="fLnPaid" value="${ln ? ln.Amount_Paid : 0}" />
        </div>
        <div class="field">
          <label>First / Next Due Date & Time</label>
          <input type="datetime-local" id="fLnDue" value="${esc(nextDueDate)}" />
        </div>
        <div class="field">
          <label>Repeat every</label>
          <input type="number" id="fLnInterval" min="1" step="1" value="${ln ? Number(ln.Payment_Interval || 1) : 1}" />
        </div>
        <div class="field">
          <label>Interval</label>
          <select id="fLnFrequency">
            ${[
              ["minute", "Minute(s)"],
              ["hourly", "Hour(s)"],
              ["daily", "Day(s)"],
              ["monthly", "Month(s)"]
            ].map(([value, label]) =>
              `<option value="${value}" ${(ln?.Payment_Frequency || "monthly") === value ? "selected" : ""}>${label}</option>`
            ).join("")}
          </select>
        </div>
      </div>
      <div class="field" style="margin-top:0.7rem;">
        <label>Notes</label>
        <input type="text" id="fLnNotes" value="${esc(ln ? ln.Notes : "")}" placeholder="Account reference" />
      </div>
      <button class="btn" style="width:100%; margin-top:0.85rem;" onclick="saveLoanForm('${loanId || ""}')">
        ${ln ? "Update Loan" : "Save Loan"}
      </button>
    `);
  }

function saveLoanForm(loanId) {
    const name = document.getElementById("fLnName").value.trim();
    const total = Number(document.getElementById("fLnTotal").value);
    const inst = Number(document.getElementById("fLnInst").value);
    const count = Number(document.getElementById("fLnCount").value || 1);
    const paid = Number(document.getElementById("fLnPaid").value || 0);
    const nextDueInput = document.getElementById("fLnDue").value;
    const interval = Number(document.getElementById("fLnInterval").value);
    if (!name || total <= 0 || inst <= 0 || !Number.isSafeInteger(interval) || interval < 1 || !nextDueInput) {
      return alert("Enter a loan name, valid principal and installment amounts, due date, and positive whole-number interval.");
    }

    const nextDue = new Date(nextDueInput);
    if (Number.isNaN(nextDue.getTime())) return alert("Enter a valid payment due date and time.");
    const existing = loanId ? state.db.loans.find(loan => loan.Loan_ID === loanId) : null;
    const intervalFrequency = document.getElementById("fLnFrequency").value;

    const isSettled = paid >= total;
    const rec = {
      Loan_ID: loanId || uid("LN"),
      Loan_Name: name,
      Total_Amount: total,
      Installment_Amount: inst,
      Total_Installments: count,
      Paid_Installments: inst > 0 ? Math.min(count, Math.round(paid / inst)) : 0,
      Amount_Paid: paid,
      Next_Due_Date: nextDueInput.slice(0, 10),
      Next_Due_Time: nextDueInput.slice(11, 16),
      Payment_Interval: interval,
      Payment_Frequency: intervalFrequency,
      Payment_Anchor_Day: existing?.Payment_Anchor_Day || nextDue.getDate(),
      Status: isSettled ? "Settled" : "Active",
      Notes: document.getElementById("fLnNotes").value.trim()
    };

    if (loanId) {
      const idx = state.db.loans.findIndex(l => l.Loan_ID === loanId);
      if (idx > -1) state.db.loans[idx] = rec;
    } else {
      state.db.loans.push(rec);
    }
    closeModal();
    persistAndRender(`${loanId ? "Update" : "Setup"} loan: ${name}`, "loans");
  }

function deleteLoan(loanId) {
    if (!confirm("Delete this loan and its payment ledger?")) return;
    state.db.loans = state.db.loans.filter(l => l.Loan_ID !== loanId);
    state.db.loanPayments = state.db.loanPayments.filter(p => p.Loan_ID !== loanId);
    persistAndRender(`Delete loan ${loanId}`, "loans");
  }

function openPayInstallmentModal(loanId) {
    const ln = state.db.loans.find(l => l.Loan_ID === loanId);
    if (!ln) return;
    const rem = Math.max(0, Number(ln.Total_Amount) - Number(ln.Amount_Paid));
    const defaultPay = Math.min(rem, Number(ln.Installment_Amount));
    const due = getLoanDueDate(ln);

    openModal(`Mark Installment Done — ${ln.Loan_Name}`, `
      <p style="font-size:0.8rem; color:var(--slate-500); margin-top:0;">
        Remaining Balance: <strong>${fmt(rem)}</strong>
        ${due ? `| Scheduled: <strong>${esc(toLocalDateTimeValue(due).replace("T", " "))}</strong>` : ""}
      </p>
      <div class="form-grid">
        <div class="field">
          <label>Installment Paid</label>
          <input type="number" id="fPayAmt" value="${defaultPay}" />
        </div>
        <div class="field">
          <label>Payment Date & Time</label>
          <input type="datetime-local" id="fPayDate" value="${toLocalDateTimeValue(new Date())}" />
        </div>
      </div>
      <div class="field" style="margin-top:0.7rem;">
        <label>Comment / Reference</label>
        <input type="text" id="fPayComment" placeholder="Transfer reference or note" />
      </div>
      <button class="btn btn-success" style="width:100%; margin-top:0.85rem;" onclick="confirmInstallmentDone('${loanId}')">
        Confirm Payment
      </button>
    `);
  }

function confirmInstallmentDone(loanId) {
    const ln = state.db.loans.find(l => l.Loan_ID === loanId);
    const amt = Number(document.getElementById("fPayAmt").value);
    const pDate = document.getElementById("fPayDate").value;
    const comment = document.getElementById("fPayComment").value.trim();
    const paidAt = new Date(pDate);
    const remaining = ln ? Math.max(0, Number(ln.Total_Amount) - Number(ln.Amount_Paid)) : 0;
    if (!ln || !Number.isFinite(amt) || amt <= 0 || amt > remaining || !pDate || Number.isNaN(paidAt.getTime())) {
      return alert("Enter a valid payment amount, no greater than the remaining balance, and a valid payment date.");
    }

    const previousDue = getLoanDueDate(ln);
    if (!previousDue) return alert("The loan next due date is invalid. Edit the loan schedule before recording a payment.");
    const nextDue = getNextDueAfterPayment(ln, paidAt);

    ln.Amount_Paid = Number(ln.Amount_Paid) + amt;
    ln.Paid_Installments = Number(ln.Paid_Installments || 0) + 1;
    if (ln.Amount_Paid >= Number(ln.Total_Amount)) {
      ln.Amount_Paid = Number(ln.Total_Amount);
      ln.Status = "Settled";
    } else {
      ln.Next_Due_Date = toLocalDateTimeValue(nextDue).slice(0, 10);
      ln.Next_Due_Time = toLocalDateTimeValue(nextDue).slice(11, 16);
    }

    state.db.loanPayments.push({
      Payment_ID: uid("PAY"),
      Loan_ID: loanId,
      Month: pDate.slice(0, 7),
      Amount_Paid: amt,
      Due_Date: toLocalDateTimeValue(previousDue),
      Previous_Due_Date: toLocalDateTimeValue(previousDue),
      Payment_Date: pDate,
      Comment: comment
    });

    closeModal();
    persistAndRender(`Installment paid: ${ln.Loan_Name}`, "loans");
  }

function deleteLoanPayment(payId) {
    const pay = state.db.loanPayments.find(p => p.Payment_ID === payId);
    if (!pay || !confirm("Revert this installment payment?")) return;
    const ln = state.db.loans.find(l => l.Loan_ID === pay.Loan_ID);
    if (ln) {
      const latestPayment = state.db.loanPayments
        .filter(payment => payment.Loan_ID === pay.Loan_ID)
        .sort((a, b) => String(b.Payment_Date).localeCompare(String(a.Payment_Date)))[0];
      ln.Amount_Paid = Math.max(0, Number(ln.Amount_Paid) - Number(pay.Amount_Paid));
      ln.Paid_Installments = Math.max(0, Number(ln.Paid_Installments || 1) - 1);
      if (ln.Amount_Paid < Number(ln.Total_Amount)) {
        ln.Status = "Active";
        if (latestPayment?.Payment_ID === payId && pay.Previous_Due_Date) {
          ln.Next_Due_Date = pay.Previous_Due_Date.slice(0, 10);
          ln.Next_Due_Time = pay.Previous_Due_Date.slice(11, 16) || "09:00";
        }
      }
    }
    state.db.loanPayments = state.db.loanPayments.filter(p => p.Payment_ID !== payId);
    persistAndRender(`Revert payment ${payId}`, "loans");
  }

function renderLoansView() {
    const totPrincipal = state.db.loans.reduce((s, l) => s + Number(l.Total_Amount || 0), 0);
    const totPaid = state.db.loans.reduce((s, l) => s + Number(l.Amount_Paid || 0), 0);
    const totRem = Math.max(0, totPrincipal - totPaid);
    const activeMonth = document.getElementById("activeMonth")?.value;
    const now = new Date();
    const ym = activeMonth || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const monthlyCommitment = state.db.loans.reduce((sum, loan) => {
      const scheduledAmount = getLoanScheduleCount(loan, ym) * Number(loan.Installment_Amount || 0);
      const actualAmount = state.db.loanPayments
        .filter(payment => payment.Loan_ID === loan.Loan_ID && payment.Month === ym)
        .reduce((paymentSum, payment) => paymentSum + Number(payment.Amount_Paid || 0), 0);
      return sum + Math.max(scheduledAmount, actualAmount);
    }, 0);

    document.getElementById("loanKpis").innerHTML = `
      <div class="kpi"><div class="lbl">Principal</div><div class="val">${fmt(totPrincipal)}</div></div>
      <div class="kpi"><div class="lbl">Total Paid</div><div class="val">${fmt(totPaid)}</div></div>
      <div class="kpi warn"><div class="lbl">Balance</div><div class="val">${fmt(totRem)}</div></div>
      <div class="kpi"><div class="lbl">Monthly Due</div><div class="val">${fmt(monthlyCommitment)}</div></div>
    `;

    const container = document.getElementById("loansContainer");
    if (!state.db.loans.length) {
      container.innerHTML = `<div class="empty-state">No loan facilities configured.</div>`;
    } else {
      container.innerHTML = state.db.loans.map(ln => {
        const rem = Math.max(0, Number(ln.Total_Amount) - Number(ln.Amount_Paid));
        const isSettled = ln.Status === "Settled" || rem === 0;
        const pct = Number(ln.Total_Amount) > 0 ? Math.min(100, Math.round((Number(ln.Amount_Paid) / Number(ln.Total_Amount)) * 100)) : 0;
          const due = getLoanDueStatus(ln);
          const schedule = getLoanSchedule(ln);
          const frequencyLabel = {
            minute: "minute(s)",
            hourly: "hour(s)",
            daily: "day(s)",
            monthly: "month(s)"
          }[schedule.frequency] || "month(s)";
          const nextDueLabel = due.due ? toLocalDateTimeValue(due.due).replace("T", " ") : String(ln.Next_Due_Date || "");

        return `
          <div class="item-box">
            <div class="item-box-top">
              <div>
                <div class="item-title">${esc(ln.Loan_Name)} <span class="badge ${isSettled ? "b-green" : due.status === "Overdue" ? "b-red" : "b-yellow"}">${isSettled ? "Settled" : due.status}</span></div>
                <div class="item-meta">Installment: <strong>${fmt(ln.Installment_Amount)}</strong> | Every <strong>${schedule.interval} ${frequencyLabel}</strong> | Progress: <strong>${ln.Paid_Installments}/${ln.Total_Installments}</strong> | Next Due: <strong>${esc(nextDueLabel)}</strong></div>
                <div class="item-meta">Principal: ${fmt(ln.Total_Amount)} | Paid: ${fmt(ln.Amount_Paid)} | Remaining: <strong>${fmt(rem)}</strong></div>
              </div>
              <div class="actions-cell">
                ${!isSettled ? `<button class="btn btn-xs btn-success" onclick="openPayInstallmentModal('${ln.Loan_ID}')">Mark Done</button>` : ""}
                <button class="btn btn-xs btn-outline" onclick="openLoanModal('${ln.Loan_ID}')">Edit</button>
                <button class="btn btn-xs btn-danger" onclick="deleteLoan('${ln.Loan_ID}')">Delete</button>
              </div>
            </div>
            <div class="pbar"><div class="pfill ${isSettled ? "done" : ""}" style="width:${pct}%"></div></div>
          </div>
        `;
      }).join("");
    }

    const sortedPays = [...state.db.loanPayments].sort((a, b) => String(b.Payment_Date).localeCompare(String(a.Payment_Date)));
    document.getElementById("loanPaymentsTable").innerHTML = sortedPays.length ? `
      <table>
        <thead><tr><th>Scheduled For</th><th>Paid At</th><th>Facility</th><th>Paid</th><th>Comment</th><th>Action</th></tr></thead>
        <tbody>
          ${sortedPays.map(p => {
            const ln = state.db.loans.find(l => l.Loan_ID === p.Loan_ID);
            return `
              <tr>
                <td>${esc(p.Due_Date || p.Previous_Due_Date || "—")}</td>
                <td>${esc(p.Payment_Date)}</td>
                <td><strong>${esc(ln ? ln.Loan_Name : p.Loan_ID)}</strong></td>
                <td><strong>${fmt(p.Amount_Paid)}</strong></td>
                <td>${esc(p.Comment)}</td>
                <td><button class="btn btn-xs btn-danger" onclick="deleteLoanPayment('${p.Payment_ID}')">Revert</button></td>
              </tr>
            `;
          }).join("")}
        </tbody>
      </table>
    ` : `<div class="empty-state">No installment payments recorded yet.</div>`;
  }

export { openLoanModal, saveLoanForm, deleteLoan, openPayInstallmentModal, confirmInstallmentDone, deleteLoanPayment, renderLoansView };
