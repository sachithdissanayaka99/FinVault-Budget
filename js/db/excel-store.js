import { state, notifyStateChange } from '../state.js';
import { DB_FILES, SCHEMAS } from './schema.js';
import {
  generateSalt,
  generateWorkspaceKey,
  deriveKEK,
  wrapWdk,
  wrapSecretString,
  encryptPayload,
  decryptPayload
} from './crypto.js';
import { getFile, putFile, listDataDirectory, deleteFile } from './github-client.js';
import { generateId, nowISO } from '../core/utils.js';

function getXlsxLib() {
  if (!window.XLSX) {
    throw new Error('SheetJS (XLSX) library is not loaded in index.html.');
  }
  return window.XLSX;
}

function workbookToBytes(wb) {
  const XLSX = getXlsxLib();
  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  return new Uint8Array(out);
}

function bytesToWorkbook(bytes) {
  const XLSX = getXlsxLib();
  return XLSX.read(bytes, { type: 'array' });
}

function readSheetRows(wb, sheetName) {
  const XLSX = getXlsxLib();
  const ws = wb.Sheets[sheetName];
  if (!ws) return [];
  return XLSX.utils.sheet_to_json(ws, { defval: '' });
}

function buildWorkbookFromSheets(sheetMap, schemaSheets) {
  const XLSX = getXlsxLib();
  const wb = XLSX.utils.book_new();
  for (const [sheetName, headers] of Object.entries(schemaSheets)) {
    const rows = sheetMap[sheetName] || [];
    const formatted = rows.map((row) => {
      const obj = {};
      headers.forEach((h) => {
        obj[h] = row[h] !== undefined ? row[h] : '';
      });
      return obj;
    });
    const ws = XLSX.utils.json_to_sheet(formatted, { header: headers });
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
  }
  return wb;
}

async function encryptRows(items, wdk, extraColsFn = null) {
  const out = [];
  for (const item of items) {
    const ciphertext = await encryptPayload(item, wdk);
    const base = {
      id: item.id,
      ciphertext,
      updatedAt: item.updatedAt || nowISO()
    };
    if (extraColsFn) {
      Object.assign(base, extraColsFn(item));
    }
    out.push(base);
  }
  return out;
}

async function decryptRows(rows, wdk) {
  const results = [];
  for (const row of rows) {
    if (!row.ciphertext) continue;
    try {
      const parsed = await decryptPayload(row.ciphertext, wdk);
      results.push(parsed);
    } catch (err) {
      console.warn('Skipping unreadable encrypted row:', row.id, err);
    }
  }
  return results;
}

export async function fetchUsersWorkbook(overrides = {}) {
  const file = await getFile(DB_FILES.USERS, overrides);
  if (!file.exists) {
    return { exists: false, sha: null, users: [], configRows: [] };
  }
  const wb = bytesToWorkbook(file.bytes);
  const users = readSheetRows(wb, 'Users');
  const configRows = readSheetRows(wb, 'Config');
  return { exists: true, sha: file.sha, users, configRows };
}

export async function provisionDatabase({
  owner,
  repo,
  pat,
  adminUsername,
  adminDisplayName,
  adminPassword,
  currency = 'LKR',
  emailjs = { serviceId: '', templateId: '', publicKey: '' }
}) {
  const wdk = await generateWorkspaceKey();
  const salt = generateSalt();
  const kek = await deriveKEK(adminPassword, salt);
  const wrappedWdk = await wrapWdk(wdk, kek);
  const wrappedPat = await wrapSecretString(pat, kek);

  const adminUser = {
    id: generateId('usr'),
    username: adminUsername.trim().toLowerCase(),
    displayName: adminDisplayName.trim() || adminUsername.trim(),
    role: 'admin',
    status: 'active',
    salt,
    wrappedWdk,
    wrappedPat,
    createdAt: nowISO()
  };

  const configCipher = await encryptPayload({ currency, emailjs }, wdk);

  const overrides = { owner, repo, pat, branch: 'main' };

  // 1. data/users.xlsx
  const usersWb = buildWorkbookFromSheets(
    {
      Users: [adminUser],
      Config: [{ key: 'workspace_config', ciphertext: configCipher, updatedAt: nowISO() }]
    },
    SCHEMAS.users.sheets
  );
  const usersSha = await putFile(
    DB_FILES.USERS,
    workbookToBytes(usersWb),
    'chore(db): provision encrypted users vault',
    null,
    overrides
  );

  // 2. data/income_allocations.xlsx
  const iaWb = buildWorkbookFromSheets(
    { Incomes: [], Allocations: [], History: [] },
    SCHEMAS.income_allocations.sheets
  );
  const iaSha = await putFile(
    DB_FILES.INCOME_ALLOCATIONS,
    workbookToBytes(iaWb),
    'chore(db): provision encrypted income & allocations store',
    null,
    overrides
  );

  // 3. data/occasions.xlsx
  const occWb = buildWorkbookFromSheets(
    { Occasions: [], Expenses: [] },
    SCHEMAS.occasions.sheets
  );
  const occSha = await putFile(
    DB_FILES.OCCASIONS,
    workbookToBytes(occWb),
    'chore(db): provision encrypted occasions store',
    null,
    overrides
  );

  // 4. data/loans.xlsx
  const loansWb = buildWorkbookFromSheets(
    { Loans: [], Payments: [] },
    SCHEMAS.loans.sheets
  );
  const loansSha = await putFile(
    DB_FILES.LOANS,
    workbookToBytes(loansWb),
    'chore(db): provision encrypted loans store',
    null,
    overrides
  );

  // 5. data/chat.xlsx
  const chatWb = buildWorkbookFromSheets(
    { Messages: [] },
    SCHEMAS.chat.sheets
  );
  const chatSha = await putFile(
    DB_FILES.CHAT,
    workbookToBytes(chatWb),
    'chore(db): provision encrypted chat store',
    null,
    overrides
  );

  state.session.owner = owner;
  state.session.repo = repo;
  state.session.pat = pat;
  state.session.wdk = wdk;
  state.session.username = adminUser.username;
  state.session.displayName = adminUser.displayName;
  state.session.role = 'admin';
  state.session.currency = currency;
  state.session.emailjs = emailjs;
  state.session.isAuthenticated = true;

  state.shas.users = usersSha;
  state.shas.income_allocations = iaSha;
  state.shas.occasions = occSha;
  state.shas.loans = loansSha;
  state.shas.chat = chatSha;
  state.domain.users = [adminUser];

  notifyStateChange('provisioned');
}

