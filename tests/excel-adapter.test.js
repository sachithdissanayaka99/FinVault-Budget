import assert from "node:assert/strict";
import test from "node:test";
import * as XLSX from "xlsx";
import {
  buildDatabaseWorkbook,
  parseCustomModule,
  parseDatabase,
  serializeCustomModule,
  serializeDatabase
} from "../js/db/excel-adapter.js";
import {
  createWorkspaceKeyring,
  decryptText,
  encryptText,
  rewrapWorkspaceKey,
  unwrapWorkspaceKey
} from "../js/core/crypto.js";

globalThis.XLSX = XLSX;

function emptyDatabase() {
  return {
    users: [],
    salaries: [],
    allocations: [],
    monthlyHistory: [],
    occasions: [],
    occasionExpenses: [],
    occasionPayments: [],
    loans: [],
    loanPayments: [],
    loanNotifications: [],
    customModules: [],
    chatMessages: []
  };
}

function workbookJson(base64) {
  const workbook = XLSX.read(base64, { type: "base64" });
  return XLSX.utils.sheet_to_json(workbook.Sheets.Encrypted_Data);
}

test("encrypted database workbooks round-trip without exposing record text", async () => {
  const database = {
    ...emptyDatabase(),
    users: [{ User_ID: "user-1", Full_Name: "Private Person", Username: "person", Password_Hash: "PRIVATE_SENTINEL", Status: "active", Vault_Token: "", Created_At: "2026-01-01" }],
    salaries: [{ ID: "salary-1", Month: "2026-01", Source_Name: "Salary", Amount: 1000, Date: "2026-01-01", Notes: "PRIVATE_SENTINEL" }],
    allocations: [{ ID: "allocation-1", Month: "2026-01", Category_Name: "Savings", Bucket_Type: "Goal", Allocated_Amount: 100, Actual_Used: 0, Status: "active", Notes: "" }],
    monthlyHistory: [{ ID: "history-1", Month: "2026-01", Total_Salary: 1000, Total_Allocated: 100, Total_Expenses: 0, Savings_Achieved: 900, Goal_Status: "met", Saved_On: "2026-02-01", Notes: "" }],
    occasions: [{ Occasion_ID: "occasion-1", Occasion_Name: "Trip", Event_Date: "2026-05-01", Total_Budget: 500, Status: "active", Notes: "" }],
    occasionExpenses: [{ Expense_ID: "expense-1", Occasion_ID: "occasion-1", Item_Name: "Travel", Planned_Amount: 200, Paid_Amount: 0, Status: "planned", Notes: "" }],
    occasionPayments: [{ Payment_ID: "occ-payment-1", Expense_ID: "expense-1", Occasion_ID: "occasion-1", Month: "2026-02", Amount_Paid: 50, Payment_Date: "2026-02-01T10:00", Notes: "" }],
    loans: [{ Loan_ID: "loan-1", Loan_Name: "Car", Total_Amount: 10000, Installment_Amount: 500, Total_Installments: 20, Paid_Installments: 1, Amount_Paid: 500, Next_Due_Date: "2026-03-01", Status: "active", Notes: "" }],
    loanPayments: [{ Payment_ID: "payment-1", Loan_ID: "loan-1", Month: "2026-02", Amount_Paid: 500, Payment_Date: "2026-02-01", Comment: "" }],
    loanNotifications: [{ Notification_ID: "notification-1", Loan_ID: "loan-1", Due_Date: "2026-02-01T09:00", Created_At: "2026-02-01T09:01", Read_At: "", Cleared_At: "", Clear_Reason: "" }],
    customModules: [{ Module_ID: "module-1", Module_Name: "Assets", Columns: ["Item"], Rows: [] }],
    chatMessages: [{ Message_ID: "message-1", Sender_Username: "person", Sender_Name: "Private Person", Message_Text: "PRIVATE_SENTINEL", Timestamp: "2026-01-01", Edited: "" }]
  };
  const { dataKey } = await createWorkspaceKeyring("test-password-for-encryption");

  for (const [domain, expected] of Object.entries({
    users: { users: database.users },
    salary: { salaries: database.salaries, allocations: database.allocations, monthlyHistory: database.monthlyHistory },
    occasions: { occasions: database.occasions, occasionExpenses: database.occasionExpenses, occasionPayments: database.occasionPayments },
    loans: { loans: database.loans, loanPayments: database.loanPayments, loanNotifications: database.loanNotifications },
    chat: { chatMessages: database.chatMessages },
    customModules: { customModules: [{ Module_ID: "module-1", Module_Name: "Assets", Columns: ["Item"], Rows: [] }] }
  })) {
    const serialized = await serializeDatabase(domain, database, dataKey);
    assert.equal(serialized.includes("PRIVATE_SENTINEL"), false);
    const parsed = await parseDatabase(serialized, domain, dataKey);
    assert.deepEqual(parsed, domain === "customModules" ? expected.customModules : expected);
    assert.ok(workbookJson(serialized).every(row => String(row.Ciphertext || "").length <= 30000));
  }

  const module = database.customModules[0];
  module.Rows = [{ Item: "PRIVATE_SENTINEL" }];
  const customFile = await serializeCustomModule(module, dataKey);
  assert.equal(customFile.includes("PRIVATE_SENTINEL"), false);
  assert.deepEqual(await parseCustomModule(customFile, module, dataKey), module.Rows);
});

