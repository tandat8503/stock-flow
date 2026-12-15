import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Product, StockStatus } from '../types'
import { normalize } from '../lib/format'
import { STATUS_LABEL } from '../lib/stock'

export function Modal({ title, onClose, children, footer, className = '' }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; className?: string }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    document.body.classList.add('no-scroll')
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.classList.remove('no-scroll')
    }
  }, [onClose])
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${className}`} role="dialog" aria-label={title}>
        <header className="modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Đóng">✕</button>
        </header>
        <div className="modal-body">{children}</div>
        {footer && <footer className="modal-foot">{footer}</footer>}
      </div>
    </div>
  )
}

export function StatusBadge({ status }: { status: StockStatus }) {
  return <span className={`badge badge-${status}`}>{STATUS_LABEL[status]}</span>
}

export function SearchBox({ value, onChange, placeholder = 'Tìm tên hàng…' }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <div className="search">
      <span aria-hidden>⌕</span>
      <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />
      {value && <button className="icon-btn sm" onClick={() => onChange('')} aria-label="Xoá">✕</button>}
    </div>
  )
}

export function Chips<T extends string>({ options, value, onChange }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="chips">
      {options.map((o) => (
        <button key={o.value} className={`chip ${o.value === value ? 'on' : ''}`} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** Ô chọn mặt hàng có tìm kiếm không dấu (thay cho danh sách thả xuống của sheet). */
export function ProductPicker({ products, value, onChange, autoFocus }: { products: Product[]; value: number | null; onChange: (id: number | null) => void; autoFocus?: boolean }) {
  const selected = products.find((p) => p.id === value) ?? null
  const [q, setQ] = useState(selected?.name ?? '')
  const [open, setOpen] = useState(false)
  const [hi, setHi] = useState(0)
  const wrap = useRef<HTMLDivElement>(null)

  useEffect(() => setQ(selected?.name ?? ''), [selected?.name])
  useEffect(() => {
    const close = (e: MouseEvent) => !wrap.current?.contains(e.target as Node) && setOpen(false)
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])

  const list = useMemo(() => {
    const n = normalize(q.trim())
    if (!n || (selected && q === selected.name)) return products
    const terms = n.split(/\s+/)
    return products.filter((p) => {
      const hay = normalize(`${p.name} ${p.group}`)
      return terms.every((t) => hay.includes(t))
    })
  }, [q, products, selected])

  const pick = (p: Product) => {
    onChange(p.id!)
    setQ(p.name)
    setOpen(false)
  }

  return (
    <div className="picker" ref={wrap}>
      <input
        value={q}
        autoFocus={autoFocus}
        placeholder="Gõ để tìm, vd: tan 10, dan nn…"
        onFocus={(e) => {
          setOpen(true)
          e.target.select()
        }}
        onChange={(e) => {
          setQ(e.target.value)
          setOpen(true)
          setHi(0)
          if (selected && e.target.value !== selected.name) onChange(null)
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') setHi((h) => Math.min(h + 1, list.length - 1))
          else if (e.key === 'ArrowUp') setHi((h) => Math.max(h - 1, 0))
          else if (e.key === 'Enter' && open && list[hi]) {
            e.preventDefault()
            pick(list[hi])
          }
        }}
      />
      {open && (
        <ul className="picker-list">
          {list.length === 0 && <li className="muted">Không có mặt hàng phù hợp</li>}
          {list.slice(0, 60).map((p, i) => (
            <li key={p.id} className={i === hi ? 'hi' : ''} onMouseDown={(e) => { e.preventDefault(); pick(p) }}>
              <span>{p.name}</span>
              <small>{p.group} · {p.unit}</small>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>
}

/**
 * Ô chọn ngày hiển thị gọn dd/mm/yyyy (Safari iPhone hiển thị ngày rất dài và tràn ô).
 * Ô date gốc nằm trong suốt phía trên → chạm vào vẫn mở bộ chọn ngày của máy.
 */
export function DateInput({ value, onChange, className = '' }: { value: string; onChange: (v: string) => void; className?: string }) {
  const [y, m, d] = (value || '').split('-')
  return (
    <span className={`date-input ${className}`}>
      <span className="date-text">{value ? `${d}/${m}/${y}` : 'Chọn ngày'}</span>
      <span className="date-ico" aria-hidden>▾</span>
      <input
        type="date"
        value={value}
        onChange={(e) => e.target.value && onChange(e.target.value)}
        onClick={(e) => {
          try {
            ;(e.currentTarget as HTMLInputElement & { showPicker?: () => void }).showPicker?.()
          } catch {
            /* trình duyệt không hỗ trợ showPicker */
          }
        }}
      />
    </span>
  )
}
