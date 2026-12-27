import { ArrowRight, ChevronDown, CircleAlert, Copy, FileQuestion, GitBranch, Minus, Pencil, Plus, Search, Tag, X, type LucideIcon } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState, type ComponentProps, type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { usePanelRef } from 'react-resizable-panels'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuSub, DropdownMenuSubContent,
  DropdownMenuSubTrigger, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable'
import { cn } from '@/lib/utils'
import { known, t } from './text'

export const folder = (path: string) => path.split('/').filter(Boolean).at(-1) ?? path
/** Các phần mở rộng, không lặp lại. Tệp không có thì là `undefined`. */
export const extensionsOf = (paths: string[]) => [...new Set(paths.map(p => /[^/]\.([^./]+)$/.exec(p)?.[1]))]

/** Ký tự điều khiển chiều chữ làm code hoặc cài đặt hiện ra khác với thứ sẽ chạy, nên hiện mã của nó. */
export const plain = (text: string) => text.replace(/[\u202a-\u202e\u2066-\u2069]/g, c => `[U+${c.charCodeAt(0).toString(16).toUpperCase()}]`)

export const rawError = (e: unknown) => e instanceof Error ? e.message : String(e)

/** Lỗi do phần Rust tự báo là "MÃ" hoặc "MÃ<tab>tham số", ở đây dịch ra chữ. Còn lại là nguyên văn của Git. */
export function errorText(e: unknown): string {
  const raw = rawError(e)
  const [code, arg = ''] = raw.split('\t')
  return Object.hasOwn(t.errors, code) ? t.errors[code as keyof typeof t.errors](arg) : raw
}

/** Lỗi hay gặp của Git thì giải thích trước, nguyên văn thu gọn bên dưới; lỗi khác thì hiện thẳng nguyên văn. */
export function ErrorBody({ error, hint }: { error: string; hint?: string }) {
  const own = errorText(error)
  if (own !== error) return <p className="select-text">{own}</p>
  const why = known(error)
  const say = hint ?? (why && t.hints[why])
  const raw = <pre className="mt-1 max-h-40 overflow-y-auto font-mono text-[12px] whitespace-pre-wrap select-text">{error}</pre>
  if (!say) return raw
  return <><p className="select-text">{say}</p><details className="mt-1"><summary className="w-fit text-muted-foreground">{t.details}</summary>{raw}</details></>
}

const date = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
/** Ngày của Git tính bằng giây. */
export const formatDate = (at: number) => date.format(at * 1000)

/** Ngày ở History, viết như Sourcetree: "23 Dec 2026 22:01". */
const short = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })
const long = new Intl.DateTimeFormat('en-US', { dateStyle: 'full', timeStyle: 'medium' })
export const gitDate = (at: number) => short.format(at * 1000).replace(',', '')
export const longDate = (at: number) => long.format(at * 1000).replace(' at ', ' ')

/** Git ghi "On nhánh: tên" hoặc "WIP on nhánh: commit"; chỉ lấy phần người dùng cần. */
export const stashName = (message: string) =>
  /^On [^:]+: (.+)/.exec(message)?.[1] ?? message.replace(/^WIP on ([^:]+): .*/, (_, branch) => t.unnamedStash(branch === '(no branch)' ? null : branch))

/** Hai ô có vách kéo được. Ô thứ `fixed` giữ nguyên cỡ khi đổi cỡ cửa sổ, app nhớ cỡ của nó theo `id`; `min`, `rest` là cỡ nhỏ nhất của nó và của ô kia. */
export function Split({ id, vertical, fixed, size, min, rest = 160, seamless, children }: {
  id: string; vertical?: boolean; fixed: 0 | 1; size: number; min: number; rest?: number; seamless?: boolean; children: [ReactNode, ReactNode]
}) {
  const key = `size-${id}`, own = usePanelRef()
  const panel = (n: 0 | 1) => (
    <ResizablePanel id={String(n)} panelRef={n === fixed ? own : undefined} minSize={n === fixed ? min : rest} defaultSize={n === fixed ? size : undefined}
      groupResizeBehavior={n === fixed ? 'preserve-pixel-size' : 'preserve-relative-size'}>
      {children[n]}
    </ResizablePanel>
  )
  // Nhớ bằng điểm ảnh, vì nhớ phần trăm thì kéo lúc phóng to, lần sau mở cửa sổ nhỏ là ô bị bóp lại.
  // Cửa sổ nhỏ có thể không đủ chỗ cho cỡ đã nhớ, nên mỗi lần đổi cỡ cửa sổ lại đặt lại.
  useLayoutEffect(() => {
    const restore = () => own.current!.resize(Number(localStorage.getItem(key)) || size)
    restore()
    window.addEventListener('resize', restore)
    return () => window.removeEventListener('resize', restore)
  }, [])
  // Lúc thư viện báo thì ô chưa kịp đổi cỡ, nên khung hình sau mới đo.
  const save = () => requestAnimationFrame(() => localStorage.setItem(key, String(own.current!.getSize().inPixels)))
  return (
    <ResizablePanelGroup orientation={vertical ? 'vertical' : 'horizontal'} onLayoutChanged={(_, change) => { if (change.isUserInteraction) save() }}>
      {panel(0)}<ResizableHandle className={seamless ? 'w-1 bg-transparent hover:bg-primary/25 data-[separator=active]:bg-primary/40' : undefined} />{panel(1)}
    </ResizablePanelGroup>
  )
}

