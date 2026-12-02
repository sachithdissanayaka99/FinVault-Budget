// RAM-only application state (never persists WDK, PAT, or decrypted records to disk)

const initialDomain = () => ({
  users: [],
  incomes: [],
  allocations: [],
  allocationHistory: [],
  occasions: [],
  occasionExpenses: [],
  loans: [],
  loanPayments: [],
  chatMessages: [],
  customModules: [] // [{ id, slug, fileName, title, icon, description, fields, entries }]
});

export const state = {
  session: {
    isAuthenticated: false,
    role: 'member', // 'admin' | 'member'
    username: '',
    displayName: '',
    owner: '',
    repo: '',
    branch: 'main',
    pat: '',
    wdk: null, // CryptoKey (AES-256-GCM) held strictly in RAM
    currency: 'LKR',
    emailjs: {
      serviceId: '',
      templateId: '',
      publicKey: ''
    }
  },
  shas: {
    users: null,
    income_allocations: null,
    occasions: null,
    loans: null,
    chat: null,
    custom: {} // { [fileName]: sha }
  },
  domain: initialDomain(),
  activeView: 'auth',
  activeCustomSlug: null,
  isSyncing: false
};

const listeners = new Set();

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function notifyStateChange(topic = 'all') {
  listeners.forEach((fn) => {
    try {
      fn(state, topic);
    } catch (err) {
      console.error('State subscriber error:', err);
    }
  });
}

export function resetState() {
  state.session = {
    isAuthenticated: false,
    role: 'member',
    username: '',
    displayName: '',
    owner: state.session.owner,
    repo: state.session.repo,
    branch: 'main',
    pat: '',
    wdk: null,
    currency: 'LKR',
    emailjs: { serviceId: '', templateId: '', publicKey: '' }
  };
  state.shas = {
    users: null,
    income_allocations: null,
    occasions: null,
    loans: null,
    chat: null,
    custom: {}
  };
  state.domain = initialDomain();
  state.activeView = 'auth';
  state.activeCustomSlug = null;
  state.isSyncing = false;
  notifyStateChange('reset');
}
