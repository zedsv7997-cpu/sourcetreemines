import { useEffect, useRef, type MouseEvent, type ReactNode } from 'react'

export const errorText = (e: unknown) => e instanceof Error ? e.message : String(e)

const dates = new Intl.DateTimeFormat('vi', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
export const formatDate = (iso: string) => dates.format(new Date(iso))

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current!.showModal()
    ref.current!.querySelector<HTMLElement>('[data-focus]')?.focus()
  }, [])
  return (
    <dialog ref={ref} aria-label={title} className="w-[30rem] max-w-[90vw]" onCancel={e => { e.preventDefault(); onClose() }}>
      <h2 className="px-5 pt-4 text-[15px] font-semibold">{title}</h2>
      <div className="px-5 pt-3 pb-4 flex flex-col gap-3">{children}</div>
    </dialog>
  )
}

export const Buttons = ({ children }: { children: ReactNode }) => <div className="flex justify-end gap-2 pt-1">{children}</div>

export interface MenuItem { label: string; run: () => void; danger?: boolean }
export interface MenuState { x: number; y: number; items: MenuItem[] }

export function menuAt(e: MouseEvent, items: MenuItem[]): MenuState {
  e.preventDefault()
  e.stopPropagation()
  return { x: e.clientX, y: e.clientY, items }
}

export function Menu({ menu, onClose }: { menu: MenuState; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current!
    const { width, height } = el.getBoundingClientRect()
    el.style.left = `${Math.max(4, Math.min(menu.x, innerWidth - width - 4))}px`
    el.style.top = `${Math.max(4, Math.min(menu.y, innerHeight - height - 4))}px`
    el.querySelector('button')?.focus()
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    addEventListener('keydown', key)
    addEventListener('blur', onClose)
    return () => { removeEventListener('keydown', key); removeEventListener('blur', onClose) }
  }, [menu, onClose])
  return (
    <div className="fixed inset-0 z-10" onClick={onClose} onContextMenu={e => { e.preventDefault(); onClose() }}>
      <div ref={ref} role="menu" className="absolute min-w-48 max-w-96 py-1 bg-bg border border-line rounded-md shadow-xl">
        {menu.items.map(i => (
          <button key={i.label} role="menuitem" onClick={i.run}
            className={`block w-full text-left px-3 py-1.5 truncate hover:bg-hover focus:bg-hover outline-none ${i.danger ? 'text-del' : ''}`}>
            {i.label}
          </button>
        ))}
      </div>
    </div>
  )
}

const LETTERS: Record<string, [string, string]> = {
  A: ['Thêm mới', 'text-add'], '?': ['Chưa được Git theo dõi', 'text-add'], M: ['Đã sửa', 'text-accent'], T: ['Đổi kiểu file', 'text-accent'],
  D: ['Đã xóa', 'text-del'], R: ['Đổi tên', 'text-warn'], C: ['Bản sao', 'text-warn'], U: ['Xung đột', 'text-del'],
}

export function Letter({ code }: { code: string }) {
  const [title, color] = LETTERS[code] ?? [code, 'text-mute']
  return <span title={title} className={`w-3 shrink-0 text-center font-mono font-bold ${color}`}>{code}</span>
}

/** Tên file luôn thấy; thư mục dài thì cắt phần đầu. */
export function FilePath({ path, orig }: { path: string; orig?: string | null }) {
  const cut = path.lastIndexOf('/', path.length - 2) + 1
  return (
    <span className="flex min-w-0 flex-1" title={orig ? `${orig} → ${path}` : path}>
      <span className="truncate text-mute shrink">{path.slice(0, cut)}</span>
      <span className="truncate shrink-0 max-w-full">{path.slice(cut)}</span>
    </span>
  )
}
