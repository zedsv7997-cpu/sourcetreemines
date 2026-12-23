import { Archive, ChevronRight, Ellipsis, Plus, Tag as TagIcon, UserRound } from 'lucide-react'
import { useState, type MouseEvent, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { cn } from '@/lib/utils'
import type { Account, Branch, Stash, Tag } from './api'
import { line, lineName } from './graph'
import { t } from './text'
import { Dot, formatDate, stashName } from './ui'

interface Props {
  branches: Branch[]
  tags: Tag[]
  stashes: Stash[]
  /** Bản cất đang xem. */
  stash: string | null
  account: Account
  colors: Map<string, number>
  canBranch: boolean
  onNewBranch: () => void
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
function Group({ id, title, count, action, children }: { id: string; title: string; count: number; action?: ReactNode; children: ReactNode }) {
  const key = `closed-${id}`
  const [open, setOpen] = useState(() => !localStorage.getItem(key))
  const change = (open: boolean) => {
    setOpen(open)
    if (open) localStorage.removeItem(key)
    else localStorage.setItem(key, '1')
  }
  return (
    <Collapsible open={open} onOpenChange={change} className="mt-2">
      <div className="flex h-7 items-center">
        <CollapsibleTrigger className="group flex h-full flex-1 items-center gap-1 rounded-md px-2.25 text-[12px] font-medium text-faint hover:text-foreground">
          {title}{!open && <span className="font-normal tabular-nums">{count}</span>}
          <ChevronRight className={cn('size-3 transition-transform', open && 'rotate-90 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100')} />
        </CollapsibleTrigger>
        {action}
      </div>
      <CollapsibleContent>{children}</CollapsibleContent>
    </Collapsible>
  )
}

function Item({ icon, label, title, bold, selected, onClick, onDouble, onMenu }: {
  icon: ReactNode; label: string; title: string; bold?: boolean; selected?: boolean
  onClick: () => void; onDouble?: () => void; onMenu: (e: MouseEvent) => void
}) {
  return (
    <div className={cn('row group relative rounded-md p-0 text-muted-foreground aria-[current=true]:text-foreground', bold && 'font-semibold text-foreground')} aria-current={selected} onContextMenu={onMenu}>
      <button type="button" className="flex h-full min-w-0 flex-1 items-center gap-2.25 rounded-md px-2.25 text-left" title={title} onClick={onClick} onDoubleClick={onDouble}>
        {icon}<span className="truncate">{label}</span>
      </button>
      <Button variant="ghost" size="icon-sm" className="absolute right-0.5 bg-muted opacity-0 group-hover:opacity-100 focus-visible:opacity-100 disabled:opacity-0"
        aria-label={t.actionsFor(label)} onClick={onMenu}><Ellipsis /></Button>
    </div>
  )
}

export function Sidebar(p: Props) {
  const branch = (b: Branch) => (
    <Item key={b.name} label={b.name} bold={b.current} title={`${b.name}\n${t.branchHelp}`} icon={<Dot color={line(p.colors.get(lineName(b.name, b.remote)) ?? 0)} />}
      onClick={() => p.onGoto(b.id)} onDouble={() => p.onCheckout(b)} onMenu={e => p.onBranchMenu(e, b)} />
  )
  const local = p.branches.filter(b => !b.remote), remote = p.branches.filter(b => b.remote)
  const small = 'size-3.5 shrink-0 text-faint'
  return (
    <nav className="flex h-full flex-col bg-sidebar">
      {/* Danh sách dài thì mờ dần ở mép dưới, không bị cắt cụt ngay trên nút tài khoản. */}
      <div className="min-h-0 flex-1 overflow-y-auto mask-b-from-[calc(100%-0.75rem)] px-1.5 pb-3">
        <Group id="branches" title={t.branches} count={local.length}
          action={<Button variant="ghost" size="icon-sm" aria-label={t.newBranch} title={t.newBranch} disabled={!p.canBranch} onClick={p.onNewBranch}><Plus className="size-3.5" /></Button>}>
          {local.map(branch)}
        </Group>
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
        <Button variant="ghost" className={cn('m-1.5 justify-start gap-2.25 px-2.25 font-normal', !p.account.username && 'bg-warn-soft text-warn')} title={t.accountTitle} onClick={p.onAccount}>
          <UserRound /><span className="truncate">{p.account.username ?? t.chooseAccount}</span>
        </Button>
      )}
    </nav>
  )
}