export async function loadAllDomainData() {
  const wdk = state.session.wdk;
  if (!wdk) throw new Error('Workspace Data Key not unlocked in RAM.');

  state.isSyncing = true;
  notifyStateChange('sync');

  try {
    // 1. Users & Config
    const usersRes = await fetchUsersWorkbook();
    if (usersRes.exists) {
      state.shas.users = usersRes.sha;
      state.domain.users = usersRes.users;
      const cfgRow = usersRes.configRows.find((r) => r.key === 'workspace_config');
      if (cfgRow && cfgRow.ciphertext) {
        const cfg = await decryptPayload(cfgRow.ciphertext, wdk);
        if (cfg.currency) state.session.currency = cfg.currency;
        if (cfg.emailjs) state.session.emailjs = cfg.emailjs;
      }
    }

    // 2. Income & Allocations
    const iaFile = await getFile(DB_FILES.INCOME_ALLOCATIONS);
    if (iaFile.exists) {
      state.shas.income_allocations = iaFile.sha;
      const wb = bytesToWorkbook(iaFile.bytes);
      state.domain.incomes = await decryptRows(readSheetRows(wb, 'Incomes'), wdk);
      state.domain.allocations = await decryptRows(readSheetRows(wb, 'Allocations'), wdk);
      state.domain.allocationHistory = await decryptRows(readSheetRows(wb, 'History'), wdk);
    }

    // 3. Occasions
    const occFile = await getFile(DB_FILES.OCCASIONS);
    if (occFile.exists) {
      state.shas.occasions = occFile.sha;
      const wb = bytesToWorkbook(occFile.bytes);
      state.domain.occasions = await decryptRows(readSheetRows(wb, 'Occasions'), wdk);
      state.domain.occasionExpenses = await decryptRows(readSheetRows(wb, 'Expenses'), wdk);
    }

    // 4. Loans
    const loansFile = await getFile(DB_FILES.LOANS);
    if (loansFile.exists) {
      state.shas.loans = loansFile.sha;
      const wb = bytesToWorkbook(loansFile.bytes);
      state.domain.loans = await decryptRows(readSheetRows(wb, 'Loans'), wdk);
      state.domain.loanPayments = await decryptRows(readSheetRows(wb, 'Payments'), wdk);
    }

    // 5. Chat
    const chatFile = await getFile(DB_FILES.CHAT);
    if (chatFile.exists) {
      state.shas.chat = chatFile.sha;
      const wb = bytesToWorkbook(chatFile.bytes);
      state.domain.chatMessages = await decryptRows(readSheetRows(wb, 'Messages'), wdk);
    }

    // 6. Custom Modules (data/custom_*.xlsx)
    const dirFiles = await listDataDirectory();
    const customFiles = dirFiles.filter(
      (f) => f.name.startsWith('custom_') && f.name.endsWith('.xlsx')
    );
    const loadedCustom = [];
    state.shas.custom = {};

    for (const cf of customFiles) {
      const fileData = await getFile(`data/${cf.name}`);
      if (!fileData.exists) continue;
      state.shas.custom[cf.name] = fileData.sha;
      const wb = bytesToWorkbook(fileData.bytes);
      const metaRows = readSheetRows(wb, 'Meta');
      const metaRow = metaRows.find((r) => r.key === 'module_meta');
      if (!metaRow || !metaRow.ciphertext) continue;
      const meta = await decryptPayload(metaRow.ciphertext, wdk);
      const entries = await decryptRows(readSheetRows(wb, 'Entries'), wdk);
      loadedCustom.push({
        ...meta,
        fileName: cf.name,
        entries
      });
    }
    state.domain.customModules = loadedCustom;
  } finally {
    state.isSyncing = false;
    notifyStateChange('loaded');
  }
}

