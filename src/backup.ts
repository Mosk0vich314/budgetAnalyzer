import {
  getAccounts,
  getCategories,
  getSettings,
  getTransactions,
  replaceAll,
} from './db'
import { deriveCategories } from './migrate'
import type {
  Account,
  AppSettings,
  BackupFile,
  Category,
  Transaction,
} from './types'

// v2: backups include `categories`. v3: backups include `settings`. v4:
// settings carry baseCurrency + rates, transactions may carry transferId.
// v5: categories carry per-account `budgets`, transactions may carry the
// originally entered foreign amount, settings carry `activeAccountId`.
// v6: transactions may carry `adjustment` (balance corrections).
// v7: settings carry `lastReviewedPeriod` (the month-in-review prompt).
// Older files import cleanly — missing categories are derived, missing
// settings fields default.
const BACKUP_VERSION = 7

/** Build the backup object from current DB contents and trigger a download. */
export async function exportBackup(): Promise<void> {
  const [accounts, transactions, categories, settings] = await Promise.all([
    getAccounts(),
    getTransactions(),
    getCategories(),
    getSettings(),
  ])
  const data: BackupFile = {
    app: 'budget-analyzer',
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    accounts,
    transactions,
    categories,
    settings,
  }
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: 'application/json',
  })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `budget-backup-${new Date().toISOString().slice(0, 10)}.json`
  a.click()
  URL.revokeObjectURL(url)
}

/** Validate and restore a backup file, replacing all existing data. */
export async function importBackup(file: File): Promise<void> {
  const text = await file.text()
  const parsed = JSON.parse(text) as Partial<BackupFile>
  if (parsed.app !== 'budget-analyzer') {
    throw new Error('Not a Budget Analyzer backup file.')
  }
  if (!Array.isArray(parsed.accounts) || !Array.isArray(parsed.transactions)) {
    throw new Error('Backup file is missing accounts or transactions.')
  }

  const accounts = parsed.accounts as Account[]
  let transactions = parsed.transactions as Transaction[]
  let categories = (parsed.categories as Category[] | undefined) ?? []
  const activeAccountId = parsed.settings?.activeAccountId ?? null
  const settings: AppSettings = {
    monthStartDay: parsed.settings?.monthStartDay ?? 1,
    baseCurrency: parsed.settings?.baseCurrency ?? 'EUR',
    rates: parsed.settings?.rates ?? {},
    ratesUpdatedAt: parsed.settings?.ratesUpdatedAt,
    lastReviewedPeriod: parsed.settings?.lastReviewedPeriod,
    // Only restore the scope if that account came along with the backup.
    activeAccountId: accounts.some((a) => a.id === activeAccountId)
      ? activeAccountId
      : null,
  }

  // Pre-v2 backups have no categories — derive them from legacy strings.
  if (categories.length === 0 && transactions.some((t) => !t.categoryId)) {
    const derived = deriveCategories(transactions)
    categories = derived.categories
    transactions = derived.transactions
  }

  await replaceAll({
    app: 'budget-analyzer',
    version: parsed.version ?? BACKUP_VERSION,
    exportedAt: parsed.exportedAt ?? new Date().toISOString(),
    accounts,
    transactions,
    categories,
    settings,
  })
}