test("large encrypted workbook ciphertext is split across Excel-safe cells", async () => {
  const database = emptyDatabase();
  let value = 123456789;
  database.salaries = Array.from({ length: 2000 }, (_, index) => {
    value = (value * 48271) % 2147483647;
    return {
      ID: `salary-${index}`,
      Month: "2026-01",
      Source_Name: `Source-${value}`,
      Amount: index,
      Date: "2026-01-01",
      Notes: value.toString(36).repeat(4)
    };
  });
  const { dataKey } = await createWorkspaceKeyring("test-password-for-encryption");
  const serialized = await serializeDatabase("salary", database, dataKey);
  const records = workbookJson(serialized);

  assert.ok(records.length > 1);
  assert.deepEqual(await parseDatabase(serialized, "salary", dataKey), {
    salaries: database.salaries,
    allocations: [],
    monthlyHistory: []
  });
});

test("legacy single-cell encrypted workbooks remain readable", async () => {
  const database = emptyDatabase();
  database.users = [{ User_ID: "user-1", Full_Name: "Private Person", Username: "person", Password_Hash: "hash", Status: "active", Vault_Token: "", Created_At: "2026-01-01" }];
  const { dataKey } = await createWorkspaceKeyring("test-password-for-encryption");
  const plaintext = XLSX.write(buildDatabaseWorkbook("users", database), { bookType: "xlsx", type: "base64" });
  const encrypted = await encryptText(plaintext, dataKey);
  const envelope = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(envelope, XLSX.utils.json_to_sheet([{
    Format: "FinVault encrypted workbook",
    Version: 1,
    IV: encrypted.iv,
    Ciphertext: encrypted.ciphertext
  }]), "Encrypted_Data");

  const legacyFile = XLSX.write(envelope, { bookType: "xlsx", type: "base64" });
  assert.deepEqual(await parseDatabase(legacyFile, "users", dataKey), { users: database.users });
});

test("legacy loan workbooks without a notifications sheet remain readable", async () => {
  const { dataKey } = await createWorkspaceKeyring("test-password-for-encryption");
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet([{
    Loan_ID: "loan-legacy",
    Loan_Name: "Legacy loan",
    Total_Amount: 1000
  }]), "Loans");
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet([]), "Loan_Payments");
  const encrypted = await encryptText(XLSX.write(workbook, { bookType: "xlsx", type: "base64" }), dataKey);
  const envelope = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(envelope, XLSX.utils.json_to_sheet([{
    Format: "FinVault encrypted workbook",
    Version: 1,
    IV: encrypted.iv,
    Ciphertext: encrypted.ciphertext
  }]), "Encrypted_Data");

  assert.deepEqual(
    await parseDatabase(XLSX.write(envelope, { bookType: "xlsx", type: "base64" }), "loans", dataKey),
    {
      loans: [{ Loan_ID: "loan-legacy", Loan_Name: "Legacy loan", Total_Amount: 1000 }],
      loanPayments: [],
      loanNotifications: []
    }
  );
});

test("the existing workspace key can be re-wrapped with the access token", async () => {
  const { dataKey, keyring } = await createWorkspaceKeyring("previous-workspace-password");
  const encrypted = await encryptText("existing encrypted data", dataKey);
  const updatedKeyring = await rewrapWorkspaceKey(keyring, dataKey, "github_pat_new-access-token");
  const restoredKey = await unwrapWorkspaceKey(updatedKeyring, "github_pat_new-access-token");

  assert.equal(await decryptText(encrypted, restoredKey), "existing encrypted data");
  await assert.rejects(
    unwrapWorkspaceKey(updatedKeyring, "previous-workspace-password"),
    error => error.name === "OperationError"
  );
});
