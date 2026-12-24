import { open } from '@tauri-apps/plugin-dialog'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { DialogFooter } from '@/components/ui/dialog'
import { Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { api, type Submodule } from './api'
import { Check, Close, Err, Line, Modal, useWork, Working } from './Dialogs'
import { t } from './text'

/** Tên thư mục đặt theo phần cuối của địa chỉ. */
const nameOf = (url: string) => url.trim().replace(/[\\/]+$/, '').split(/[\\/:]/).at(-1)!.replace(/\.git$/i, '')

export function AddSubmoduleDialog({ repo, onDone, onClose }: { repo: string; onDone: (path: string) => void; onClose: () => void }) {
  const [url, setUrl] = useState('')
  const [typed, setTyped] = useState<string | null>(null)
  const [branch, setBranch] = useState('')
  const [inside, setInside] = useState(true)
  const { work, failure, start } = useWork()
  const path = typed ?? nameOf(url)
  const ready = url.trim() && path.trim() && !work
  const add = async () => {
    await api.addSubmodule(repo, url.trim(), path.trim(), branch.trim(), inside)
    onDone(path.trim())
  }
  const browse = async () => {
    const dir = (await open({ directory: true, title: t.localPath, defaultPath: repo.replaceAll('/', '\\') }))?.replaceAll('\\', '/')
    // Thư mục ở ngoài kho thì giữ nguyên, để phần Rust từ chối.
    if (dir) setTyped(`${`${dir}/`.toLowerCase().startsWith(`${repo}/`.toLowerCase()) ? `${dir}/`.slice(repo.length + 1) : `${dir}/`}${nameOf(url)}`)
  }
  return (
    <Modal wide title={t.addSubTitle} note={t.addSubHelp} onClose={() => { if (!work) onClose() }} onSubmit={() => { if (ready) start(t.jobs.addSubmodule(path.trim()).doing, add) }}>
      <Line label={t.sourcePath}>
        <Input aria-label={t.sourcePath} value={url} disabled={!!work} placeholder="https://github.com/…" onChange={e => setUrl(e.target.value)} />
        <Button type="button" variant="outline" disabled={!!work} onClick={async () => setUrl(await open({ directory: true, title: t.sourcePath }) ?? url)}>{t.browse}</Button>
      </Line>
      <Line label={t.localPath}>
        <Input aria-label={t.localPath} value={path} disabled={!!work} onChange={e => setTyped(e.target.value)} />
        <Button type="button" variant="outline" disabled={!!work} onClick={browse}>{t.browse}</Button>
      </Line>
      <Line label={t.sourceBranch}><Input aria-label={t.sourceBranch} value={branch} disabled={!!work} onChange={e => setBranch(e.target.value)} /></Line>
      <div className="ml-38"><Check checked={inside} disabled={!!work} onChange={setInside}>{t.recurse}</Check></div>
      {work && <Working label={work} />}
      <Err failure={failure} />
      <DialogFooter><Close onClose={onClose} disabled={!!work} /><Button type="submit" disabled={!ready}>{t.addSubmoduleRun}</Button></DialogFooter>
    </Modal>
  )
}

export function SourceUrlDialog({ repo, submodule: s, onDone, onClose }: { repo: string; submodule: Submodule; onDone: () => void; onClose: () => void }) {
  const [url, setUrl] = useState(s.url)
  const { work, failure, start } = useWork()
  const to = url.trim(), ready = to && to !== s.url && !work
  const save = async () => {
    await api.setSubmoduleUrl(repo, s.path, to)
    onDone()
  }
  return (
    <Modal title={t.sourceTitle(s.path)} note={t.sourceHelp} onClose={onClose} onSubmit={() => { if (ready) start(t.loading, save) }}>
      <Field><FieldLabel htmlFor="url">{t.sourceUrl}</FieldLabel><Input id="url" value={url} onChange={e => setUrl(e.target.value)} /></Field>
      <Err failure={failure} />
      <DialogFooter><Close onClose={onClose} /><Button type="submit" disabled={!ready}>{t.ok}</Button></DialogFooter>
    </Modal>
  )
}
