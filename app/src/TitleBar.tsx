import { getCurrentWindow } from '@tauri-apps/api/window'
import { Archive, ArrowDown, ArrowUp, ChevronDown, RefreshCw } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import type { Status } from './api'
import { t } from './text'
import { Dot, MenuItems, type MenuItem } from './ui'

export type View = 'changes' | 'history' | 'stash'

const SMALL = 'gap-1.5 [&_svg]:size-3.5'
/** Vạch màu của nhánh đang đứng. Nằm đè lên và không nhận chuột, để góc trên bên phải vẫn bấm trúng nút đóng. */
const LINE = 'before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:h-0.75 before:bg-(--here)'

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
    <div className="ml-1.5 flex h-full">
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
  status: Status | null
  view: View
  onView: (v: View) => void
  onFetch: () => void
  onPull: () => void
  onPush: () => void
  pushMenu: MenuItem[]
  onStash: () => void
}

/** Kéo cửa sổ và nhấp đôi để phóng to là việc Tauri làm qua data-tauri-drag-region. */
export function TitleBar({ repo, repoMenu, busy, status, view, ...on }: Bar) {
  const tab = (v: View, label: string, count = 0) => (
    <button type="button" role="tab" aria-selected={view === v} onClick={() => on.onView(v)}
      className="flex h-6.5 items-center gap-1.75 rounded-md px-3.5 font-medium text-muted-foreground hover:text-foreground aria-selected:bg-muted aria-selected:text-foreground">
      {label}{count > 0 && <span className="text-faint tabular-nums">{count}</span>}
    </button>
  )
  /** Có bản ghi đang chờ thì nút sáng lên kèm số. */
  const sync = (label: ReactNode, title: string, icon: ReactNode, count: number, run: () => void, className = '') => (
    <Button variant="ghost" size="lg" className={cn(SMALL, count > 0 && 'text-foreground', className)} title={title} onClick={run}>
      {icon}{label}{count > 0 && <b className="font-semibold tabular-nums">{count}</b>}
    </Button>
  )
  // Cửa sổ hẹp thì hai nút này chỉ còn hình, để dành chỗ cho tên repo và tên nhánh. Hẹp nữa thì bỏ tên nhánh, vì cột trái cũng có.
  const wide = (label: string) => <span className="max-xl:sr-only">{label}</span>
  return (
    <header data-tauri-drag-region="deep" className={cn('relative grid h-12 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-x-4 border-b bg-sidebar pl-1.5', status && LINE)}>
      <fieldset disabled={busy} className="flex min-w-0 items-center">
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" size="lg" className="max-w-64 text-sm font-semibold text-foreground max-xl:max-w-40 max-[60rem]:shrink" title={repo ?? undefined} />}>
            <span className="truncate">{repo ? repo.split('/').filter(Boolean).at(-1) : t.noRepo}</span>
            <ChevronDown className="size-3.5 text-faint" />
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-auto max-w-120 min-w-64"><MenuItems items={repoMenu} /></DropdownMenuContent>
        </DropdownMenu>
        {status && (
          <span className="ml-1.5 flex max-w-64 min-w-0 items-center gap-1.75 font-medium text-muted-foreground max-[60rem]:hidden" title={t.here}>
            <Dot color="var(--here)" /><span className="truncate">{status.branch ?? status.rebasing ?? t.detached}</span>
          </span>
        )}
      </fieldset>
      <fieldset disabled={busy}>
        {status && <div role="tablist" className="flex rounded-lg border bg-background p-0.5">{tab('changes', t.changes, status.files.length)}{tab('history', t.history)}</div>}
      </fieldset>
      <div className="flex h-full items-center justify-self-end">
        {status && (
          <fieldset disabled={busy} className="flex items-center">
            {sync(wide(t.fetch), t.fetchTitle, <RefreshCw />, 0, on.onFetch)}
            {sync(t.pull, t.pullTitle, <ArrowDown />, status.behind, on.onPull)}
            {sync(t.push, t.pushTitle, <ArrowUp />, status.ahead, on.onPush, 'pr-1')}
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="ghost" size="lg" className="w-5 px-0" aria-label={t.morePush} title={t.morePush} disabled={!on.pushMenu.length} />}><ChevronDown className="size-3" /></DropdownMenuTrigger>
              <DropdownMenuContent className="w-auto min-w-40"><MenuItems items={on.pushMenu} /></DropdownMenuContent>
            </DropdownMenu>
            <Button variant="ghost" size="lg" className={SMALL} disabled={!status.oid || !status.files.length} title={t.stashTitle} onClick={on.onStash}><Archive />{wide(t.stash)}</Button>
          </fieldset>
        )}
        <WinButtons />
      </div>
    </header>
  )
}
