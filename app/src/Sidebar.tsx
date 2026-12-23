import { Archive, ChevronRight, Cloud, Ellipsis, FileDiff, GitCommitVertical, Plus, Tag as TagIcon } from 'lucide-react'
import { useState, type MouseEvent, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { cn } from '@/lib/utils'
import type { Branch, Stash, Tag } from './api'
import { line, lineName } from './graph'
import { t } from './text'
import { Count, formatDate, stashName, Station } from './ui'

export type View = 'changes' | 'history' | 'stash'

interface Props {
  view: View
  changes: number
  branches: Branch[]
  tags: Tag[]
  stashes: Stash[]
  stash: string | null
  colors: Map<string, number>
  canBranch: boolean
  onView: (v: View) => void
  onNewBranch: () => void
  /** Nhảy tới commit trong lịch sử. */
  onGoto: (id: string) => void
  onCheckout: (b: Branch) => void
  onStash: (s: Stash) => void
  onBranchMenu: (e: MouseEvent, b: Branch) => void
  onTagMenu: (e: MouseEvent, t: Tag) => void
  onStashMenu: (e: MouseEvent, s: Stash) => void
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
    <Collapsible open={open} onOpenChange={change} className="mt-3">
      <div className="flex h-7 items-center gap-1 pr-1">
        <CollapsibleTrigger className="flex flex-1 items-center gap-1.5 rounded-md px-1.5 py-0.5 text-[12px] font-semibold text-muted-foreground hover:text-foreground">
          <ChevronRight className={cn('size-3 transition-transform', open && 'rotate-90')} />{title}
          <span className="font-normal tabular-nums">{count}</span>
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
    <div className={cn('row group relative p-0', bold && 'font-semibold')} aria-current={selected} onContextMenu={onMenu}>
      <button type="button" className="flex h-full min-w-0 flex-1 items-center gap-2 rounded-md pr-2 pl-2 text-left" title={title} onClick={onClick} onDoubleClick={onDouble}>
        {icon}<span className="truncate">{label}</span>
      </button>
      <Button variant="ghost" size="icon-sm" className="absolute right-0.5 bg-muted opacity-0 group-hover:opacity-100 focus-visible:opacity-100 disabled:opacity-0"
        aria-label={t.actionsFor(label)} onClick={onMenu}><Ellipsis /></Button>
    </div>
  )
}

export function Sidebar(p: Props) {
  const nav = (view: View, icon: ReactNode, label: string, count = 0) => (
    <button type="button" role="tab" aria-selected={p.view === view} className="row h-8 w-full font-medium aria-selected:font-semibold" onClick={() => p.onView(view)}>
      {icon}<span className="flex-1 text-left">{label}</span>{count > 0 && <Count>{count}</Count>}
    </button>
  )
  const branch = (b: Branch) => {
    const color = p.colors.get(lineName(b.name, b.remote)) ?? 0
    return (
      <Item key={b.name} label={b.name} bold={b.current} title={`${b.name}\n${t.branchHelp}`}
        icon={b.remote ? <Cloud className="size-4 shrink-0" style={{ color: line(color) }} /> : <Station color={color} here={b.current} />}
        onClick={() => p.onGoto(b.id)} onDouble={() => p.onCheckout(b)} onMenu={e => p.onBranchMenu(e, b)} />
    )
  }
  const local = p.branches.filter(b => !b.remote), remote = p.branches.filter(b => b.remote)
  const small = 'size-4 shrink-0 p-px text-muted-foreground'
  return (
    <nav className="flex h-full flex-col bg-sidebar">
      <div role="tablist" className="flex flex-col gap-0.5 p-2 pb-0">
        {nav('changes', <FileDiff className="size-4" />, t.changes, p.changes)}
        {nav('history', <GitCommitVertical className="size-4" />, t.history)}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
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
              selected={p.view === 'stash' && s.id === p.stash} onClick={() => p.onStash(s)} onMenu={e => p.onStashMenu(e, s)} />)}
          </Group>
        )}
      </div>
    </nav>
  )
}
