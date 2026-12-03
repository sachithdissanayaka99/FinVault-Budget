import { decryptText, encryptText } from "../core/crypto.js";
import { DATABASE_SCHEMAS } from "./schema-registry.js";

const ENCRYPTED_CELL_CHUNK_SIZE = 30000;

function cleanRows(rows, requiredKey) {
  return (rows || []).filter(row => row && String(row[requiredKey] ?? "").trim() !== "");
}

function appendSheet(workbook, rows, sheetName, emptyRow) {
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.json_to_sheet(rows.length ? rows : [{ ...emptyRow }]),
    sheetName
  );
}

function buildDatabaseWorkbook(domain, db) {
  const schema = DATABASE_SCHEMAS[domain];
  if (!schema) throw new Error(`Unknown database: ${domain}`);

  const workbook = XLSX.utils.book_new();
  schema.sheets.forEach(({ store, name, empty }) => {
    if (domain === "customModules") {
      const modules = db.customModules.map(module => ({
        Module_ID: module.Module_ID,
        Module_Name: module.Module_Name,
        Columns_JSON: JSON.stringify(module.Columns)
      }));
      appendSheet(workbook, modules, name, empty);
      return;
    }

    appendSheet(workbook, db[store], name, empty);
  });
  return workbook;
}

function buildCustomModuleWorkbook(module) {
  const workbook = XLSX.utils.book_new();
  const emptyRow = {};
  module.Columns.forEach(column => { emptyRow[column] = ""; });
  appendSheet(workbook, module.Rows, "Entries", emptyRow);
  return workbook;
}

async function encryptWorkbook(workbook, key) {
  const plaintext = XLSX.write(workbook, { bookType: "xlsx", type: "base64" });
  const encrypted = await encryptText(plaintext, key);
  const envelope = XLSX.utils.book_new();
  const chunks = encrypted.ciphertext.match(new RegExp(`.{1,${ENCRYPTED_CELL_CHUNK_SIZE}}`, "g")) || [];
  const records = chunks.map((chunk, index) => ({
    Format: index === 0 ? "FinVault encrypted workbook" : "",
    Version: index === 0 ? 2 : "",
    IV: index === 0 ? encrypted.iv : "",
    Part: index,
    Ciphertext: chunk
  }));
  XLSX.utils.book_append_sheet(envelope, XLSX.utils.json_to_sheet(records), "Encrypted_Data");
  return XLSX.write(envelope, { bookType: "xlsx", type: "base64" });
}

async function decryptWorkbook(content, key) {
  const envelope = XLSX.read(content, { type: "base64" });
  const sheet = envelope.Sheets.Encrypted_Data;
  if (!sheet) {
    throw new Error("This workbook is not encrypted. It was left untouched; migrate it before using it here.");
  }
  const records = XLSX.utils.sheet_to_json(sheet);
  const [record] = records;
  if (!record || record.Format !== "FinVault encrypted workbook" ||
      ![1, 2].includes(record.Version) ||
      records.some((part, index) => part.Part !== undefined && part.Part !== index)) {
    throw new Error("Encrypted workbook format is invalid or unsupported.");
  }
  const ciphertext = records.map(part => part.Ciphertext || "").join("");
  return XLSX.read(await decryptText({ iv: record.IV, ciphertext }, key), { type: "base64" });
}

function readDomain(workbook, domain) {
  const schema = DATABASE_SCHEMAS[domain];
  if (!schema) throw new Error(`Unknown database: ${domain}`);

  if (domain === "customModules") {
    const sheet = workbook.Sheets.Custom_Modules;
    if (!sheet) return [];
    return cleanRows(XLSX.utils.sheet_to_json(sheet), "Module_ID").map(module => {
      let columns;
      try {
        columns = JSON.parse(module.Columns_JSON || "[]");
      } catch {
        throw new Error(`Custom module "${module.Module_Name}" has invalid column data.`);
      }
      if (!Array.isArray(columns) || columns.some(column => typeof column !== "string")) {
        throw new Error(`Custom module "${module.Module_Name}" has invalid columns.`);
      }
      return { Module_ID: module.Module_ID, Module_Name: module.Module_Name, Columns: columns, Rows: [] };
    });
  }

  return Object.fromEntries(schema.sheets.map(({ store, name, key }) => {
    const sheet = workbook.Sheets[name];
    return [store, sheet ? cleanRows(XLSX.utils.sheet_to_json(sheet), key) : []];
  }));
}

function readCustomModuleRows(workbook, module) {
  const sheet = workbook.Sheets.Entries;
  if (!sheet) return [];
  return XLSX.utils.sheet_to_json(sheet).filter(row =>
    Object.values(row).some(value => String(value ?? "").trim() !== "")
  );
}

async function serializeDatabase(domain, db, key) {
  return encryptWorkbook(buildDatabaseWorkbook(domain, db), key);
}

async function serializeCustomModule(module, key) {
  return encryptWorkbook(buildCustomModuleWorkbook(module), key);
}

async function parseDatabase(content, domain, key) {
  return readDomain(await decryptWorkbook(content, key), domain);
}

async function parseCustomModule(content, module, key) {
  return readCustomModuleRows(await decryptWorkbook(content, key), module);
}

export {
  buildDatabaseWorkbook,
  buildCustomModuleWorkbook,
  serializeDatabase,
  serializeCustomModule,
  parseDatabase,
  parseCustomModule
};