/** Mũi tên lên/xuống chuyển dòng như bấm vào dòng đó, giữ Shift thì như Shift và bấm. Danh sách chọn được nhiều dòng thì đánh dấu dòng bấm gần nhất bằng `data-at`. */
export function List(props: ComponentProps<'div'>) {
  const move = (e: KeyboardEvent<HTMLElement>) => {
    if (e.target !== e.currentTarget || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return
    e.preventDefault()
    const rows = [...e.currentTarget.querySelectorAll<HTMLElement>('[role=option]')]
    const last = rows.findIndex(r => r.dataset.at), at = last < 0 ? rows.findIndex(r => r.getAttribute('aria-selected') === 'true') : last
    const next = rows[e.key === 'ArrowDown' ? at + 1 : Math.max(0, at - 1)]
    next?.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: e.shiftKey }))
    next?.scrollIntoView({ block: 'nearest' })
  }
  return <div role="listbox" tabIndex={0} onKeyDown={move} {...props} />
}

/** Các hàm này giữ nguyên qua mọi lần vẽ mà vẫn chạy bản mới nhất, để phần nhận chúng (`memo`) khỏi vẽ lại theo. */
export function useSteady<T extends object>(latest: T): T {
  const ref = useRef(latest)
  useLayoutEffect(() => { ref.current = latest })
  const [steady] = useState(() => Object.fromEntries(Object.keys(latest).map(name => [name, (...args: unknown[]) => (ref.current as Record<string, (...args: unknown[]) => unknown>)[name](...args)])))
  return steady as T
}

/** Giữ phím mũi tên là lướt qua vài chục dòng mỗi giây: đang lướt thì dừng lại mới chạy `run`, không thì chạy ngay. Trả về cách hủy. */
export function useSettled() {
  const last = useRef(-Infinity)
  return (run: () => void) => {
    const rushed = performance.now() - last.current < 100
    last.current = performance.now()
    if (!rushed) run()
    const timer = rushed ? setTimeout(run, 100) : undefined
    return () => clearTimeout(timer)
  }
}

const ROW = 24
const CHUNK = 30

/** Các dòng tệp trong một khung cuộn. Có khi tới hàng nghìn tệp nên chỉ vẽ quanh chỗ đang xem, như danh sách commit ở History.
 * Dòng đang xem, hai dòng cạnh nó và hai đầu danh sách thì luôn vẽ, vì `List` tìm dòng kế tiếp trong số các dòng đã vẽ. */
