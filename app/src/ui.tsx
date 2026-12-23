import { useId, useLayoutEffect, useState, type ComponentProps, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { usePanelRef } from 'react-resizable-panels'
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from '@/components/ui/dropdown-menu'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable'
import { cn } from '@/lib/utils'
import { known, lang, t } from './text'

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

const time = { day: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' } as const
const dates = { vi: new Intl.DateTimeFormat('vi', { ...time, month: '2-digit' }), en: new Intl.DateTimeFormat('en-GB', { ...time, month: 'short' }) }
export const formatDate = (iso: string) => dates[lang].format(new Date(iso))

/** Bộ định dạng tiếng Việt ghi ngày không có năm là 16-12, nên ngày mượn của tiếng Anh để ra 16/12. */
const short = (weekday: Intl.DateTimeFormat, month: '2-digit' | 'short') => ({
  weekday, time: new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' }),
  date: new Intl.DateTimeFormat('en-GB', { day: '2-digit', month }), full: new Intl.DateTimeFormat('en-GB', { day: '2-digit', month, year: 'numeric' }),
})
const shorts = { vi: short(new Intl.DateTimeFormat('vi', { weekday: 'long' }), '2-digit'), en: short(new Intl.DateTimeFormat('en-GB', { weekday: 'short' }), 'short') }
const dayNumber = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5

/** Cho danh sách: hôm nay thì ghi giờ, trong tuần thì ghi thứ, cũ hơn thì ghi ngày. */
export function formatWhen(iso: string, now = new Date()): string {
  const d = new Date(iso), ago = dayNumber(now) - dayNumber(d)
  if (ago === 1) return t.yesterday
  const kind = ago === 0 ? 'time' : ago > 1 && ago < 7 ? 'weekday' : d.getFullYear() === now.getFullYear() ? 'date' : 'full'
  return shorts[lang][kind].format(d)
}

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

/** Danh sách chọn một dòng; mũi tên lên/xuống chuyển dòng. */
export function List(props: ComponentProps<'div'>) {
  const move = (e: KeyboardEvent<HTMLElement>) => {
    if (e.target !== e.currentTarget || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return
    e.preventDefault()
    const rows = [...e.currentTarget.querySelectorAll<HTMLElement>('[role=option]')]
    const at = rows.findIndex(r => r.getAttribute('aria-selected') === 'true')
    const next = rows[e.key === 'ArrowDown' ? at + 1 : Math.max(0, at - 1)]
    next?.click()
    next?.scrollIntoView({ block: 'nearest' })
  }
  return <div role="listbox" tabIndex={0} onKeyDown={move} {...props} />
}

export type MenuItem = { label: string; run?: () => void; danger?: boolean; disabled?: boolean; checked?: boolean; items?: MenuItem[] } | '-'
export interface MenuState { x: number; y: number; items: MenuItem[] }

export const MenuItems = ({ items }: { items: MenuItem[] }) => items.map((i, n) =>
  i === '-' ? <DropdownMenuSeparator key={n} />
  : i.items ? (
    <DropdownMenuSub key={n}>
      <DropdownMenuSubTrigger>{i.label}</DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="min-w-48"><MenuItems items={i.items} /></DropdownMenuSubContent>
    </DropdownMenuSub>
  ) : i.checked !== undefined ? <DropdownMenuCheckboxItem key={n} checked={i.checked} closeOnClick onClick={i.run}>{i.label}</DropdownMenuCheckboxItem>
  : <DropdownMenuItem key={n} variant={i.danger ? 'destructive' : 'default'} disabled={i.disabled} onClick={i.run}>{i.label}</DropdownMenuItem>)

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
  return <div {...props} onContextMenu={open}>{children}{menu && <PointerMenu menu={menu} onClose={() => setMenu(null)} />}</div>
}

/** Chấm màu của một nhánh. */
export const Dot = ({ color }: { color: string }) => <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: color }} />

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

/** Tệp mới, sửa hay xóa dạng nhãn gọn dễ nhìn. */
export function Kind({ code }: { code: string }) {
  const [word, title] = t.kinds[code] ?? [code, code]
  return <span title={title} className={cn('shrink-0 rounded-md px-1.5 py-0.25 text-[11px] font-semibold', COLORS[code] ?? 'bg-muted text-muted-foreground')}>{word}</span>
}

/** Tên file trước, thư mục mờ phía sau. */
export function FilePath({ path, orig, className }: { path: string; orig?: string | null; className?: string }) {
  const cut = path.lastIndexOf('/', path.length - 2) + 1
  const folder = orig ? t.fromPath(orig) : path.slice(0, Math.max(0, cut - 1))
  return (
    <span className="min-w-0 flex-1 truncate" title={orig ? `${orig} → ${path}` : path}>
      <span className={className}>{path.slice(cut)}</span>{folder && <span className="ml-2.25 text-[12px] text-faint">{folder}</span>}
    </span>
  )
}
