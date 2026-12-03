const DATABASE_SCHEMAS = {
  users: {
    path: "data/users.xlsx",
    sheets: [
      { store: "users", name: "Users", key: "User_ID", empty: { User_ID: "", Full_Name: "", Username: "", Password_Hash: "", Status: "", Vault_Token: "", Created_At: "" } }
    ]
  },
  salary: {
    path: "data/salary.xlsx",
    sheets: [
      { store: "salaries", name: "Salaries", key: "ID", empty: { ID: "", Month: "", Start_Month: "", End_Month: "", Plan_Changes_JSON: "", Source_Name: "", Amount: 0, Date: "", Frequency: "once", Notes: "" } },
      { store: "allocations", name: "Allocations", key: "ID", empty: { ID: "", Month: "", Start_Month: "", End_Month: "", Plan_Changes_JSON: "", Monthly_Actuals_JSON: "", Category_Name: "", Bucket_Type: "", Sub_Type: "", Due_Date: "", Allocated_Amount: 0, Actual_Used: 0, Status: "", Notes: "" } },
      { store: "monthlyHistory", name: "Monthly_History", key: "ID", empty: { ID: "", Month: "", Total_Salary: 0, Total_Allocated: 0, Total_Expenses: 0, Savings_Achieved: 0, Goal_Status: "", Saved_On: "", Notes: "" } }
    ]
  },
  occasions: {
    path: "data/occasions.xlsx",
    sheets: [
      { store: "occasions", name: "Occasions", key: "Occasion_ID", empty: { Occasion_ID: "", Occasion_Name: "", Event_Date: "", Total_Budget: 0, Status: "", Notes: "" } },
      { store: "occasionExpenses", name: "Occasion_Expenses", key: "Expense_ID", empty: { Expense_ID: "", Occasion_ID: "", Item_Name: "", Planned_Amount: 0, Paid_Amount: 0, Due_Date: "", Status: "", Notes: "" } },
      { store: "occasionPayments", name: "Occasion_Payments", key: "Payment_ID", empty: { Payment_ID: "", Expense_ID: "", Occasion_ID: "", Month: "", Amount_Paid: 0, Payment_Date: "", Notes: "" } }
    ]
  },
  loans: {
    path: "data/loans.xlsx",
    sheets: [
      { store: "loans", name: "Loans", key: "Loan_ID", empty: { Loan_ID: "", Loan_Name: "", Total_Amount: 0, Installment_Amount: 0, Total_Installments: 0, Paid_Installments: 0, Amount_Paid: 0, Current_Installment_Paid: 0, Next_Due_Date: "", Next_Due_Time: "", Payment_Interval: 1, Payment_Frequency: "monthly", Payment_Anchor_Day: 1, Status: "", Notes: "" } },
      { store: "loanPayments", name: "Loan_Payments", key: "Payment_ID", empty: { Payment_ID: "", Loan_ID: "", Month: "", Amount_Paid: 0, Due_Date: "", Previous_Due_Date: "", Previous_Amount_Paid: 0, Previous_Paid_Installments: 0, Previous_Installment_Paid: 0, Payment_Date: "", Comment: "" } },
      { store: "loanNotifications", name: "Loan_Notifications", key: "Notification_ID", empty: { Notification_ID: "", Loan_ID: "", Task_Type: "", Task_ID: "", Task_Month: "", Due_Date: "", Created_At: "", Read_At: "", Cleared_At: "", Clear_Reason: "" } }
    ]
  },
  chat: {
    path: "data/chat.xlsx",
    sheets: [
      { store: "chatMessages", name: "Team_Chat", key: "Message_ID", empty: { Message_ID: "", Sender_Username: "", Sender_Name: "", Message_Text: "", Timestamp: "", Edited: "" } }
    ]
  },
  customModules: {
    path: "data/custom_modules.xlsx",
    sheets: [{ store: "customModules", name: "Custom_Modules", key: "Module_ID", empty: { Module_ID: "", Module_Name: "", Columns_JSON: "[]" } }]
  }
};

const KEYRING_PATH = "data/.vault.json";

function customModulePath(moduleId) {
  const safeId = String(moduleId || "").replace(/[^a-zA-Z0-9_-]/g, "");
  if (!safeId || safeId !== moduleId) throw new Error("Invalid custom-module identifier.");
  return `data/custom_${safeId}.xlsx`;
}

export { DATABASE_SCHEMAS, KEYRING_PATH, customModulePath };
