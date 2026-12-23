import { Archive, ArrowRightLeft, ChevronRight, Ellipsis, FileDiff, History as HistoryIcon, Tag as TagIcon, UserRound } from 'lucide-react'
import { useState, type MouseEvent, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { cn } from '@/lib/utils'
import type { Account, Branch, Stash, Status, Tag } from './api'
import { line, lineName } from './graph'
import { t } from './text'
import type { View } from './TitleBar'
import { Dot, formatDate, stashName } from './ui'

interface Props {
  status: Status
  view: View
  onView: (v: View) => void
  branches: Branch[]
  tags: Tag[]
  stashes: Stash[]
  /** Bản cất đang xem. */
  stash: string | null
  account: Account
  colors: Map<string, number>
  /** Nhảy tới commit trong lịch sử. */
  onGoto: (id: string) => void
  onCheckout: (b: Branch) => void
  onStash: (s: Stash) => void
  onBranchMenu: (e: MouseEvent, b: Branch) => void
  onTagMenu: (e: MouseEvent, t: Tag) => void
  onStashMenu: (e: MouseEvent, s: Stash) => void
  onAccount: () => void
}

/** Nhóm đóng mở được, app nhớ trạng thái. */
function Group({ id, title, count, children }: { id: string; title: string; count: number; children: ReactNode }) {
  const key = `closed-${id}`
  const [open, setOpen] = useState(() => !localStorage.getItem(key))
  const change = (open: boolean) => {
    setOpen(open)
    if (open) localStorage.removeItem(key)
    else localStorage.setItem(key, '1')
  }
  return (
    <Collapsible open={open} onOpenChange={change} className="mt-3 first:mt-2">
      <div className="flex h-6.5 items-center">
        <CollapsibleTrigger className="group flex h-full flex-1 items-center gap-1.5 rounded-md px-2 text-[11px] font-semibold tracking-wider text-faint uppercase transition-colors hover:text-foreground">
          <ChevronRight className={cn('size-3 shrink-0 transition-transform', open && 'rotate-90')} aria-hidden />
          <span className="truncate">{title}</span>
          <span className="ml-auto rounded-full bg-muted/80 px-1.5 text-[10.5px] font-medium text-muted-foreground tabular-nums">{count}</span>
        </CollapsibleTrigger>
      </div>
      <CollapsibleContent className="mt-0.5 space-y-0.5">{children}</CollapsibleContent>
    </Collapsible>
  )
}

function Item({ icon, label, title, bold, badge, selected, extra, onClick, onDouble, onMenu }: {
  icon: ReactNode; label: string; title: string; bold?: boolean; badge?: string; selected?: boolean; extra?: ReactNode
  onClick: () => void; onDouble?: () => void; onMenu: (e: MouseEvent) => void
}) {
  return (
    <div className={cn('row group relative h-7.5 rounded-md p-0 text-muted-foreground aria-[current=true]:text-foreground',
      bold && 'bg-selected font-semibold text-foreground before:absolute before:inset-y-1.5 before:left-0 before:w-0.75 before:rounded-full before:bg-primary')}
      aria-current={selected} onContextMenu={onMenu}>
      <button type="button" className="flex h-full min-w-0 flex-1 items-center gap-2 rounded-md px-2.5 text-left" title={title} onClick={onClick} onDoubleClick={onDouble}>
        {icon}
        <span className="truncate">{label}</span>
        {badge && <span className="ml-auto shrink-0 rounded-full bg-primary-soft px-1.5 py-0.25 text-[10px] font-semibold text-primary group-hover:opacity-0">{badge}</span>}
      </button>
      <div className="pointer-events-none absolute right-0.5 flex items-center gap-0.5 rounded-md bg-sidebar/95 pl-1 opacity-0 backdrop-blur-xs transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 focus-within:pointer-events-auto focus-within:opacity-100">
        {extra}
        <Button variant="ghost" size="icon-sm" className="rounded-md hover:bg-muted disabled:opacity-0"
          aria-label={t.actionsFor(label)} title={t.actionsFor(label)} onClick={onMenu}><Ellipsis /></Button>
      </div>
    </div>
  )
}

export function Sidebar(p: Props) {
  const branch = (b: Branch) => (
    <Item key={b.name} label={b.name} bold={b.current} badge={b.current ? t.currentBranchTag : undefined}
      title={`${b.name}\n${t.branchHelp}`} icon={<Dot color={line(p.colors.get(lineName(b.name, b.remote)) ?? 0)} />}
      extra={!b.current && (
        <Button variant="ghost" size="icon-sm" className="rounded-md hover:bg-muted disabled:opacity-0"
          aria-label={t.switchTo(b.name)} title={t.switchTo(b.name)} onClick={() => p.onCheckout(b)}>
          <ArrowRightLeft className="size-3.5" />
        </Button>
      )}
      onClick={() => p.onGoto(b.id)} onDouble={() => p.onCheckout(b)} onMenu={e => p.onBranchMenu(e, b)} />
  )
  const local = p.branches.filter(b => !b.remote), remote = p.branches.filter(b => b.remote)
  const small = 'size-3.5 shrink-0 text-faint'
  const navTab = (v: View, label: string, icon: ReactNode, count = 0) => (
    <button type="button" role="tab" aria-selected={p.view === v} onClick={() => p.onView(v)}
      className={cn(
        'relative flex h-8.5 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] font-medium transition-colors [&_svg]:size-4',
        p.view === v
          ? 'bg-selected font-semibold text-foreground before:absolute before:inset-y-1.75 before:left-0 before:w-0.75 before:rounded-full before:bg-primary'
          : 'text-muted-foreground hover:bg-hover hover:text-foreground',
      )}>
      {icon}
      <span className="flex-1 truncate">{label}</span>
      {count > 0 && (
        <span className={cn('rounded-full px-1.75 py-0.25 text-[11px] leading-4 font-semibold tabular-nums', p.view === v ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground')}>
          {count}
        </span>
      )}
    </button>
  )
  return (
    <nav className="flex h-full flex-col bg-sidebar">
      {/* Khu vực Làm việc (Workspace) chuẩn Sourcetree: Thay đổi & Lịch sử ngay đầu cột trái */}
      <div className="shrink-0 border-b px-2 py-2.5">
        <p className="mb-1.5 px-2 text-[10.5px] font-semibold tracking-wider text-faint uppercase">{t.workspace}</p>
        <div role="tablist" aria-orientation="vertical" className="space-y-0.5">
          {navTab('changes', t.changes, <FileDiff className={p.view === 'changes' ? 'text-primary' : ''} aria-hidden />, p.status.files.length)}
          {navTab('history', t.history, <HistoryIcon className={p.view === 'history' ? 'text-primary' : ''} aria-hidden />)}
        </div>
      </div>

      {/* Cây Nhánh, Trên GitHub, Thẻ, Cất tạm */}
      <div className="min-h-0 flex-1 overflow-y-auto mask-b-from-[calc(100%-0.75rem)] px-2 pb-4">
        <Group id="branches" title={t.branches} count={local.length}>{local.map(branch)}</Group>
        {remote.length > 0 && <Group id="remote" title={t.remote} count={remote.length}>{remote.map(branch)}</Group>}
        {p.tags.length > 0 && (
          <Group id="tags" title={t.tags} count={p.tags.length}>
            {p.tags.map(tag => <Item key={tag.name} label={tag.name} title={`${tag.name}\n${t.tagHelp}`} icon={<TagIcon className={small} />}
              onClick={() => p.onGoto(tag.id)} onMenu={e => p.onTagMenu(e, tag)} />)}
          </Group>
        )}
        {p.stashes.length > 0 && (
          <Group id="stashes" title={t.stashes} count={p.stashes.length}>
            {p.stashes.map(s => <Item key={s.id} label={stashName(s.message)} title={`${stashName(s.message)}\n${t.stashedAt(formatDate(s.date))}`} icon={<Archive className={small} />}
              selected={s.id === p.stash} onClick={() => p.onStash(s)} onMenu={e => p.onStashMenu(e, s)} />)}
          </Group>
        )}
      </div>

      {p.account.needed && (
        <div className="shrink-0 border-t px-2 py-2">
          <Button variant="ghost" className={cn('h-8.5 w-full justify-start gap-2 rounded-lg px-2 font-medium', !p.account.username && 'bg-warn-soft text-warn')} title={t.accountTitle(p.account.gitlab)} onClick={p.onAccount}>
            <span className={cn('grid size-5.5 shrink-0 place-items-center rounded-full', p.account.username ? 'bg-primary-soft text-primary' : 'bg-warn/20 text-warn')} aria-hidden>
              <UserRound className="size-3" />
            </span>
            <span className="truncate">{p.account.username ?? t.chooseAccount}</span>
          </Button>
        </div>
      )}
    </nav>
  )
}
