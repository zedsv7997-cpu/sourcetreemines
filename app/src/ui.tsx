import type { ComponentProps, KeyboardEvent, MouseEvent, ReactNode } from 'react'
import { useDefaultLayout } from 'react-resizable-panels'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger,
} from '@/components/ui/dropdown-menu'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable'
import { cn } from '@/lib/utils'
import { line } from './graph'

export const errorText = (e: unknown) => e instanceof Error ? e.message : String(e)

const dates = new Intl.DateTimeFormat('vi', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
export const formatDate = (iso: string) => dates.format(new Date(iso))

/** Git ghi "On nhánh: tên" hoặc "WIP on nhánh: commit"; chỉ lấy phần người dùng cần. */
export const stashName = (message: string) =>
  /^On [^:]+: (.+)/.exec(message)?.[1] ?? message.replace(/^WIP on ([^:]+): .*/, 'Chưa đặt tên, từ $1')

/** Hai ô có vách kéo được, app nhớ kích thước theo `id`. Ô thứ `fixed` giữ nguyên bề rộng khi đổi cỡ cửa sổ. */
export function Split({ id, vertical, fixed, size, min, children }: {
  id: string; vertical?: boolean; fixed: 0 | 1; size: number | string; min: number; children: [ReactNode, ReactNode]
}) {
  const saved = useDefaultLayout({ id })
  const panel = (n: 0 | 1) => (
    <ResizablePanel id={String(n)} minSize={n === fixed ? min : 160} defaultSize={n === fixed ? size : undefined}
      groupResizeBehavior={n === fixed ? 'preserve-pixel-size' : 'preserve-relative-size'}>
      {children[n]}
    </ResizablePanel>
  )
  return (
    <ResizablePanelGroup orientation={vertical ? 'vertical' : 'horizontal'} {...saved}>
      {panel(0)}<ResizableHandle />{panel(1)}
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

export type MenuItem = { label: string; run?: () => void; danger?: boolean; items?: MenuItem[] } | '-'
export interface MenuState { x: number; y: number; items: MenuItem[] }

export const MenuItems = ({ items }: { items: MenuItem[] }) => items.map((i, n) =>
  i === '-' ? <DropdownMenuSeparator key={n} />
  : i.items ? (
    <DropdownMenuSub key={n}>
      <DropdownMenuSubTrigger>{i.label}</DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="min-w-48"><MenuItems items={i.items} /></DropdownMenuSubContent>
    </DropdownMenuSub>
  ) : <DropdownMenuItem key={n} variant={i.danger ? 'destructive' : 'default'} onClick={i.run}>{i.label}</DropdownMenuItem>)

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

/** Trạm của một nhánh; nhánh đang đứng có vòng ngoài. */
export const Station = ({ color, here }: { color: number; here?: boolean }) => (
  <span aria-hidden className="m-1 size-2 shrink-0 rounded-full"
    style={{ background: line(color), ...(here && { outline: `1.5px solid ${line(color)}`, outlineOffset: 2 }) }} />
)

/** Số đếm nhỏ cạnh tên nút hoặc mục. */
export const Count = ({ children, className }: { children: ReactNode; className?: string }) => (
  <span className={cn('min-w-4.5 rounded-full bg-primary px-1.5 text-center text-[11px] leading-4.5 font-semibold text-primary-foreground tabular-nums', className)}>{children}</span>
)

const LETTERS: Record<string, [string, string]> = {
  A: ['Thêm mới', 'text-add'], '?': ['Chưa được Git theo dõi', 'text-add'], M: ['Đã sửa', 'text-muted-foreground'], T: ['Đổi kiểu file', 'text-muted-foreground'],
  D: ['Đã xóa', 'text-del'], R: ['Đổi tên', 'text-warn'], C: ['Bản sao', 'text-warn'], U: ['Xung đột', 'text-del'],
}

export function Letter({ code }: { code: string }) {
  const [title, color] = LETTERS[code] ?? [code, 'text-muted-foreground']
  return <span title={title} className={cn('w-4 shrink-0 text-center font-mono text-[12px] font-semibold', color)}>{code}</span>
}

/** Tên file trước, thư mục mờ phía sau. */
export function FilePath({ path, orig }: { path: string; orig?: string | null }) {
  const cut = path.lastIndexOf('/', path.length - 2) + 1
  const folder = orig ? `từ ${orig}` : path.slice(0, Math.max(0, cut - 1))
  return (
    <span className="min-w-0 flex-1 truncate" title={orig ? `${orig} → ${path}` : path}>
      {path.slice(cut)}{folder && <span className="ml-2 text-[12px] text-muted-foreground">{folder}</span>}
    </span>
  )
}
