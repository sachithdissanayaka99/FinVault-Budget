export const DB_FILES = {
  USERS: 'data/users.xlsx',
  INCOME_ALLOCATIONS: 'data/income_allocations.xlsx',
  OCCASIONS: 'data/occasions.xlsx',
  LOANS: 'data/loans.xlsx',
  CHAT: 'data/chat.xlsx'
};

export const SCHEMAS = {
  users: {
    path: DB_FILES.USERS,
    sheets: {
      Users: [
        'id',
        'username',
        'displayName',
        'role',
        'status',
        'salt',
        'wrappedWdk',
        'wrappedPat',
        'createdAt'
      ],
      Config: ['key', 'ciphertext', 'updatedAt']
    }
  },
  income_allocations: {
    path: DB_FILES.INCOME_ALLOCATIONS,
    sheets: {
      Incomes: ['id', 'ciphertext', 'updatedAt'],
      Allocations: ['id', 'ciphertext', 'updatedAt'],
      History: ['id', 'cycleKey', 'ciphertext', 'updatedAt']
    }
  },
  occasions: {
    path: DB_FILES.OCCASIONS,
    sheets: {
      Occasions: ['id', 'ciphertext', 'updatedAt'],
      Expenses: ['id', 'occasionId', 'ciphertext', 'updatedAt']
    }
  },
  loans: {
    path: DB_FILES.LOANS,
    sheets: {
      Loans: ['id', 'ciphertext', 'updatedAt'],
      Payments: ['id', 'loanId', 'ciphertext', 'updatedAt']
    }
  },
  chat: {
    path: DB_FILES.CHAT,
    sheets: {
      Messages: ['id', 'ciphertext', 'updatedAt']
    }
  },
  custom: {
    sheets: {
      Meta: ['key', 'ciphertext', 'updatedAt'],
      Entries: ['id', 'ciphertext', 'updatedAt']
    }
  }
};
