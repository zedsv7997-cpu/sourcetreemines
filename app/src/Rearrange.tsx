import { GripVertical } from 'lucide-react'
import { useRef, useState, type KeyboardEvent } from 'react'
import { Button } from '@/components/ui/button'
import { DialogFooter } from '@/components/ui/dialog'
import { Field, FieldLabel } from '@/components/ui/field'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import type { Commit, Todo } from './api'
import { Close, Modal } from './Dialogs'
import { t } from './text'
import { List } from './ui'

const ROW = 32

interface Item { commit: Commit; squash?: boolean; drop?: boolean }

const full = (c: Commit) => c.body ? `${c.subject}\n\n${c.body}` : c.subject
const key = (group: Commit[]) => group.map(c => c.id).join()

/** Rebase interactive. `commits` và danh sách trên màn hình xếp mới nhất trước, còn Git nhận theo thứ tự ngược lại. */
export function RearrangeDialog({ branch, commits, unpushed, onRun, onClose }: {
  branch: string; commits: Commit[]; unpushed: number; onRun: (todo: Todo[]) => void; onClose: () => void
}) {
  const [items, setItems] = useState<Item[]>(() => commits.map(commit => ({ commit })))
  const [sel, setSel] = useState(commits.at(-1)!.id)
  const [edits, setEdits] = useState<Record<string, string>>({})
  const list = useRef<HTMLDivElement>(null)

  // Mỗi nhóm thành một commit: commit được giữ rồi tới những commit gộp vào nó, cũ nhất trước.
  const groups: Commit[][] = []
  for (const { commit, squash, drop } of items.toReversed()) {
    if (drop) continue
    if (squash && groups.length) groups.at(-1)!.push(commit)
    else groups.push([commit])
  }
  const groupOf = (c: Commit) => groups.find(g => g.includes(c))
  /** Nội dung đã sửa của nhóm; chưa sửa thì nối nội dung của từng commit, kể cả phần đã sửa trước khi gộp. */
  const message = (group: Commit[]): string =>
    edits[key(group)] ?? (group.length > 1 ? `${message(group.slice(0, -1))}\n\n${message(group.slice(-1))}` : full(group[0]))

  const todo = items.toReversed().map(({ commit }): Todo => {
    const group = groupOf(commit)
    if (!group) return { id: commit.id, action: 'drop', message: null }
    const reword = group.at(-1) === commit && (group.length > 1 || message(group) !== full(commit))
    return { id: commit.id, action: group[0] === commit ? 'pick' : 'fixup', message: reword ? message(group) : null }
  })
  // Từ dòng khác ban đầu đầu tiên trở lên là phải viết lại.
  const first = todo.findIndex((x, n) => x.id !== commits.at(-1 - n)!.id || x.action !== 'pick' || x.message !== null)
  const ready = first >= 0 && groups.length > 0 && groups.every(g => message(g).trim())

  const change = (id: string, to: Partial<Item>) => setItems(all => all.map(i => i.commit.id === id ? { ...i, ...to } : i))
  const place = (id: string, to: number) => setItems(all => {
    const from = all.findIndex(i => i.commit.id === id)
    const at = Math.max(0, Math.min(all.length - 1, to))
    return at === from ? all : all.toSpliced(from, 1).toSpliced(at, 0, all[from])
  })
  const drag = (id: string) => {
    const stop = new AbortController()
    addEventListener('pointermove', e => {
      const box = list.current
      if (box) place(id, Math.floor((e.clientY - box.getBoundingClientRect().top + box.scrollTop) / ROW))
    }, stop)
    addEventListener('pointerup', () => stop.abort(), stop)
  }
  const keys = (e: KeyboardEvent) => {
    if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return
    e.preventDefault()
    e.stopPropagation()
    place(sel, items.findIndex(i => i.commit.id === sel) + (e.key === 'ArrowUp' ? -1 : 1))
  }

  const group = groups.find(g => g.some(c => c.id === sel))
  return (
    <Modal wide title={t.rearrangeTitle(branch)} note={t.rearrangeHelp} onClose={onClose} onSubmit={() => { if (ready) onRun(todo) }}>
      <List ref={list} className="max-h-[40vh] overflow-y-auto rounded-md border" aria-label={t.commitList} onKeyDownCapture={keys}>
        {items.map(({ commit: c, squash, drop }) => {
          const mine = groupOf(c), kept = mine?.[0] === c
          // Commit cũ nhất còn giữ thì không còn gì ở dưới để gộp vào.
          const oldest = mine === groups[0] && kept
          const toggle = (label: string, title: string, on: boolean, disabled: boolean, to: Partial<Item>) => (
            <Button type="button" size="sm" variant={on ? 'secondary' : 'ghost'} className={cn(!on && 'text-muted-foreground')} title={title} aria-pressed={on} disabled={disabled}
              onClick={() => change(c.id, to)}>{label}</Button>
          )
          return (
            <div key={c.id} role="option" className="row rounded-none pl-1" style={{ height: ROW }} aria-selected={c.id === sel} onClick={() => setSel(c.id)}
              ref={c.id === sel ? row => { row?.scrollIntoView({ block: 'nearest' }) } : undefined}>
              <span title={t.move} className="cursor-grab text-muted-foreground active:cursor-grabbing" onPointerDown={() => { setSel(c.id); drag(c.id) }}><GripVertical className="size-4" /></span>
              {/* Tuyến của nhánh: chỉ commit còn lại sau khi làm mới có trạm. */}
              <span aria-hidden className="relative h-full w-3 shrink-0">
                <span className="absolute inset-y-0 left-1/2 w-0.75 -translate-x-1/2 bg-primary" />
                {kept && <span className="absolute top-1/2 left-1/2 size-2.5 -translate-1/2 rounded-full bg-primary ring-2 ring-background" />}
              </span>
              <span className={cn('flex-1 truncate', !kept && 'text-muted-foreground', drop && 'line-through', !kept && !drop && 'pl-4')} title={c.subject}>
                {kept ? message(mine).split('\n')[0] : c.subject}
              </span>
              <span className="font-mono text-[12px] text-muted-foreground">{c.id.slice(0, 7)}</span>
              {toggle(t.squash, t.squashTitle, !!mine && !kept, drop || oldest, { squash: !squash })}
              {toggle(t.drop, t.dropTitle, !!drop, false, { drop: !drop })}
            </div>
          )
        })}
      </List>
      <div className="h-34">
        {group ? (
          <Field className="h-full">
            <FieldLabel htmlFor="message">{t.message}</FieldLabel>
            <Textarea id="message" className="min-h-0 flex-1 text-xs [field-sizing:fixed]" value={message(group)} onChange={e => setEdits(all => ({ ...all, [key(group)]: e.target.value }))} />
          </Field>
        ) : <p className="text-del">{t.dropped}</p>}
      </div>
      {first >= 0 && commits.length - first > unpushed && <p className="text-warn">{t.rearrangePushed}</p>}
      <DialogFooter><Close onClose={onClose} /><Button type="submit" disabled={!ready}>{t.rearrangeRun}</Button></DialogFooter>
    </Modal>
  )
}