export function Rows<T>({ items, at, children }: { items: T[]; at: number; children: (item: T, style: CSSProperties) => ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const [chunk, setChunk] = useState(0)
  const sync = () => {
    const above = box.current!.parentElement!.getBoundingClientRect().top - box.current!.getBoundingClientRect().top
    setChunk(Math.max(0, Math.floor(above / ROW / CHUNK)))
  }
  // Phần đứng trên danh sách này dài ra hay ngắn lại thì chỗ đang thấy cũng đổi.
  useLayoutEffect(sync)
  useEffect(() => {
    const scroller = box.current!.parentElement!
    scroller.addEventListener('scroll', sync)
    return () => scroller.removeEventListener('scroll', sync)
  }, [])
  const from = (chunk - 1) * CHUNK, to = (chunk + 6) * CHUNK, always = [0, at - 1, at, at + 1, items.length - 1]
  return (
    <div ref={box} className="relative" style={{ height: items.length * ROW }}>
      {items.flatMap((item, i) => (i >= from && i < to) || always.includes(i) ? [children(item, { position: 'absolute', top: i * ROW, width: '100%', height: ROW })] : [])}
    </div>
  )
}

/** `onMenu`: chuột phải vào chính mục này. `keys`: phím tắt, viết như Sourcetree, ví dụ "Shift+Ctrl+P". */
export type MenuItem = { label: string; keys?: string; run?: () => void; danger?: boolean; disabled?: boolean; checked?: boolean; items?: MenuItem[]; onMenu?: (e: MouseEvent) => void } | '-'
export interface MenuState { x: number; y: number; items: MenuItem[] }

const Keys = ({ children }: { children?: string }) => children && <DropdownMenuShortcut className="pl-6 text-[11px] tracking-normal" aria-hidden>{children}</DropdownMenuShortcut>
const spoken = (keys?: string) => keys?.replace('Ctrl', 'Control')

export const MenuItems = ({ items }: { items: MenuItem[] }) => items.map((i, n) =>
  i === '-' ? <DropdownMenuSeparator key={n} />
  : i.items ? (
    <DropdownMenuSub key={n}>
      <DropdownMenuSubTrigger aria-keyshortcuts={spoken(i.keys)} className={i.keys && '[&>svg]:ml-0'}>{i.label}<Keys>{i.keys}</Keys></DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="min-w-48"><MenuItems items={i.items} /></DropdownMenuSubContent>
    </DropdownMenuSub>
  ) : i.checked !== undefined ? <DropdownMenuCheckboxItem key={n} checked={i.checked} closeOnClick onClick={i.run}>{i.label}</DropdownMenuCheckboxItem>
  : <DropdownMenuItem key={n} variant={i.danger ? 'destructive' : 'default'} disabled={i.disabled} aria-keyshortcuts={spoken(i.keys)} onClick={i.run} onContextMenu={i.onMenu}>{i.label}<Keys>{i.keys}</Keys></DropdownMenuItem>)

/** Ô nhập và Windows tự làm các phím này, menu chỉ ghi cho biết. */
const BUILT_IN = ['Ctrl+X', 'Ctrl+C', 'Ctrl+V', 'Ctrl+A', 'Alt+F4']
const SIGNS: Record<string, string> = { Equal: 'Plus', NumpadAdd: 'Plus', Minus: 'Minus', NumpadSubtract: 'Minus' }
/** Số, cộng, trừ thì xem phím nào được bấm, vì giữ Shift hay gõ tiếng Việt là ra chữ khác. */
function pressed({ key, code, shiftKey, ctrlKey, altKey }: globalThis.KeyboardEvent) {
  const name = /^Digit(\d)$/.exec(code)?.[1] ?? SIGNS[code] ?? (key.length === 1 ? key.toUpperCase() : key)
  return [shiftKey && 'Shift', ctrlKey && 'Ctrl', altKey && 'Alt', name].filter(Boolean).join('+')
}

/** Bấm phím tắt của một mục cũng như bấm vào mục đó. Đang có hộp thoại, menu hoặc việc chạy dở thì thôi. */
export function useKeys(items: MenuItem[]) {
  useEffect(() => {
    const press = (e: globalThis.KeyboardEvent) => {
      const keys = pressed(e), item = items.find(i => i !== '-' && i.keys === keys)
      if (!item || item === '-' || BUILT_IN.includes(keys)) return
      e.preventDefault()
      if (!e.repeat && !item.disabled && !document.querySelector('[role=dialog], [role=alertdialog], [role=menu], fieldset:disabled')) item.run?.()
    }
    addEventListener('keydown', press)
    return () => removeEventListener('keydown', press)
  })
}

/** Nút thả xuống trông như ô chọn. */
export const Drop = ({ label, items }: { label: string; items: MenuItem[] }) => (
  <DropdownMenu>
    <DropdownMenuTrigger render={<Button variant="outline" size="sm" className="shrink-0 gap-2" />}>{label}<ChevronDown aria-hidden /></DropdownMenuTrigger>
    <DropdownMenuContent className="w-auto min-w-32"><MenuItems items={items} /></DropdownMenuContent>
  </DropdownMenu>
)

export function SearchBox({ value, onChange, label = t.search, className, ...props }: {
  value: string; onChange: (value: string) => void; label?: string
} & Omit<ComponentProps<'input'>, 'value' | 'onChange'>) {
  return (
    <div className={cn('flex h-6 items-center gap-2 border border-input bg-background px-1.5 focus-within:border-primary', className)}>
      <input type="text" value={value} onChange={e => onChange(e.target.value)} placeholder={label} aria-label={label} className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-faint" {...props} />
      {value ? (
        <button type="button" onClick={() => onChange('')} aria-label={t.clearSearch} title={t.clearSearch} className="text-faint hover:text-foreground"><X className="size-3.5" aria-hidden /></button>
      ) : <Search className="size-3.5 shrink-0 text-faint" aria-hidden />}
    </div>
  )
}

/** Nhãn nhánh hoặc thẻ kiểu Sourcetree: ô vuông có hình, rồi tới tên. Màu `--c` do chỗ dùng đặt. */
export const BranchLabel = ({ name, tag, title = name, style }: { name: string; tag?: boolean; title?: string; style?: CSSProperties }) => (
  <span className="flex h-4.25 max-w-44 min-w-10 shrink items-center border bg-surface-2 pr-1.5 text-[11.5px] font-normal text-foreground" title={title} style={style}>
    <span className={cn('grid h-full w-4.25 shrink-0 place-items-center', tag ? 'bg-muted text-muted-foreground' : 'bg-(--c,var(--primary)) text-on-line')}>{tag ? <Tag className="size-2.75" aria-hidden /> : <GitBranch className="size-2.75" aria-hidden />}</span>
    <span className="truncate pl-1">{name}</span>
  </span>
)

/** Vòng tròn đánh dấu nhánh đang đứng. */
export const Ring = () => <span className="size-2.25 shrink-0 rounded-full border-2 border-(--here)" aria-hidden />

export type Sort = 'status' | 'path'
const ORDER = 'UAMTDRC?'
/** Xếp tệp theo trạng thái như Sourcetree, hoặc theo đường dẫn. App nhớ lựa chọn. */
export function useSort([status, path]: [string, string]) {
  const [sort, set] = useState<Sort>(() => localStorage.getItem('sort') === 'path' ? 'path' : 'status')
  const change = (s: Sort) => { localStorage.setItem('sort', s); set(s) }
  const order = sort === 'status' ? ORDER : ''
  return {
    sort, order,
    menu: <Drop label={sort === 'status' ? status : path} items={[
      { label: status, checked: sort === 'status', run: () => change('status') }, { label: path, checked: sort === 'path', run: () => change('path') },
    ]} />,
    sorted: <T extends { path: string }>(files: T[], code: (f: T) => string) =>
      [...files].sort((a, b) => order.indexOf(code(a)) - order.indexOf(code(b)) || (a.path < b.path ? -1 : 1)),
  }
}

/** Menu mở ngay tại con trỏ. */
export function PointerMenu({ menu, onClose }: { menu: MenuState; onClose: () => void }) {
  return (
    <DropdownMenu open onOpenChange={open => { if (!open) onClose() }}>
      <DropdownMenuContent className="w-auto max-w-96 min-w-56" sideOffset={0}
        anchor={{ getBoundingClientRect: () => new DOMRect(menu.x, menu.y, 0, 0) }}>
        <MenuItems items={menu.items} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function menuAt(e: MouseEvent, items: MenuItem[]): MenuState {
  e.preventDefault()
  e.stopPropagation()
  return { x: e.clientX, y: e.clientY, items }
}

/** Ô nhập dùng gần nhất: mở menu Edit thì con trỏ đã rời khỏi ô đó. */
let field: HTMLInputElement | HTMLTextAreaElement | null = null

export function editMenu(): MenuItem[] {
  const box = () => field?.isConnected ? field : null
  const type = (command: string, text?: string) => { box()?.focus(); document.execCommand(command, false, text) }
  const copy = () => {
    const b = box()
    return navigator.clipboard.writeText(b ? b.value.slice(b.selectionStart ?? 0, b.selectionEnd ?? 0) : String(getSelection()))
  }
  return [
    { label: t.cutText, keys: 'Ctrl+X', run: () => { if (box()) copy().then(() => type('delete')) } },
    { label: t.copyText, keys: 'Ctrl+C', run: () => { copy() } },
    { label: t.pasteText, keys: 'Ctrl+V', run: () => { navigator.clipboard.readText().then(text => { if (box()) type('insertText', text) }) } },
    '-', { label: t.selectAll, keys: 'Ctrl+A', run: () => { box()?.focus(); box()?.select() } },
  ]
}

/** Chuột phải vào ô nhập hoặc chữ đang bôi: cắt, chép, dán. Thay cho menu của trình duyệt, vốn có mục tải lại trang và theo ngôn ngữ Windows. */
export function TextMenu({ children, ...props }: ComponentProps<'div'>) {
  const [menu, setMenu] = useState<MenuState | null>(null)
  const open = (e: MouseEvent) => {
    const box = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement ? e.target : null
    const picked = box ? box.value.slice(box.selectionStart ?? 0, box.selectionEnd ?? 0) : String(getSelection())
    // Sửa qua execCommand để Ctrl+Z vẫn hoàn lại được.
    const type = (command: string, text?: string) => { box!.focus(); document.execCommand(command, false, text) }
    const copy = () => navigator.clipboard.writeText(picked)
    const m = menuAt(e, [
      ...(box && picked ? [{ label: t.cutText, run: () => { copy().then(() => type('delete')) } }] : []),
      ...(picked ? [{ label: t.copyText, run: () => { copy() } }] : []),
      ...(box ? [{ label: t.pasteText, run: () => { navigator.clipboard.readText().then(text => type('insertText', text)) } }] : []),
    ])
    if (m.items.length) setMenu(m)
  }
  return <div {...props} onContextMenu={open} onFocus={e => { if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) field = e.target }}>{children}{menu && <PointerMenu menu={menu} onClose={() => setMenu(null)} />}</div>
}

/** Biểu tượng TreeMine: cây phân nhánh Git với đỉnh tinh thể. */
export function AppLogo({ className }: { className?: string }) {
  const uid = useId()
  return (
    <svg viewBox="0 0 512 512" aria-hidden className={cn('shrink-0', className)}>
      <defs>
        <linearGradient id={`${uid}-bg`} x1="48" y1="24" x2="464" y2="488" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#17153b" />
          <stop offset="50%" stopColor="#3730a3" />
          <stop offset="100%" stopColor="#6366f1" />
        </linearGradient>
        <linearGradient id={`${uid}-l`} x1="154" y1="210" x2="256" y2="344" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#6ee7b7" />
          <stop offset="100%" stopColor="#10b981" />
        </linearGradient>
        <linearGradient id={`${uid}-r`} x1="358" y1="176" x2="256" y2="304" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#7dd3fc" />
          <stop offset="100%" stopColor="#0ea5e9" />
        </linearGradient>
      </defs>
      <rect x="8" y="8" width="496" height="496" rx="116" fill={`url(#${uid}-bg)`} />
      <path d="M256 348 C256 284 156 288 156 238" fill="none" stroke={`url(#${uid}-l)`} strokeWidth="28" strokeLinecap="round" />
      <path d="M256 306 C256 244 356 248 356 202" fill="none" stroke={`url(#${uid}-r)`} strokeWidth="28" strokeLinecap="round" />
      <path d="M256 376 L256 176" fill="none" stroke="#ffffff" strokeWidth="28" strokeLinecap="round" />
      <circle cx="256" cy="398" r="28" fill="#231f63" stroke="#ffffff" strokeWidth="20" />
      <circle cx="156" cy="212" r="28" fill="#231f63" stroke="#6ee7b7" strokeWidth="20" />
      <circle cx="356" cy="176" r="28" fill="#231f63" stroke="#7dd3fc" strokeWidth="20" />
      <polygon points="256,74 302,122 256,170 210,122" fill="#c7d2fe" />
      <polygon points="256,74 256,170 210,122" fill="#ffffff" />
      <polygon points="256,74 302,122 256,126 210,122" fill="#ffffff" fillOpacity="0.45" />
    </svg>
  )
}

const COLORS: Record<string, string> = {
  A: 'bg-add-soft text-add',
  '?': 'bg-add-soft text-add',
  M: 'bg-primary-soft text-primary',
  D: 'bg-del-soft text-del',
  U: 'bg-del-soft text-del',
}

const ICONS: Record<string, LucideIcon> = { A: Plus, '?': FileQuestion, M: Pencil, T: Pencil, D: Minus, R: ArrowRight, C: Copy, U: CircleAlert }

/** Tệp mới, sửa hay xóa: biểu tượng đầu dòng như Sourcetree. */
export function Kind({ code }: { code: string }) {
  const name = t.kinds[code] ?? code, Icon = ICONS[code] ?? Pencil
  return <span role="img" aria-label={name} title={name} className={cn('grid size-4 shrink-0 place-items-center rounded-sm', COLORS[code] ?? 'bg-muted text-muted-foreground')}><Icon className="size-3" aria-hidden /></span>
}

/** Đường dẫn đầy đủ như Sourcetree; tệp đổi tên thì kèm tên cũ. */
export function FilePath({ path, orig }: { path: string; orig?: string | null }) {
  return (
    <span className="min-w-0 flex-1 truncate" title={orig ? `${orig} → ${path}` : path}>
      <span>{path}</span>{orig && <span className="ml-2 text-faint">{t.fromPath(orig)}</span>}
    </span>
  )
}
