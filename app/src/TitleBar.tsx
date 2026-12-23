import { getCurrentWindow } from '@tauri-apps/api/window'
import { Archive, ArrowDown, ArrowUp, ChevronDown, ChevronsUpDown, RefreshCw, UserRound } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { ButtonGroup } from '@/components/ui/button-group'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import type { Account, Status } from './api'
import { t } from './text'
import { Count, MenuItems, type MenuItem } from './ui'

const WinIcon = ({ d }: { d: string }) => <svg viewBox="0 0 10 10" className="size-2.5 fill-none stroke-current" aria-hidden><path d={d} /></svg>

function WinButtons() {
  const [max, setMax] = useState(false)
  useEffect(() => {
    const w = getCurrentWindow(), sync = () => { w.isMaximized().then(setMax, () => {}) }
    sync()
    const off = w.onResized(sync)
    return () => { off.then(f => f()) }
  }, [])
  const button = (label: string, d: string, run: () => void, hover = 'hover:bg-muted') => (
    <button type="button" aria-label={label} title={label} className={cn('grid h-full w-11.5 place-items-center text-muted-foreground hover:text-foreground', hover)} onClick={run}><WinIcon d={d} /></button>
  )
  return (
    <div className="ml-1 flex h-full">
      {button(t.minimize, 'M0 5h10', () => getCurrentWindow().minimize())}
      {button(max ? t.restore : t.maximize, max ? 'M2.5 2.5v-2h7v7h-2M.5 2.5h7v7h-7z' : 'M.5.5h9v9h-9z', () => getCurrentWindow().toggleMaximize())}
      {button(t.closeWindow, 'M0 0l10 10M10 0 0 10', () => getCurrentWindow().close(), 'hover:bg-[#c42b1c] hover:text-white')}
    </div>
  )
}

export interface Bar {
  repo: string | null
  repoMenu: MenuItem[]
  busy: boolean
  /** Rỗng khi repo chưa mở xong. */
  open: { status: Status; account: Account } | null
  onFetch: () => void
  onPull: () => void
  onPush: () => void
  pushMenu: MenuItem[]
  onStash: () => void
  onAccount: () => void
}

/** Kéo cửa sổ và nhấp đôi để phóng to là việc Tauri làm qua data-tauri-drag-region. */
export function TitleBar({ repo, repoMenu, busy, open, ...on }: Bar) {
  const { status, account } = open ?? {}
  return (
    <header data-tauri-drag-region="deep" className="flex h-11 shrink-0 items-center border-b bg-sidebar pl-2">
      <fieldset disabled={busy} className="contents">
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" size="lg" className="max-w-64 text-sm font-semibold" title={repo ?? undefined} />}>
            <span className="truncate">{repo ? repo.split('/').filter(Boolean).at(-1) : t.noRepo}</span>
            <ChevronsUpDown className="text-muted-foreground" />
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-auto max-w-120 min-w-64"><MenuItems items={repoMenu} /></DropdownMenuContent>
        </DropdownMenu>
        {status && account && <>
          <span className="ml-1 max-w-64 truncate rounded-full bg-primary px-2.5 leading-5.5 font-semibold text-primary-foreground" title={t.here}>
            {status.branch ?? status.rebasing ?? t.detached}
          </span>
          <div className="ml-4 flex items-center gap-1">
            <Button variant="ghost" size="lg" title={t.fetchTitle} onClick={on.onFetch}><RefreshCw />{t.fetch}</Button>
            <Button variant="ghost" size="lg" title={t.pullTitle} onClick={on.onPull}><ArrowDown />{t.pull}{status.behind > 0 && <Count>{status.behind}</Count>}</Button>
            <ButtonGroup>
              <Button variant="ghost" size="lg" title={t.pushTitle} onClick={on.onPush}><ArrowUp />{t.push}{status.ahead > 0 && <Count>{status.ahead}</Count>}</Button>
              <DropdownMenu>
                <DropdownMenuTrigger render={<Button variant="ghost" size="lg" className="w-5 px-0" aria-label={t.morePush} title={t.morePush} disabled={!on.pushMenu.length} />}><ChevronDown className="size-3" /></DropdownMenuTrigger>
                <DropdownMenuContent className="w-auto min-w-40"><MenuItems items={on.pushMenu} /></DropdownMenuContent>
              </DropdownMenu>
            </ButtonGroup>
            <Button variant="ghost" size="lg" disabled={!status.oid || !status.files.length} title={t.stashTitle} onClick={on.onStash}><Archive />{t.stash}</Button>
          </div>
          <span className="flex-1" />
          {account.needed && (
            <Button variant="ghost" size="lg" className={cn('min-w-0 shrink font-normal', !account.username && 'bg-warn-soft text-warn')} title={t.accountTitle} onClick={on.onAccount}>
              <UserRound /><span className="truncate">{account.username ?? t.chooseAccount}</span>
            </Button>
          )}
        </>}
      </fieldset>
      <span className={cn(!open && 'flex-1')} />
      <WinButtons />
    </header>
  )
}
