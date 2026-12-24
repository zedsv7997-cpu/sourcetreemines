import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import { Button } from '@/components/ui/button'
import { DialogFooter } from '@/components/ui/dialog'
import { api, type Blame, type BlameLine } from './api'
import { Modal } from './Dialogs'
import { Note } from './DiffView'
import { t } from './text'
import { errorText, List, menuAt, plain, PointerMenu, type MenuState } from './ui'

const ROW = 18
/** Tệp có thể dài hàng chục nghìn dòng nên chỉ vẽ quanh chỗ đang xem, như danh sách bản ghi ở History. */
const CHUNK = 40

const LINE = 'w-14 shrink-0 px-1.5 text-right'
const AUTHOR = 'w-40 shrink-0 truncate px-1.5'
const COMMIT = 'w-16 shrink-0 px-1.5'

const written = (l: BlameLine) => !/^0+$/.test(l.id)

/** Ai viết từng dòng, như cửa sổ Blame của Sourcetree. `id`: xem tệp ở bản ghi này thay cho tệp trên đĩa. */
export function BlameDialog({ repo, path, id, onGoto, onClose }: {
  repo: string; path: string; id: string | null; onGoto: (id: string) => void; onClose: () => void
}) {
  const [blame, setBlame] = useState<Blame | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [chunk, setChunk] = useState(0)
  /** Chọn từ dòng `from` tới dòng `to`, là dòng bấm gần nhất. */
  const [sel, setSel] = useState({ from: 0, to: 0 })
  const [menu, setMenu] = useState<MenuState | null>(null)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => { api.blame(repo, path, id).then(setBlame, e => setError(errorText(e))) }, [repo, path, id])
  // Lúc hộp mở thì chưa có danh sách, nên con trỏ đang ở nút Close.
  useEffect(() => list.current?.focus(), [blame])

  const lines = blame && !blame.lines.some(l => l.text.includes('\0')) ? blame.lines : []
  const [first, last] = [sel.from, sel.to].sort((a, b) => a - b)
  const from = Math.max(0, chunk - 1) * CHUNK
  const pick = (n: number, shift: boolean) => setSel(old => ({ from: shift ? old.from : n, to: n }))
  const copy = (from = first, to = last) => { navigator.clipboard.writeText(lines.slice(from, to + 1).map(l => l.text).join('\r\n')) }
  const key = (e: KeyboardEvent) => { if (e.ctrlKey && e.key.toLowerCase() === 'c') copy() }
  const open = (e: MouseEvent, n: number) => {
    const inside = n >= first && n <= last
    if (!inside) pick(n, false)
    setMenu(menuAt(e, [
      { label: t.copyText, keys: 'Ctrl+C', run: () => inside ? copy() : copy(n, n) }, '-',
      { label: t.viewLog, disabled: !written(lines[n]), run: () => onGoto(lines[n].id) },
    ]))
  }
  return (
    <Modal wide="full" title={t.blameTitle(path)} onClose={onClose} onSubmit={onClose}>
      <div className="flex h-[74vh] min-w-0 flex-col border bg-background">
        {error ? <Note>{error}</Note> : !blame ? <Note>{t.loading}…</Note> : !lines.length ? <Note>{t.noLines}</Note> : <>
          {blame.cut && <p className="border-b bg-warn-soft px-2.5 py-1.5 text-warn">{t.blameCut}</p>}
          <List ref={list} className="min-h-0 flex-1 overflow-auto outline-none" aria-label={t.blameList} aria-multiselectable onKeyDownCapture={key}
            onScroll={e => setChunk(Math.floor(e.currentTarget.scrollTop / ROW / CHUNK))}>
            <div className="w-max min-w-full">
              <div className="sticky top-0 z-10 flex h-5 border-b bg-surface-2 text-center leading-5 text-muted-foreground *:not-first:border-l">
                <span className={LINE}>{t.colLine}</span><span className={AUTHOR}>{t.colAuthor}</span><span className={COMMIT}>{t.colCommit}</span><span className="flex-1">{t.colContent}</span>
              </div>
              <div style={{ height: lines.length * ROW, paddingTop: from * ROW }}>
                {lines.slice(from, (chunk + 6) * CHUNK).map((l, i) => {
                  const n = from + i
                  return (
                    <div key={n} role="option" aria-selected={n >= first && n <= last} data-at={n === sel.to || undefined} className="row scroll-mt-5 gap-0 px-0" style={{ height: ROW }}
                      onClick={e => pick(n, e.shiftKey)} onDoubleClick={() => { if (written(l)) onGoto(l.id) }} onContextMenu={e => open(e, n)}>
                      <span className={`${LINE} text-faint tabular-nums`}>{n + 1}</span>
                      <span className={AUTHOR}>{written(l) ? l.author : t.uncommitted}</span>
                      <span className={COMMIT}>{written(l) ? l.id.slice(0, 7) : ''}</span>
                      <span className="px-1.5 font-mono text-[12px] whitespace-pre [tab-size:4]">{plain(l.text)}</span>
                    </div>
                  )
                })}
              </div>
            </div>
          </List>
        </>}
      </div>
      <DialogFooter><Button type="submit">{t.closeWindow}</Button></DialogFooter>
      {menu && <PointerMenu menu={menu} onClose={() => setMenu(null)} />}
    </Modal>
  )
}
