import { getCurrentWindow } from '@tauri-apps/api/window'
import {
  Archive, ArrowDown, ArrowUp, ChevronDown, FolderGit2, FolderOpen, GitBranch, GitMerge, Languages,
  Monitor, Moon, PenLine, Plus, RefreshCw, SquareTerminal, Sun, Tag,
} from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import type { Status } from './api'
import { t } from './text'
import { AppLogo, Dot, MenuItems, type MenuItem } from './ui'

export type View = 'changes' | 'history' | 'stash'
export type Theme = 'system' | 'light' | 'dark'

const folder = (path: string) => path.split('/').filter(Boolean).at(-1) ?? path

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
    <button type="button" aria-label={label} title={label} className={cn('grid h-full w-11.5 place-items-center text-muted-foreground transition-colors hover:text-foreground', hover)} onClick={run}><WinIcon d={d} /></button>
  )
  return (
    <div className="ml-1 flex h-full">
      {button(t.minimize, 'M0 5h10', () => getCurrentWindow().minimize())}
      {button(max ? t.restore : t.maximize, max ? 'M2.5 2.5v-2h7v7h-2M.5 2.5h7v7h-7z' : 'M.5.5h9v9h-9z', () => getCurrentWindow().toggleMaximize())}
      {button(t.closeWindow, 'M0 0l10 10M10 0 0 10', () => getCurrentWindow().close(), 'hover:bg-[#e11d48] hover:text-white')}
    </div>
  )
}

export interface Bar {
  repos: string[]
  repo: string | null
  repoMenu: MenuItem[]
  addMenu: MenuItem[]
  branchMenu: MenuItem[]
  mergeMenu: MenuItem[]
  pushMenu: MenuItem[]
  theme: Theme
  themeMenu: MenuItem[]
  langMenu: MenuItem[]
  busy: boolean
  /** Rỗng khi repo chưa mở xong. */
  status: Status | null
  view: View
  onView: (v: View) => void
  onSelectRepo: (path: string) => void
  onFetch: () => void
  onPull: () => void
  onPush: () => void
  onStash: () => void
  onNewBranch: () => void
  onNewTag: () => void
  onOpenFolder: () => void
  onOpenTerminal: () => void
}

const THEME_ICON: Record<Theme, ReactNode> = {
  system: <Monitor className="size-3.75" aria-hidden />,
  light: <Sun className="size-3.75" aria-hidden />,
  dark: <Moon className="size-3.75" aria-hidden />,
}

/** Nút thanh công cụ kiểu Sourcetree: biểu tượng ở trên, chữ rõ ở dưới, có huy hiệu số khi cần chú ý. */
function ToolBtn({ icon, label, title, count = 0, active, highlight, disabled, onClick }: {
  icon: ReactNode; label: string; title?: string; count?: number; active?: boolean; highlight?: boolean; disabled?: boolean; onClick: () => void
}) {
  return (
    <button type="button" title={title} disabled={disabled} onClick={onClick}
      className={cn(
        'relative flex h-12.5 min-w-16 flex-col items-center justify-center gap-0.75 rounded-lg px-2.5 text-[11.5px] font-medium transition-colors disabled:pointer-events-none disabled:opacity-40',
        active ? 'bg-selected text-foreground' : highlight ? 'text-foreground hover:bg-hover' : 'text-muted-foreground hover:bg-hover hover:text-foreground',
      )}>
      <span className="relative grid size-5 place-items-center [&_svg]:size-4.25">
        {icon}
        {count > 0 && (
          <b className="absolute -top-1.5 -right-3.5 min-w-4 rounded-full bg-primary px-1 text-center text-[10px] leading-3.75 font-semibold text-primary-foreground tabular-nums shadow-2xs">
            {count}
          </b>
        )}
      </span>
      <span className="whitespace-nowrap">{label}</span>
    </button>
  )
}

