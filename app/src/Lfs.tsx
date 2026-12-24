import { X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { DialogFooter } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { api } from './api'
import { Close, Err, Modal, useWork } from './Dialogs'
import { t } from './text'

/** Các mẫu tên tệp Git LFS đang giữ. Thêm hay bỏ là làm ngay. */
function Patterns({ repo, onClose }: { repo: string; onClose: () => void }) {
  const [list, setList] = useState<string[]>()
  const [text, setText] = useState('')
  const { work, failure, start } = useWork()
  const load = async () => setList(await api.lfsPatterns(repo))
  useEffect(() => { start(t.loading, load) }, [])
  const change = (action: () => Promise<void>) => start(t.loading, async () => { await action(); await load() })
  const pattern = text.trim(), ready = pattern && !work
  return (
    <Modal title={t.lfsTrackTitle} note={t.lfsTrackHelp} onClose={onClose}
      onSubmit={() => { if (ready) change(async () => { await api.lfsTrack(repo, [pattern]); setText('') }) }}>
      <ul className="h-40 overflow-y-auto rounded-md border py-1">
        {list?.length === 0 && <li className="px-2.5 text-muted-foreground">{t.lfsNone}</li>}
        {list?.map(p => (
          <li key={p} className="flex h-7 items-center gap-2 pr-1 pl-2.5 hover:bg-hover">
            <span className="min-w-0 flex-1 truncate" title={p}>{p}</span>
            <Button type="button" variant="ghost" size="icon-sm" disabled={!!work} aria-label={t.removeType(p)} title={t.removeType(p)} onClick={() => change(() => api.lfsUntrack(repo, p))}><X /></Button>
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <Input aria-label={t.lfsNew} value={text} placeholder="*.psd" onChange={e => setText(e.target.value)} />
        <Button type="submit" variant="outline" disabled={!ready}>{t.add}</Button>
      </div>
      <Err failure={failure} />
      <DialogFooter><Button type="button" onClick={onClose}>{t.closeWindow}</Button></DialogFooter>
    </Modal>
  )
}

/** Chưa bật thì bật trước, rồi chuyển luôn sang chọn loại tệp. */
export function LfsDialog({ repo, ready, onClose }: { repo: string; ready: boolean; onClose: () => void }) {
  const [on, setOn] = useState(ready)
  const { work, failure, start } = useWork()
  if (on) return <Patterns repo={repo} onClose={onClose} />
  const init = async () => {
    await api.lfsInit(repo)
    setOn(true)
  }
  return (
    <Modal title={t.lfsTitle} note={t.lfsHelp} onClose={onClose} onSubmit={() => { if (!work) start(t.loading, init) }}>
      <Err failure={failure} />
      <DialogFooter><Close onClose={onClose} /><Button type="submit" disabled={!!work}>{t.lfsStart}</Button></DialogFooter>
    </Modal>
  )
}
