import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { DialogFooter } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { FLOW_KINDS, type Branch, type Finish, type Flow, type FlowKind } from './api'
import { Check, Close, Line, Modal, Pick } from './Dialogs'
import { t } from './text'
import { Drop, type MenuItem } from './ui'

/** Nhánh `name` thuộc loại nào của Git-flow, và phần tên sau chữ đứng đầu. Hai nhánh chính thì không, dù tên cũng bắt đầu như vậy. */
export const flowOf = (flow: Flow, name: string) => {
  const type = name !== flow.production && name !== flow.develop && FLOW_KINDS.find(type => name.startsWith(flow[type]))
  return type ? { type, name: name.slice(flow[type].length) } : null
}

/** `old`: kho đã bật, sửa lại tên. */
export function FlowInitDialog({ old, branches, onRun, onClose }: { old: Flow | null; branches: string[]; onRun: (flow: Flow) => void; onClose: () => void }) {
  // Nhánh đã cài có khi không còn nữa.
  const main = (...names: string[]) => names.find(n => branches.includes(n)) ?? branches[0] ?? ''
  const usual = { production: main('master', 'main'), develop: 'develop', feature: 'feature/', release: 'release/', hotfix: 'hotfix/', tag: '' }
  const [text, setText] = useState<Flow>(old ? { ...old, production: main(old.production, 'master', 'main') } : usual)
  const flow = Object.fromEntries(Object.entries(text).map(([key, value]) => [key, value.trim()])) as unknown as Flow
  const ready = flow.production && flow.develop && flow.develop !== flow.production && FLOW_KINDS.every(type => flow[type])
  const field = (key: keyof Flow, label: string) => (
    <Line label={label}><Input aria-label={label} value={text[key]} onChange={e => setText({ ...text, [key]: e.target.value })} /></Line>
  )
  return (
    <Modal title={t.flowTitle} note={t.flowHelp} onClose={onClose} onSubmit={() => { if (ready) onRun(flow) }}>
      <Line label={t.flowProduction}><Pick label={t.flowProduction} value={text.production} list={branches} onChange={production => setText({ ...text, production })} /></Line>
      {field('develop', t.flowDevelop)}
      <p className="text-muted-foreground">{t.flowPrefixes}</p>
      {FLOW_KINDS.map(type => <div key={type}>{field(type, t.flowBranch(type))}</div>)}
      {field('tag', t.flowTag)}
      <DialogFooter>
        <Button type="button" variant="outline" className="mr-auto" onClick={() => setText(usual)}>{t.useDefaults}</Button>
        <Close onClose={onClose} /><Button type="submit" disabled={!ready}>{t.ok}</Button>
      </DialogFooter>
    </Modal>
  )
}

/** `here` là nhánh đang đứng, `menu` là mọi việc của Git-flow. */
export function FlowNextDialog({ flow, here, menu, onStart, onFinish, onClose }: {
  flow: Flow; here: string | null; menu: MenuItem[]; onStart: (type: FlowKind) => void; onFinish: (type: FlowKind) => void; onClose: () => void
}) {
  const now = flowOf(flow, here ?? '')
  return (
    <Modal title={t.flowNextTitle} onClose={onClose} onSubmit={() => { if (now) onFinish(now.type) }}>
      {now && <><p>{t.flowNow(now.type, now.name)}</p><Button type="submit">{t.flowFinish(now.type)}</Button></>}
      <p>{t.flowNew}</p>
      {FLOW_KINDS.map(type => <Button key={type} type="button" variant="outline" onClick={() => onStart(type)}>{t.flowStart(type)}</Button>)}
      <DialogFooter><div className="mr-auto [&>button]:h-7"><Drop label={t.otherAction} items={menu} /></div><Close onClose={onClose} /></DialogFooter>
    </Modal>
  )
}

export function FlowStartDialog({ type, flow, branches, onRun, onClose }: {
  type: FlowKind; flow: Flow; branches: Branch[]; onRun: (name: string, start: string) => void; onClose: () => void
}) {
  const names = branches.map(b => b.name), usual = type === 'hotfix' ? flow.production : flow.develop
  const [text, setText] = useState('')
  const [from, setFrom] = useState(names.includes(usual) ? usual : names[0])
  const name = text.trim() && flow[type] + text.trim().replace(/\s+/g, '-'), start = branches.find(b => b.name === from)
  return (
    <Modal title={t.flowStartTitle(type)} onClose={onClose} onSubmit={() => { if (name && start) onRun(name, start.id) }}>
      <Line label={t.flowName}><Input aria-label={t.flowName} value={text} onChange={e => setText(e.target.value)} /></Line>
      <Line label={t.flowFrom}><Pick label={t.flowFrom} value={from} list={names} onChange={setFrom} /></Line>
      <Line label={t.branchName}><span className="min-w-0 truncate text-muted-foreground">{name}</span></Line>
      <DialogFooter><Close onClose={onClose} /><Button type="submit" disabled={!name || !start}>{t.ok}</Button></DialogFooter>
    </Modal>
  )
}

/** `list`: tên các nhánh loại này, bỏ chữ đứng đầu. `remote`: kho có chỗ để gửi lên. */
export function FlowFinishDialog({ type, flow, list, here, remote, onRun, onClose }: {
  type: FlowKind; flow: Flow; list: string[]; here?: string; remote: boolean; onRun: (how: Finish, push: boolean) => void; onClose: () => void
}) {
  const [name, setName] = useState(here ?? list[0])
  const [rebase, setRebase] = useState(false)
  const [marked, setMarked] = useState(true)
  const [message, setMessage] = useState('')
  const [gone, setGone] = useState(true)
  const [push, setPush] = useState(false)
  const { develop } = flow, production = type === 'feature' ? null : flow.production
  const branch = flow[type] + name, tag = production && marked ? flow.tag + name : null
  const steps = [
    rebase && t.stepRebase(branch, develop), production && t.stepMerge(branch, production), tag && t.stepTag(tag, production!), t.stepMerge(production ?? branch, develop),
    gone && t.stepDelete(branch), push && t.stepPush([production, develop, tag].filter(Boolean).join(', ')),
  ].filter(step => typeof step === 'string')
  return (
    <Modal title={t.flowFinishTitle(type)} onClose={onClose} onSubmit={() => onRun({ branch, production, develop, rebase, tag: tag ? { name: tag, message: message.trim() } : null, delete: gone }, push)}>
      <Line label={t.flowName}><Pick label={t.flowName} value={name} list={list} onChange={setName} /></Line>
      {!production && <Check checked={rebase} onChange={setRebase}>{t.rebaseOnDevelop}</Check>}
      {production && <>
        <Check checked={marked} onChange={setMarked}>{t.tagWith}</Check>
        <Input aria-label={t.tagNote} placeholder={t.tagNote} value={message} disabled={!marked} onChange={e => setMessage(e.target.value)} />
      </>}
      <p>{t.flowAfter}</p>
      <Check checked={gone} onChange={setGone}>{t.deleteBranchRun}</Check>
      {production && <Check checked={push} disabled={!remote} onChange={setPush}>{t.pushAfter}</Check>}
      <div className="rounded-md border bg-surface-2 px-3 py-2 text-muted-foreground">
        <p>{t.flowSteps}</p>
        <ol className="list-decimal pl-5">{steps.map(step => <li key={step}>{step}</li>)}</ol>
      </div>
      <DialogFooter><Close onClose={onClose} /><Button type="submit">{t.ok}</Button></DialogFooter>
    </Modal>
  )
}
