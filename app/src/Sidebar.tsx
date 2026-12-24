import { ArrowRightLeft, ChevronRight, Cloud, Ellipsis, GitBranch, Monitor, Tag as TagIcon, UserRound } from 'lucide-react'
import { useState, type MouseEvent, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { cn } from '@/lib/utils'
import type { Account, Branch, Stash, Status, Tag } from './api'
import { t } from './text'
import { StashIcon, type View } from './TitleBar'
import { formatDate, Ring, SearchBox, stashName } from './ui'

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
  /** Nhảy tới commit trong lịch sử. */
  onGoto: (id: string) => void
  onCheckout: (b: Branch) => void
  onStash: (s: Stash) => void
  onBranchMenu: (e: MouseEvent, b: Branch) => void
  onTagMenu: (e: MouseEvent, t: Tag) => void
  onStashMenu: (e: MouseEvent, s: Stash) => void
  onAccount: () => void
}

const HEADING = 'flex items-center gap-2 text-[13px] text-muted-foreground uppercase [&_svg]:shrink-0'
/** Tên nhánh, thẻ… thụt vào ngang chữ của tiêu đề nhóm. */
const INDENT = 'pl-13.5'

/** Nhóm đóng mở được, app nhớ trạng thái. Lần đầu chỉ mở Branches như Sourcetree; đang lọc thì mở hết. */
function Group({ id, title, icon, filtering, children }: { id: string; title: string; icon: ReactNode; filtering: boolean; children: ReactNode }) {
  const key = `group-${id}`
  const [open, setOpen] = useState(() => (localStorage.getItem(key) ?? (id === 'branches' ? 'open' : '')) === 'open')
  const change = (open: boolean) => {
    setOpen(open)
    localStorage.setItem(key, open ? 'open' : 'closed')
  }
  return (
    <Collapsible open={open || filtering} onOpenChange={change}>
      <CollapsibleTrigger className={cn(HEADING, 'h-8.75 w-full gap-1.75 pr-2 pl-2 hover:text-foreground [&_svg]:size-5 [&_svg]:stroke-[1.4]')}>
        <ChevronRight className={cn('size-4! stroke-2! transition-transform', (open || filtering) && 'rotate-90')} aria-hidden />
        {icon}<span className="truncate">{title}</span>
      </CollapsibleTrigger>
      <CollapsibleContent>{children}</CollapsibleContent>
    </Collapsible>
  )
}

/** Vòng tròn trước nhánh đang đứng. */
const Here = () => <span className="absolute left-8.5 grid h-full place-items-center"><Ring /></span>

function Item({ label, title, here, selected, extra, onClick, onDouble, onMenu }: {
  label: string; title: string; here?: boolean; selected?: boolean; extra?: ReactNode
  onClick: () => void; onDouble?: () => void; onMenu: (e: MouseEvent) => void
}) {
  return (
    <div className={cn('row group relative p-0', 'h-6.25', here && 'font-semibold')} aria-current={here ? 'location' : selected} onContextMenu={onMenu}>
      {here && <Here />}
      <button type="button" className={cn('flex h-full min-w-0 flex-1 items-center pr-2 text-left', INDENT)} title={title} onClick={onClick} onDoubleClick={onDouble}><span className="truncate">{label}</span></button>
      <div className="pointer-events-none absolute right-0 flex h-full items-center bg-sidebar opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 focus-within:pointer-events-auto focus-within:opacity-100">
        {extra}
        <Button variant="ghost" size="icon-sm" className="disabled:opacity-0" aria-label={t.actionsFor(label)} title={t.actionsFor(label)} onClick={onMenu}><Ellipsis /></Button>
      </div>
    </div>
  )
}

export function Sidebar(p: Props) {
  const { status } = p
  const [query, setQuery] = useState('')
  const text = query.trim().toLowerCase(), filtering = !!text
  const has = (name: string) => name.toLowerCase().includes(text)
  const branch = (b: Branch) => (
    <Item key={b.name} label={b.name} here={b.current} title={b.name}
      extra={!b.current && (
        <Button variant="ghost" size="icon-sm" className="disabled:opacity-0" aria-label={t.switchTo(b.name)} title={t.switchTo(b.name)} onClick={() => p.onCheckout(b)}>
          <ArrowRightLeft />
        </Button>
      )}
      onClick={() => p.onGoto(b.id)} onDouble={() => p.onCheckout(b)} onMenu={e => p.onBranchMenu(e, b)} />
  )
  const local = p.branches.filter(b => !b.remote && has(b.name)), remote = p.branches.filter(b => b.remote && has(b.name))
  const navTab = (v: View, label: string) => (
    <button type="button" role="tab" aria-selected={p.view === v} onClick={() => p.onView(v)}
      className={cn('mx-2.5 h-6.25 truncate pl-11 text-left', p.view === v ? 'bg-selected' : 'hover:bg-hover')}>{label}</button>
  )
  return (
    <nav className="flex h-full flex-col bg-sidebar">
      <div className="mx-2.5 shrink-0 border-b pt-1 pb-2">
        <p className={cn(HEADING, 'h-8.75 pl-5.25')}><Monitor className="size-5 stroke-[1.4]" aria-hidden />{t.workspace}</p>
        <div role="tablist" aria-orientation="vertical" className="-mx-2.5 flex flex-col">
          {navTab('changes', t.changes)}
          {navTab('history', t.history)}
          {navTab('search', t.search)}
        </div>
      </div>
      <SearchBox className="mx-2.5 mt-2 shrink-0" value={query} onChange={setQuery} />

      <div className="min-h-0 flex-1 overflow-y-auto pt-1 pb-4">
        <Group id="branches" title={t.branches} filtering={filtering} icon={<GitBranch aria-hidden />}>
          {!status.branch && <p className={cn('relative flex h-6 items-center font-semibold', INDENT)}><Here /><span className="truncate">{status.rebasing ?? t.detached}</span></p>}
          {local.map(branch)}
        </Group>
        <Group id="tags" title={t.tags} filtering={filtering} icon={<TagIcon aria-hidden />}>
          {p.tags.filter(tag => has(tag.name)).map(tag => <Item key={tag.name} label={tag.name} title={tag.name} onClick={() => p.onGoto(tag.id)} onMenu={e => p.onTagMenu(e, tag)} />)}
        </Group>
        <Group id="remote" title={t.remote} filtering={filtering} icon={<Cloud aria-hidden />}>{remote.map(branch)}</Group>
        <Group id="stashes" title={t.stashes} filtering={filtering} icon={<StashIcon />}>
          {p.stashes.filter(s => has(stashName(s.message))).map(s => <Item key={s.id} label={stashName(s.message)} title={`${stashName(s.message)}\n${t.stashedAt(formatDate(s.date))}`}
            selected={s.id === p.stash} onClick={() => p.onStash(s)} onMenu={e => p.onStashMenu(e, s)} />)}
        </Group>
      </div>

      {p.account.needed && (
        <button type="button" className={cn('flex h-8 shrink-0 items-center gap-2 border-t px-2.5 text-left hover:bg-hover', !p.account.username && 'bg-warn-soft text-warn')} onClick={p.onAccount}>
          <UserRound className="size-4 shrink-0 stroke-[1.5]" aria-hidden /><span className="truncate">{p.account.username ?? t.chooseAccount}</span>
        </button>
      )}
    </nav>
  )
}
