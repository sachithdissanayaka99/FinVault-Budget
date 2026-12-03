import { esc, fmt } from "../core/utils.js";
import { currentYM, state } from "../state.js";

function renderOverviewView() {
    const ym = document.getElementById("activeMonth").value || currentYM;
    const totSal = state.db.salaries.filter(s => s.Month === ym).reduce((s, r) => s + Number(r.Amount || 0), 0);
    const savActual = state.db.allocations.filter(a => a.Month === ym && a.Bucket_Type === "Savings").reduce((s, r) => s + Number(r.Actual_Used || 0), 0);
    const occRem = state.db.occasions.reduce((s, o) => s + Number(o.Total_Budget || 0), 0) - state.db.occasionExpenses.reduce((s, e) => s + Number(e.Paid_Amount || 0), 0);
    const loanRem = Math.max(0, state.db.loans.reduce((s, l) => s + Number(l.Total_Amount || 0), 0) - state.db.loans.reduce((s, l) => s + Number(l.Amount_Paid || 0), 0));

    document.getElementById("ovKpis").innerHTML = `
      <div class="kpi"><div class="lbl">${ym} Income</div><div class="val">${fmt(totSal)}</div></div>
      <div class="kpi"><div class="lbl">${ym} Savings</div><div class="val">${fmt(savActual)}</div></div>
      <div class="kpi"><div class="lbl">Occasion Balance</div><div class="val">${fmt(occRem)}</div></div>
      <div class="kpi warn"><div class="lbl">Loan Debt</div><div class="val">${fmt(loanRem)}</div></div>
    `;

    const activeLoans = state.db.loans.filter(l => l.Status !== "Settled" && Number(l.Total_Amount) > Number(l.Amount_Paid));
    document.getElementById("ovLoansList").innerHTML = activeLoans.length ? activeLoans.map(ln => `
      <div class="item-box" style="margin-bottom:0.5rem;">
        <div class="item-box-top">
          <div>
            <div class="item-title">${esc(ln.Loan_Name)}</div>
            <div class="item-meta">Installment: <strong>${fmt(ln.Installment_Amount)}</strong> | Due: ${esc(ln.Next_Due_Date)} | Balance: ${fmt(Number(ln.Total_Amount) - Number(ln.Amount_Paid))}</div>
          </div>
          <button class="btn btn-xs btn-success" onclick="openPayInstallmentModal('${ln.Loan_ID}')">Mark Done</button>
        </div>
      </div>
    `).join("") : `<div class="empty-state">No active loan installments due.</div>`;

    document.getElementById("ovOccasionsList").innerHTML = state.db.occasions.length ? state.db.occasions.map(occ => {
      const paid = state.db.occasionExpenses.filter(e => e.Occasion_ID === occ.Occasion_ID).reduce((s, e) => s + Number(e.Paid_Amount || 0), 0);
      const pct = Number(occ.Total_Budget) > 0 ? Math.min(100, Math.round((paid / Number(occ.Total_Budget)) * 100)) : 0;
      return `
        <div class="item-box" style="margin-bottom:0.5rem;">
          <div class="item-box-top">
            <div>
              <div class="item-title">${esc(occ.Occasion_Name)}</div>
              <div class="item-meta">Executed ${fmt(paid)} of ${fmt(occ.Total_Budget)} (${pct}%)</div>
            </div>
            <span class="badge b-teal">${esc(occ.Event_Date)}</span>
          </div>
          <div class="pbar"><div class="pfill" style="width:${pct}%"></div></div>
        </div>
      `;
    }).join("") : `<div class="empty-state">No active occasion plans.</div>`;

    const recentHist = [...state.db.monthlyHistory].sort((a, b) => String(b.Month).localeCompare(String(a.Month))).slice(0, 4);
    document.getElementById("ovHistoryTable").innerHTML = recentHist.length ? `
      <table>
        <thead><tr><th>Period</th><th>Income</th><th>Expenses</th><th>Savings</th><th>Status</th></tr></thead>
        <tbody>
          ${recentHist.map(h => `
            <tr>
              <td><strong>${esc(h.Month)}</strong></td>
              <td>${fmt(h.Total_Salary)}</td>
              <td>${fmt(h.Total_Expenses)}</td>
              <td><strong>${fmt(h.Savings_Achieved)}</strong></td>
              <td><span class="badge ${h.Goal_Status === "Achieved" ? "b-green" : "b-yellow"}">${esc(h.Goal_Status)}</span></td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    ` : `<div class="empty-state">No historical monthly records yet.</div>`;
  }

export { renderOverviewView };
