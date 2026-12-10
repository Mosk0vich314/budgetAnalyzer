import { useState } from 'react'
import type { ComponentType } from 'react'
import { Dashboard } from './components/Dashboard'
import { Accounts } from './components/Accounts'
import { Transactions } from './components/Transactions'
import { Budgets } from './components/Budgets'
import { Trends } from './components/Trends'
import { Settings } from './components/Settings'
import { AccountSwitcher } from './components/AccountSwitcher'
import {
  HomeIcon,
  WalletIcon,
  ActivityIcon,
  TargetIcon,
  TrendIcon,
} from './components/icons'
import { useStore } from './store'

type Tab =
  | 'dashboard'
  | 'accounts'
  | 'transactions'
  | 'budgets'
  | 'trends'
  | 'settings'

// Five tabs at most: Settings (currency and backup) is opened from Accounts,
// and the tab bar keeps Accounts lit while it is open.
const TABS: { id: Tab; label: string; Icon: ComponentType<{ size?: number }> }[] = [
  { id: 'dashboard', label: 'Overview', Icon: HomeIcon },
  { id: 'accounts', label: 'Accounts', Icon: WalletIcon },
  { id: 'transactions', label: 'Activity', Icon: ActivityIcon },
  { id: 'budgets', label: 'Budgets', Icon: TargetIcon },
  { id: 'trends', label: 'Trends', Icon: TrendIcon },
]

/** Tabs that show one account at a time and so carry the scope switcher. */
const SCOPED_TABS: Tab[] = ['dashboard', 'transactions', 'budgets', 'trends']

export function App() {
  const [tab, setTabState] = useState<Tab>('dashboard')
  // First run: Overview's "Add your first account" lands on Accounts with
  // the form already open.
  const [addingAccount, setAddingAccount] = useState(false)
  const setTab = (next: Tab, adding = false) => {
    setAddingAccount(adding)
    setTabState(next)
  }
  const { loading, accounts } = useStore()

  // Accounts and Settings manage everything at once, so they show no switcher.
  const showScope = !loading && accounts.length > 0 && SCOPED_TABS.includes(tab)

  return (
    <div className="app">
      {showScope && (
        <header className="scope-bar">
          <AccountSwitcher />
        </header>
      )}

      <main className={showScope ? 'content with-scope' : 'content'}>
        {loading ? (
          <p className="muted">Loading…</p>
        ) : (
          <>
            {tab === 'dashboard' && (
              <Dashboard
                onAddAccount={() => setTab('accounts', true)}
                onRestore={() => setTab('settings')}
              />
            )}
            {tab === 'accounts' && (
              <Accounts
                onOpenSettings={() => setTab('settings')}
                startAdding={addingAccount}
              />
            )}
            {tab === 'transactions' && <Transactions />}
            {tab === 'budgets' && <Budgets />}
            {tab === 'trends' && <Trends />}
            {tab === 'settings' && (
              <Settings onBack={() => setTab('accounts')} />
            )}
          </>
        )}
      </main>

      <nav className="tabbar">
        {TABS.map(({ id, label, Icon }) => {
          const active = id === (tab === 'settings' ? 'accounts' : tab)
          return (
          <button
            key={id}
            className={active ? 'tab active' : 'tab'}
            aria-current={active ? 'page' : undefined}
            onClick={() => setTab(id)}
          >
            <Icon size={21} />
            <span className="tab-label">{label}</span>
          </button>
          )
        })}
      </nav>
    </div>
  )
}
