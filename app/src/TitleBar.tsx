import { Menubar } from '@base-ui/react/menubar'
import { getCurrentWindow } from '@tauri-apps/api/window'
import {
  ChevronDown, CircleArrowDown, CircleArrowUp, CircleFadingArrowUp, CirclePlus, Cloud, Download, FolderOpen, GitBranch, GitMerge, Globe, Monitor, Plus, RotateCw,
  Settings, SquareTerminal, Tag, Workflow, X,
} from 'lucide-react'
import { useEffect, useState, type ComponentProps, type MouseEvent, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import type { Status } from './api'
import { t } from './text'
import { AppLogo, folder, MenuItems, useKeys, type MenuItem } from './ui'

export type View = 'changes' | 'history' | 'search' | 'stash'
/** Các trang của New tab. */
export type Page = 'local' | 'remote' | 'clone' | 'add' | 'create'
export type Theme = 'system' | 'light' | 'dark'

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
    <div className="ml-auto flex h-full shrink-0">
      {button(t.minimize, 'M0 5h10', () => getCurrentWindow().minimize())}
      {button(max ? t.restore : t.maximize, max ? 'M2.5 2.5v-2h7v7h-2M.5 2.5h7v7h-7z' : 'M.5.5h9v9h-9z', () => getCurrentWindow().toggleMaximize())}
      {button(t.closeWindow, 'M0 0l10 10M10 0 0 10', () => getCurrentWindow().close(), 'hover:bg-[#e11d48] hover:text-white')}
    </div>
  )
}

export interface Bar {
  /** Các kho đang mở tab. */
  repos: string[]
  repo: string | null
  /** New tab đang mở; không có kho nào mở thì luôn có. */
  blank: boolean
  /** Thanh menu: tên và các mục. */
  menus: [string, MenuItem[]][]
  addMenu: MenuItem[]
  mergeMenu: MenuItem[]
  settingsMenu: MenuItem[]
  /** Bản đang chạy. */
  version: string
  /** Bản mới của app, không có thì `null`. */
  newer: string | null
  onUpdate: () => void
  busy: boolean
  /** Rỗng khi repo chưa mở xong. */
  status: Status | null
  onSelectRepo: (path: string) => void
  onCloseTab: (path: string) => void
  onTabMenu: (e: MouseEvent, path: string) => void
  onNewTab: () => void
  onCloseNewTab: () => void
  page: Page
  onPage: (page: Page) => void
  onCommit: () => void
  onFetch: () => void
  onPull: () => void
  onPush: () => void
  onStash: () => void
  onDiscard: () => void
  onNewBranch: () => void
  onNewTag: () => void
  onFlow: () => void
  onOpenFolder: () => void
  onOpenTerminal: () => void
  onOpenRemote: () => void
}

/** Nút thanh công cụ kiểu Sourcetree: biểu tượng ở trên, chữ ở dưới, huy hiệu số khi cần chú ý. */
function ToolBtn({ icon, label, count = 0, className, ...props }: { icon: ReactNode; label: string; count?: number } & ComponentProps<'button'>) {
  return (
    <button type="button" {...props}
      className={cn('flex h-full min-w-13.5 flex-col items-center justify-center gap-1.5 px-1.5 text-[12px] text-muted-foreground hover:bg-hover hover:text-foreground disabled:pointer-events-none disabled:opacity-40 data-popup-open:bg-hover', className)}>
      <span className={cn('relative [&_svg]:size-5.5 [&_svg]:stroke-[1.4]', count > 0 && 'text-primary')}>
        {icon}
        {count > 0 && <b className="absolute -top-1 -right-3.5 min-w-4.5 rounded-full bg-primary px-1 text-center text-[10px] leading-3.75 font-semibold text-primary-foreground tabular-nums">{count}</b>}
      </span>
      <span className="whitespace-nowrap">{label}</span>
    </button>
  )
}

/** Các tab của New tab, `null` là vạch ngăn. */
const PAGES = [
  ['local', 'local', <Monitor />], ['remote', 'remoteTab', <Cloud />], null, ['clone', 'clone', <Download />], ['add', 'add', <FolderOpen />], ['create', 'create', <Plus />],
] as const