export async function saveUsersAndConfig(commitMsg = 'chore(users): update workspace users & config') {
  const wdk = state.session.wdk;
  const configCipher = await encryptPayload(
    {
      currency: state.session.currency,
      emailjs: state.session.emailjs
    },
    wdk
  );

  const wb = buildWorkbookFromSheets(
    {
      Users: state.domain.users,
      Config: [{ key: 'workspace_config', ciphertext: configCipher, updatedAt: nowISO() }]
    },
    SCHEMAS.users.sheets
  );

  state.shas.users = await putFile(
    DB_FILES.USERS,
    workbookToBytes(wb),
    commitMsg,
    state.shas.users
  );
  notifyStateChange('users');
}

export async function saveIncomeAllocations(commitMsg = 'feat(budget): update income & allocations') {
  const wdk = state.session.wdk;
  const wb = buildWorkbookFromSheets(
    {
      Incomes: await encryptRows(state.domain.incomes, wdk),
      Allocations: await encryptRows(state.domain.allocations, wdk),
      History: await encryptRows(state.domain.allocationHistory, wdk, (h) => ({
        cycleKey: h.cycleKey || ''
      }))
    },
    SCHEMAS.income_allocations.sheets
  );

  state.shas.income_allocations = await putFile(
    DB_FILES.INCOME_ALLOCATIONS,
    workbookToBytes(wb),
    commitMsg,
    state.shas.income_allocations
  );
  notifyStateChange('income_allocations');
}

export async function saveOccasions(commitMsg = 'feat(occasions): update occasions & expenses') {
  const wdk = state.session.wdk;
  const wb = buildWorkbookFromSheets(
    {
      Occasions: await encryptRows(state.domain.occasions, wdk),
      Expenses: await encryptRows(state.domain.occasionExpenses, wdk, (e) => ({
        occasionId: e.occasionId || ''
      }))
    },
    SCHEMAS.occasions.sheets
  );

  state.shas.occasions = await putFile(
    DB_FILES.OCCASIONS,
    workbookToBytes(wb),
    commitMsg,
    state.shas.occasions
  );
  notifyStateChange('occasions');
}

export async function saveLoans(commitMsg = 'feat(loans): update loans & installment payments') {
  const wdk = state.session.wdk;
  const wb = buildWorkbookFromSheets(
    {
      Loans: await encryptRows(state.domain.loans, wdk),
      Payments: await encryptRows(state.domain.loanPayments, wdk, (p) => ({
        loanId: p.loanId || ''
      }))
    },
    SCHEMAS.loans.sheets
  );

  state.shas.loans = await putFile(
    DB_FILES.LOANS,
    workbookToBytes(wb),
    commitMsg,
    state.shas.loans
  );
  notifyStateChange('loans');
}

export async function saveChat(commitMsg = 'feat(chat): update workspace chat') {
  const wdk = state.session.wdk;
  const wb = buildWorkbookFromSheets(
    {
      Messages: await encryptRows(state.domain.chatMessages, wdk)
    },
    SCHEMAS.chat.sheets
  );

  state.shas.chat = await putFile(
    DB_FILES.CHAT,
    workbookToBytes(wb),
    commitMsg,
    state.shas.chat
  );
  notifyStateChange('chat');
}

export async function saveCustomModule(mod, commitMsg = null) {
  const wdk = state.session.wdk;
  const metaPayload = {
    id: mod.id,
    slug: mod.slug,
    title: mod.title,
    icon: mod.icon || 'folder',
    description: mod.description || '',
    fields: mod.fields || []
  };

  const metaCipher = await encryptPayload(metaPayload, wdk);
  const wb = buildWorkbookFromSheets(
    {
      Meta: [{ key: 'module_meta', ciphertext: metaCipher, updatedAt: nowISO() }],
      Entries: await encryptRows(mod.entries || [], wdk)
    },
    SCHEMAS.custom.sheets
  );

  const fileName = mod.fileName || `custom_${mod.slug}.xlsx`;
  const newSha = await putFile(
    `data/${fileName}`,
    workbookToBytes(wb),
    commitMsg || `feat(custom): update ${mod.title}`,
    state.shas.custom[fileName] || null
  );
  state.shas.custom[fileName] = newSha;
  notifyStateChange('custom');
}

export async function removeCustomModuleFile(mod) {
  const fileName = mod.fileName || `custom_${mod.slug}.xlsx`;
  const sha = state.shas.custom[fileName];
  if (sha) {
    await deleteFile(`data/${fileName}`, sha, `chore(custom): remove ${mod.title}`);
    delete state.shas.custom[fileName];
  }
  state.domain.customModules = state.domain.customModules.filter((m) => m.slug !== mod.slug);
  notifyStateChange('custom');
}
