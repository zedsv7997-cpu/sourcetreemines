import type { MouseEvent, ReactNode } from 'react'
import type { Branch, Stash } from './api'

interface Props {
  view: 'changes' | 'history'
  changes: number
  branches: Branch[]
  stashes: Stash[]
  onView: (v: 'changes' | 'history') => void
  onCheckout: (b: Branch) => void
  onBranchMenu: (e: MouseEvent, b: Branch) => void
  onStashMenu: (e: MouseEvent, s: Stash) => void
}

const Title = ({ children }: { children: ReactNode }) => <h2 className="px-3 pt-4 pb-1 text-[11px] font-semibold text-mute">{children}</h2>

function Item({ label, title, current, onMenu, onDouble }: {
  label: string; title: string; current?: boolean; onMenu: (e: MouseEvent) => void; onDouble?: () => void
}) {
  return (
    <div className={`row group ${current ? 'font-semibold' : ''}`} title={title} onContextMenu={onMenu} onDoubleClick={onDouble}>
      <span className="w-3 shrink-0 text-accent">{current ? '✓' : ''}</span>
      <span className="truncate flex-1">{label}</span>
      <button className="btn-text opacity-0 group-hover:opacity-100 focus:opacity-100" aria-label={`Thao tác với ${label}`} onClick={onMenu}>⋯</button>
    </div>
  )
}

export function Sidebar(p: Props) {
  const nav = (v: 'changes' | 'history', label: string) => (
    <button className="row w-full font-semibold" aria-selected={p.view === v} role="tab" onClick={() => p.onView(v)}>{label}</button>
  )
  const list = (remote: boolean) => p.branches.filter(b => b.remote === remote).map(b => (
    <Item key={b.name} label={b.name} current={b.current} title={`${b.name} (bấm đúp để checkout)`}
      onMenu={e => p.onBranchMenu(e, b)} onDouble={() => p.onCheckout(b)} />
  ))
  return (
    <nav className="w-60 shrink-0 bg-panel border-r border-line overflow-y-auto py-2">
      <div role="tablist">
        {nav('changes', p.changes ? `Thay đổi (${p.changes})` : 'Thay đổi')}
        {nav('history', 'Lịch sử')}
      </div>
      <Title>NHÁNH</Title>{list(false)}
      <Title>REMOTE</Title>{list(true)}
      {p.stashes.length > 0 && <Title>STASH ({p.stashes.length})</Title>}
      {p.stashes.map(s => <Item key={s.id} label={s.message} title={s.message} onMenu={e => p.onStashMenu(e, s)} />)}
    </nav>
  )
}
