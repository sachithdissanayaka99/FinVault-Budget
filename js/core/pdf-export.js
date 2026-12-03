import { currentYM, state } from "../state.js";
import { closeDrawer } from "../ui/drawer.js";
import { showToast } from "../ui/toast.js";
import { fmt, todayStr } from "./utils.js";
import { getIncomeProjection } from "./cashflow.js";
import { getMonthlyAllocations } from "./monthly-plans.js";
import { getOccasionMonthlySummary } from "./monthly-budget.js";

function exportPdf(reportType) {
    closeDrawer();
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
    const ym = document.getElementById("activeMonth").value || currentYM;

    const addHeader = (title, subtitle) => {
      doc.setFillColor(15, 23, 42);
      doc.rect(0, 0, 210, 26, "F");
      doc.setTextColor(255, 255, 255);
      doc.setFontSize(14);
      doc.setFont("helvetica", "bold");
      doc.text(title, 14, 12);
      doc.setFontSize(9);
      doc.setFont("helvetica", "normal");
      doc.text(`${subtitle}  |  Generated: ${todayStr()}`, 14, 19);
      doc.setTextColor(15, 23, 42);
    };

    let y = 34;

    if (reportType === "monthly" || reportType === "summary") {
      addHeader(
        reportType === "summary" ? "EXECUTIVE FINANCIAL SUMMARY" : "MONTHLY FINANCIAL STATEMENT",
        `Period: ${ym}`
      );

      const projection = getIncomeProjection(state.db.salaries, ym);
      const mSals = projection.sources;
      const mAllocs = getMonthlyAllocations(state.db.allocations, ym);
      const totSal = projection.projected;
      const totAlloc = mAllocs.reduce((s, r) => s + Number(r.Allocated_Amount || 0), 0);
      const savActual = mAllocs.filter(a => a.Bucket_Type === "Savings").reduce((s, r) => s + Number(r.Actual_Used || 0), 0);

      doc.setFontSize(10);
      doc.setFont("helvetica", "bold");
      doc.text(`Income & Allocations (${ym})`, 14, y);
      y += 3;

      doc.autoTable({
        startY: y,
        head: [["Source", "Starts", "Monthly Projection", "Notes"]],
        body: mSals.length
          ? mSals.map(({ income, projected }) => [income.Source_Name, income.Date, fmt(projected), income.Notes || "-"])
          : [["No income entries recorded", "-", "0.00", "-"]],
        foot: [["Total Income", "", fmt(totSal), ""]],
        theme: "grid",
        headStyles: { fillColor: [15, 23, 42], fontSize: 8.5 },
        footStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: "bold", fontSize: 8.5 },
        styles: { fontSize: 8.5 }
      });
      y = doc.lastAutoTable.finalY + 8;

      doc.autoTable({
        startY: y,
        head: [["Allocation / Task", "Type", "Target", "Actual Used", "Status"]],
        body: mAllocs.length
          ? mAllocs.map(a => [a.Category_Name, a.Bucket_Type, fmt(a.Allocated_Amount), fmt(a.Actual_Used), a.Status])
          : [["No allocations recorded", "-", "0.00", "0.00", "-"]],
        foot: [["Total Allocated / Savings Achieved", "", fmt(totAlloc), fmt(savActual), ""]],
        theme: "grid",
        headStyles: { fillColor: [15, 118, 110], fontSize: 8.5 },
        footStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: "bold", fontSize: 8.5 },
        styles: { fontSize: 8.5 }
      });
      y = doc.lastAutoTable.finalY + 10;

      if (state.db.monthlyHistory.length) {
        doc.setFont("helvetica", "bold");
        doc.text("Historical Monthly Performance", 14, y);
        y += 3;
        doc.autoTable({
          startY: y,
          head: [["Month", "Income", "Expenses", "Savings Achieved", "Status", "Notes"]],
          body: state.db.monthlyHistory.map(h => [h.Month, fmt(h.Total_Salary), fmt(h.Total_Expenses), fmt(h.Savings_Achieved), h.Goal_Status, h.Notes || "-"]),
          theme: "grid",
          headStyles: { fillColor: [30, 41, 59], fontSize: 8 },
          styles: { fontSize: 8 }
        });
        y = doc.lastAutoTable.finalY + 10;
      }
    }

    if (reportType === "occasions" || reportType === "summary") {
      const { occasions } = getOccasionMonthlySummary(state.db, ym);
      if (reportType === "occasions") {
        addHeader("OCCASION & TRIP EXPENSE PLAN", `Period: ${ym} | Planned vs. Executed Breakdown`);
        y = 34;
      } else if (y > 220) {
        doc.addPage();
        y = 20;
      }

      doc.setFontSize(10);
      doc.setFont("helvetica", "bold");
      doc.text("Occasion Budgets & Itemized Execution", 14, y);
      y += 4;

      if (!occasions.length) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(9);
        doc.text(`No occasion plans for ${ym}.`, 14, y + 4);
        y += 12;
      } else {
        occasions.forEach(occ => {
          const items = state.db.occasionExpenses.filter(e => e.Occasion_ID === occ.Occasion_ID);
          const paidSum = items.reduce((s, e) => s + Number(e.Paid_Amount || 0), 0);

          doc.autoTable({
            startY: y,
            head: [[`${occ.Occasion_Name} (${occ.Event_Date})`, "Planned", "Paid", "Status", "Notes"]],
            body: items.length
              ? items.map(e => [e.Item_Name, fmt(e.Planned_Amount), fmt(e.Paid_Amount), e.Status, e.Notes || "-"])
              : [["No itemized expenses", "0.00", "0.00", "-", "-"]],
            foot: [[`Total Budget: ${fmt(occ.Total_Budget)}`, "", `Spent: ${fmt(paidSum)}`, `Rem: ${fmt(Number(occ.Total_Budget) - paidSum)}`, ""]],
            theme: "grid",
            headStyles: { fillColor: [15, 23, 42], fontSize: 8.5 },
            footStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: "bold", fontSize: 8.5 },
            styles: { fontSize: 8 }
          });
          y = doc.lastAutoTable.finalY + 8;
        });
      }
    }

    if (reportType === "loans" || reportType === "summary") {
      if (reportType === "loans") {
        addHeader("LOAN & INSTALLMENT STATEMENT", "Principal, Balances & Payment Ledger");
        y = 34;
      } else if (y > 220) {
        doc.addPage();
        y = 20;
      }

      doc.setFontSize(10);
      doc.setFont("helvetica", "bold");
      doc.text("Loan Facilities Overview", 14, y);
      y += 3;

      doc.autoTable({
        startY: y,
        head: [["Facility", "Principal", "Installment", "Paid", "Balance", "Next Due", "Status"]],
        body: state.db.loans.length
          ? state.db.loans.map(l => [
              l.Loan_Name,
              fmt(l.Total_Amount),
              fmt(l.Installment_Amount),
              fmt(l.Amount_Paid),
              fmt(Math.max(0, Number(l.Total_Amount) - Number(l.Amount_Paid))),
              l.Next_Due_Date || "-",
              l.Status
            ])
          : [["No loan facilities recorded", "-", "-", "-", "-", "-", "-"]],
        theme: "grid",
        headStyles: { fillColor: [15, 23, 42], fontSize: 8 },
        styles: { fontSize: 8 }
      });
      y = doc.lastAutoTable.finalY + 8;

      if (state.db.loanPayments.length) {
        doc.setFont("helvetica", "bold");
        doc.text("Installment Payment Ledger", 14, y);
        y += 3;
        doc.autoTable({
          startY: y,
          head: [["Date", "Loan Facility", "Amount Paid", "Comment"]],
          body: state.db.loanPayments.map(p => {
            const ln = state.db.loans.find(l => l.Loan_ID === p.Loan_ID);
            return [p.Payment_Date, ln ? ln.Loan_Name : p.Loan_ID, fmt(p.Amount_Paid), p.Comment || "-"];
          }),
          theme: "grid",
          headStyles: { fillColor: [15, 118, 110], fontSize: 8 },
          styles: { fontSize: 8 }
        });
      }
    }

    const fileMap = {
      monthly: `Monthly_Statement_${ym}.pdf`,
      occasions: `Occasion_Plan_${ym}.pdf`,
      loans: `Loan_Statement_${todayStr()}.pdf`,
      summary: `Executive_Financial_Summary_${todayStr()}.pdf`
    };
    doc.save(fileMap[reportType] || "Financial_Report.pdf");
    showToast("PDF downloaded");
  }

export { exportPdf };
