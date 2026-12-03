const state = {
  fileShas: {},
  githubToken: "",
  dataKey: null,
  keyring: null,
  currentSession: null,
  editingMessageId: null,
  deletedCustomModuleIds: [],
  db: {
    users: [],           // { User_ID, Full_Name, Username, Password_Hash, Status, Vault_Token, Created_At }
    salaries: [],        // { ID, Month, Source_Name, Amount, Date, Frequency, Notes }
    allocations: [],     // { ID, Month, Category_Name, Bucket_Type, Allocated_Amount, Actual_Used, Status, Notes }
    monthlyHistory: [],  // { ID, Month, Total_Salary, Total_Allocated, Total_Expenses, Savings_Achieved, Goal_Status, Saved_On, Notes }
    occasions: [],       // { Occasion_ID, Occasion_Name, Event_Date, Total_Budget, Status, Notes }
    occasionExpenses: [],// { Expense_ID, Occasion_ID, Item_Name, Planned_Amount, Paid_Amount, Due_Date, Status, Notes }
    occasionPayments: [],// { Payment_ID, Expense_ID, Occasion_ID, Month, Amount_Paid, Payment_Date, Notes }
    loans: [],           // { Loan_ID, Loan_Name, Total_Amount, Installment_Amount, Total_Installments, Paid_Installments, Amount_Paid, Next_Due_Date, Status, Notes }
    loanPayments: [],    // { Payment_ID, Loan_ID, Month, Amount_Paid, Payment_Date, Comment }
    loanNotifications: [], // { Notification_ID, Loan_ID, Due_Date, Created_At, Read_At, Cleared_At, Clear_Reason }
    customModules: [],   // { Module_ID, Module_Name, Columns: [...], Rows: [...] }
    chatMessages: []     // { Message_ID, Sender_Username, Sender_Name, Message_Text, Timestamp, Edited }
  }
};

const now = new Date();

const currentYM = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;

export { currentYM, state };