/** Giao diện 2 hàng chuẩn Sourcetree: hàng 1 là tab dự án, hàng 2 là thanh công cụ biểu tượng + chữ. */
export function TitleBar(p: Bar) {
  const { repos, repo, status, busy } = p
  const branchLabel = status ? (status.branch ?? status.rebasing ?? t.detached) : null
  const ordered = repo ? [repo, ...repos.filter(r => r !== repo)] : repos
  return (
    <header className={cn('relative shrink-0 bg-sidebar', status && LINE)}>
      {/* Hàng 1: Logo TreeMine + Tab dự án kiểu Sourcetree + nút giao diện, ngôn ngữ, cửa sổ */}
      <div data-tauri-drag-region="deep" className="flex h-10 items-end justify-between gap-2 border-b pl-2.5">
        <fieldset disabled={busy} className="flex min-w-0 items-end gap-1 overflow-x-auto overflow-y-hidden pt-1.5 [&::-webkit-scrollbar]:hidden">
          <AppLogo className="mr-1.5 mb-1.75 size-5.5" />
          {ordered.length === 0 ? (
            <DropdownMenu>
              <DropdownMenuTrigger render={
                <Button variant="ghost" size="sm" className="mb-1 h-7.5 gap-1.5 rounded-lg px-2.5 text-[12.5px] font-semibold text-foreground" />
              }>
                <FolderGit2 className="size-3.5 text-primary" aria-hidden />
                <span>{t.noRepo}</span>
                <ChevronDown className="size-3 text-faint" aria-hidden />
              </DropdownMenuTrigger>
              <DropdownMenuContent className="w-auto max-w-120 min-w-64"><MenuItems items={p.repoMenu} /></DropdownMenuContent>
            </DropdownMenu>
          ) : (
            ordered.map(path => {
              const isCurrent = path === repo
              const name = folder(path)
              if (isCurrent) {
                return (
                  <DropdownMenu key={path}>
                    <DropdownMenuTrigger render={
                      <button type="button" title={path}
                        className="relative -mb-px flex h-8.5 max-w-56 items-center gap-1.75 rounded-t-lg border border-b-transparent bg-background px-3 text-[12.5px] font-semibold text-foreground shadow-2xs">
                        <FolderGit2 className="size-3.5 shrink-0 text-primary" aria-hidden />
                        <span className="truncate">{name}</span>
                        <ChevronDown className="size-3 shrink-0 text-faint" aria-hidden />
                      </button>
                    } />
                    <DropdownMenuContent className="w-auto max-w-120 min-w-64"><MenuItems items={p.repoMenu} /></DropdownMenuContent>
                  </DropdownMenu>
                )
              }
              return (
                <button key={path} type="button" title={path} onClick={() => p.onSelectRepo(path)}
                  className="mb-0.5 flex h-7.5 max-w-44 items-center gap-1.5 rounded-t-lg px-2.5 text-[12px] font-medium text-muted-foreground transition-colors hover:bg-hover hover:text-foreground">
                  <FolderGit2 className="size-3.25 shrink-0 text-faint" aria-hidden />
                  <span className="truncate">{name}</span>
                </button>
              )
            })
          )}
          <DropdownMenu>
            <DropdownMenuTrigger render={
              <Button variant="ghost" size="icon-sm" className="mb-1 size-7 rounded-md text-muted-foreground hover:text-foreground" aria-label={t.addRepo} title={t.addRepo} />
            }>
              <Plus className="size-3.5" aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-auto min-w-52"><MenuItems items={p.addMenu} /></DropdownMenuContent>
          </DropdownMenu>
        </fieldset>

        <div className="flex h-full shrink-0 items-center">
          <div className="flex items-center gap-0.5">
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" className="size-7.5 rounded-md text-muted-foreground hover:text-foreground" aria-label={t.theme} title={t.theme} />}>
                {THEME_ICON[p.theme]}
              </DropdownMenuTrigger>
              <DropdownMenuContent className="w-auto min-w-40" align="end"><MenuItems items={p.themeMenu} /></DropdownMenuContent>
            </DropdownMenu>
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" className="size-7.5 rounded-md text-muted-foreground hover:text-foreground" aria-label={t.language} title={t.language} />}>
                <Languages className="size-3.5" aria-hidden />
              </DropdownMenuTrigger>
              <DropdownMenuContent className="w-auto min-w-36" align="end"><MenuItems items={p.langMenu} /></DropdownMenuContent>
            </DropdownMenu>
          </div>
          <WinButtons />
        </div>
      </div>

      {/* Hàng 2: Thanh công cụ đặc trưng của Sourcetree */}
      {status && (
        <fieldset disabled={busy} className="flex h-15 items-center gap-1 border-b bg-background px-2.5">
          <ToolBtn icon={<PenLine className={p.view === 'changes' ? 'text-primary' : ''} />} label={t.commitNav} count={status.files.length} active={p.view === 'changes'} onClick={() => p.onView('changes')} />
          <ToolBtn icon={<ArrowDown className={status.behind > 0 ? 'text-primary' : ''} />} label={t.pull} title={t.pullTitle} count={status.behind} highlight={status.behind > 0} onClick={p.onPull} />
          <div className="flex items-center">
            <ToolBtn icon={<ArrowUp className={status.ahead > 0 ? 'text-primary' : ''} />} label={t.push} title={t.pushTitle} count={status.ahead} highlight={status.ahead > 0} onClick={p.onPush} />
            <DropdownMenu>
              <DropdownMenuTrigger render={
                <button type="button" aria-label={t.morePush} title={t.morePush} disabled={!p.pushMenu.length}
                  className="-ml-1 grid h-12.5 w-5 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-hover hover:text-foreground disabled:pointer-events-none disabled:opacity-35">
                  <ChevronDown className="size-3.25" aria-hidden />
                </button>
              } />
              <DropdownMenuContent className="w-auto min-w-40"><MenuItems items={p.pushMenu} /></DropdownMenuContent>
            </DropdownMenu>
          </div>
          <ToolBtn icon={<RefreshCw />} label={t.fetch} title={t.fetchTitle} onClick={p.onFetch} />

          <div className="mx-1.5 h-8 w-px bg-border" aria-hidden />

          <ToolBtn icon={<GitBranch />} label={t.newBranch} disabled={!status.oid} onClick={p.onNewBranch} />
          <DropdownMenu>
            <DropdownMenuTrigger render={
              <button type="button" title={status.branch ? t.mergeTitle(status.branch) : t.mergeBtn} disabled={!p.mergeMenu.length}
                className="relative flex h-12.5 min-w-15 flex-col items-center justify-center gap-0.75 rounded-lg px-2.5 text-[11.5px] font-medium text-muted-foreground transition-colors hover:bg-hover hover:text-foreground disabled:pointer-events-none disabled:opacity-40">
                <span className="relative grid size-5 place-items-center [&_svg]:size-4.25"><GitMerge aria-hidden /></span>
                <span className="whitespace-nowrap">{t.mergeBtn}</span>
              </button>
            } />
            <DropdownMenuContent className="w-auto max-w-80 min-w-52"><MenuItems items={p.mergeMenu} /></DropdownMenuContent>
          </DropdownMenu>
          <ToolBtn icon={<Archive />} label={t.stash} title={t.stashTitle} disabled={!status.oid || !status.files.length} onClick={p.onStash} />
          <ToolBtn icon={<Tag />} label={t.newTag} disabled={!status.oid} onClick={p.onNewTag} />

          <div className="mx-1.5 h-8 w-px bg-border max-lg:hidden" aria-hidden />

          <div className="flex items-center gap-0.5 max-lg:hidden">
            <ToolBtn icon={<FolderOpen />} label={t.openFolder} title={t.openFolderTitle} onClick={p.onOpenFolder} />
            <ToolBtn icon={<SquareTerminal />} label={t.openTerminal} title={t.openTerminalTitle} onClick={p.onOpenTerminal} />
          </div>

          <div className="ml-auto flex min-w-0 items-center">
            {branchLabel && (p.branchMenu.length > 0 ? (
              <DropdownMenu>
                <DropdownMenuTrigger render={
                  <Button variant="outline" size="sm" title={t.here}
                    className="h-8 max-w-56 gap-2 rounded-lg px-3 text-[12.5px] font-semibold text-foreground" />
                }>
                  <Dot color="var(--here)" /><span className="truncate">{branchLabel}</span><ChevronDown className="size-3.5 shrink-0 text-faint" aria-hidden />
                </DropdownMenuTrigger>
                <DropdownMenuContent className="w-auto max-w-80 min-w-52" align="end"><MenuItems items={p.branchMenu} /></DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <span className="flex h-8 max-w-56 items-center gap-2 rounded-lg border bg-surface-2 px-3 text-[12.5px] font-semibold text-foreground" title={t.here}>
                <Dot color="var(--here)" /><span className="truncate">{branchLabel}</span>
              </span>
            ))}
          </div>
        </fieldset>
      )}
    </header>
  )
}