/** Khoảng hở giữa các nhóm nút, cửa sổ hẹp thì bỏ. */
const Gap = () => <span className="w-5 shrink max-lg:w-0" aria-hidden />

/** `keys`: phím tắt để mở. */
function ToolMenu({ items, align, keys, ...props }: { items: MenuItem[]; align?: 'end'; keys: string } & ComponentProps<typeof ToolBtn>) {
  const [open, setOpen] = useState(false)
  useKeys([{ label: props.label, keys, disabled: !items.length, run: () => setOpen(true) }])
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger render={<ToolBtn disabled={!items.length} {...props} />} />
      <DropdownMenuContent className="w-auto max-w-80 min-w-52" align={align}><MenuItems items={items} /></DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Hộp có ba chấm tròn, biểu tượng Stash của Sourcetree. */
export const StashIcon = (props: ComponentProps<'svg'>) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden {...props}>
    <rect x="3" y="3.5" width="18" height="17" rx="1" /><circle cx="12" cy="8.5" r="2.2" /><circle cx="7.8" cy="15" r="2.2" /><circle cx="16.2" cy="15" r="2.2" />
  </svg>
)

function Tab({ name, title, current, onSelect, onClose, onMenu }: {
  name: string; title: string; current: boolean; onSelect: () => void; onClose?: () => void; onMenu?: (e: MouseEvent) => void
}) {
  return (
    <div className={cn('group flex h-full max-w-56 min-w-24 items-center border border-b-0 pr-0.5 text-[13px]', current ? 'bg-background' : 'bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground')}
      // Chặn kiểu cuộn bằng chuột giữa của trình duyệt.
      onMouseDown={e => { if (e.button === 1) e.preventDefault() }}
      onAuxClick={e => { if (e.button === 1) onClose?.() }}
      onContextMenu={onMenu}>
      <button type="button" title={title} className="h-full min-w-0 flex-1 truncate pr-4 pl-2.5 text-left" onClick={onSelect}>{name}</button>
      {onClose && (
        <button type="button" aria-label={t.closeTab(name)} title={t.closeTab(name)} onClick={onClose}
          className={cn('grid size-5 shrink-0 place-items-center hover:bg-accent', !current && 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100')}>
          <X className="size-4 stroke-[1.5]" aria-hidden />
        </button>
      )}
    </div>
  )
}

const TAB_BUTTON = 'grid h-full shrink-0 place-items-center text-muted-foreground outline-none hover:bg-hover hover:text-foreground focus-visible:bg-hover'

/** Bố cục của Sourcetree: thanh menu, hàng tab, thanh công cụ. */
export function TitleBar(p: Bar) {
  const { repo, status, busy } = p
  const [adding, setAdding] = useState(false)
  return (
    <header className="shrink-0 bg-sidebar">
      <div data-tauri-drag-region="deep" className="flex h-7.5 items-center">
        <AppLogo className="mx-2.5 size-4.5" />
        <fieldset disabled={busy} className="h-full">
          <Menubar className="flex h-full">
            {p.menus.map(([name, items]) => (
              <DropdownMenu key={name}>
                <DropdownMenuTrigger className="h-full px-2 text-muted-foreground outline-none hover:bg-hover hover:text-foreground focus-visible:bg-hover data-popup-open:bg-muted data-popup-open:text-foreground">{name}</DropdownMenuTrigger>
                <DropdownMenuContent className="w-auto min-w-56" sideOffset={0}><MenuItems items={items} /></DropdownMenuContent>
              </DropdownMenu>
            ))}
          </Menubar>
        </fieldset>
        {p.version && <span className="ml-2 text-[11px] text-muted-foreground">v{p.version}</span>}
        <div className="ml-auto flex h-full items-center">
          {p.newer && <Button size="sm" className="mr-2" disabled={busy} onClick={p.onUpdate}>{t.update(p.newer)}</Button>}
          <WinButtons />
        </div>
      </div>

      <div data-tauri-drag-region="deep" className="flex h-6.5 border-b pr-10 pl-2.5">
        <fieldset disabled={busy} className="-mb-px flex min-w-0 gap-0.75 overflow-x-auto overflow-y-hidden [&::-webkit-scrollbar]:hidden">
          {p.repos.map(path => (
            <Tab key={path} name={folder(path)} title={path} current={path === repo} onSelect={() => { if (path !== repo) p.onSelectRepo(path) }}
              onClose={() => p.onCloseTab(path)} onMenu={e => p.onTabMenu(e, path)} />
          ))}
          {(p.blank || !repo) && <Tab name={t.newTab} title={t.newTab} current={!repo} onSelect={p.onNewTab} onClose={p.repos.length ? p.onCloseNewTab : undefined} />}
          <button type="button" aria-label={t.openTab} title={t.openTab} className={cn(TAB_BUTTON, 'w-7')} onClick={p.onNewTab}><Plus className="size-4.5" aria-hidden /></button>
          <DropdownMenu open={adding} onOpenChange={setAdding}>
            <DropdownMenuTrigger aria-label={t.repoList} title={t.repoList} className={cn(TAB_BUTTON, 'w-6')}><ChevronDown className="size-3.5" aria-hidden /></DropdownMenuTrigger>
            {/* Chuột phải vào một kho thì menu của kho đó thay chỗ menu này. */}
            <DropdownMenuContent className="w-auto min-w-52" onContextMenuCapture={() => setAdding(false)}><MenuItems items={p.addMenu} /></DropdownMenuContent>
          </DropdownMenu>
        </fieldset>
      </div>

      <div className="flex h-15 justify-between border-b bg-background px-1">
        <fieldset disabled={busy} className="flex min-w-0">
          {status && <>
            <ToolBtn icon={<CirclePlus />} label={t.commitNav} count={status.files.length} onClick={p.onCommit} />
            <Gap />
            <ToolBtn icon={<CircleArrowDown />} label={t.pull} count={status.behind} onClick={p.onPull} />
            <ToolBtn icon={<CircleArrowUp />} label={t.push} count={status.ahead} disabled={!status.oid} onClick={p.onPush} />
            <ToolBtn icon={<CircleFadingArrowUp className="rotate-180" />} label={t.fetch} onClick={p.onFetch} />
            <Gap />
            <ToolBtn icon={<GitBranch />} label={t.newBranch} disabled={!status.oid} onClick={p.onNewBranch} />
            <ToolMenu icon={<GitMerge />} label={t.mergeBtn} items={p.mergeMenu} keys="Shift+Ctrl+M" />
            <Gap />
            <ToolBtn icon={<StashIcon />} label={t.stash} disabled={!status.oid || !status.files.length} onClick={p.onStash} />
            <Gap />
            <ToolBtn icon={<RotateCw />} label={t.discardRun} disabled={!status.files.some(f => !f.conflict && !f.nested && f.worktree !== ' ')} onClick={p.onDiscard} />
            <ToolBtn icon={<Tag />} label={t.newTag} disabled={!status.oid} onClick={p.onNewTag} />
            <ToolBtn icon={<Workflow />} label={t.flow} disabled={!status.oid} onClick={p.onFlow} />
          </>}
          {!repo && (
            <div role="tablist" className="-ml-1 flex">
              {PAGES.map(at => at ? (
                <ToolBtn key={at[0]} role="tab" aria-selected={p.page === at[0]} icon={at[2]} label={t[at[1]]} onClick={() => p.onPage(at[0])}
                  className={cn('w-17.5 border-y-2 border-transparent', p.page === at[0] && 'border-b-primary text-primary hover:text-primary')} />
              ) : <span key="gap" className="mx-8.5 h-10.5 self-center border-l" aria-hidden />)}
            </div>
          )}
        </fieldset>
        {status && (
          <div className="flex shrink-0">
            <ToolBtn icon={<Globe />} label={t.openRemote} onClick={p.onOpenRemote} />
            <ToolBtn icon={<SquareTerminal />} label={t.openTerminal} onClick={p.onOpenTerminal} />
            <ToolBtn icon={<FolderOpen />} label={t.openFolder} onClick={p.onOpenFolder} />
            <ToolMenu icon={<Settings />} label={t.settings} items={p.settingsMenu} align="end" keys="Ctrl+," />
          </div>
        )}
      </div>
    </header>
  )
}
