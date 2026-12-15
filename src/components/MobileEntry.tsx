/**
 * Tạo phiếu Xuất / Nhập kho trên điện thoại: 1 màn hình cho cả phiếu.
 *  1. Chọn ngày + khách (chỉ 1 lần cho cả phiếu)
 *  2. Gõ tìm hàng → chạm để thêm (thấy luôn tồn)
 *  3. Chỉnh số lượng bằng nút − / + hoặc gõ số
 *  4. Lưu cả phiếu
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Issue, MovementKind, Product, Receipt } from '../types'
import { fmtDate, fmtKg, fmtQty, normalize, parseQty, todayISO } from '../lib/format'
import { saveMovement } from '../lib/repo'
import { Modal } from './ui'

interface Line {
  key: string
  productId: number
  qty: string
  kg: string
  note: string
  more: boolean // đang mở phần kg / ghi chú
}
interface Draft {
  date: string
  party: string
  lines: Line[]
}

const uid = () => Math.random().toString(36).slice(2, 9)

export default function MobileEntry({
  kind,
  products,
  stockById,
  onClose,
}: {
  kind: MovementKind
  products: Product[]
  stockById: Map<number, number>
  onClose: () => void
}) {
  const key = `stock-flow.mobile-${kind}`
  const isIssue = kind === 'issue'
  const [draft, setDraft] = useState<Draft>(() => {
    try {
      const d = JSON.parse(localStorage.getItem(key) ?? 'null') as Draft | null
      if (d?.lines) return d
    } catch {
      /* bỏ qua */
    }
    return { date: todayISO(), party: '', lines: [] }
  })
  const [q, setQ] = useState('')
  const [searching, setSearching] = useState(draft.lines.length === 0)
  const [saving, setSaving] = useState(false)
  const qtyRefs = useRef(new Map<string, HTMLInputElement>())
  const pendingFocus = useRef<string | null>(null)

  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(draft))
    } catch {
      /* bỏ qua */
    }
  }, [draft, key])

  useEffect(() => {
    if (pendingFocus.current) {
      const el = qtyRefs.current.get(pendingFocus.current)
      el?.focus()
      el?.select()
      el?.scrollIntoView({ block: 'center', behavior: 'smooth' })
      pendingFocus.current = null
    }
  })

  const pMap = useMemo(() => new Map(products.map((p) => [p.id!, p])), [products])

  const results = useMemo(() => {
    const n = normalize(q.trim())
    if (!n) return products
    const terms = n.split(/\s+/)
    return products
      .filter((p) => terms.every((t) => normalize(`${p.name} ${p.group}`).includes(t)))
      .sort((a, b) => Number(!normalize(a.name).startsWith(n)) - Number(!normalize(b.name).startsWith(n)))
  }, [q, products])

  const setLine = (k: string, patch: Partial<Line>) =>
    setDraft((d) => ({ ...d, lines: d.lines.map((l) => (l.key === k ? { ...l, ...patch } : l)) }))

  const addProduct = (p: Product) => {
    const existing = draft.lines.find((l) => l.productId === p.id)
    if (existing) {
      pendingFocus.current = existing.key
    } else {
      const k = uid()
      pendingFocus.current = k
      setDraft((d) => ({ ...d, lines: [...d.lines, { key: k, productId: p.id!, qty: '', kg: '', note: '', more: false }] }))
    }
    setQ('')
    setSearching(false)
  }

  const step = (l: Line, delta: number) => {
    const v = Math.max(0, (parseQty(l.qty) ?? 0) + delta)
    setLine(l.key, { qty: v ? fmtQty(v) : '' })
  }

  // Tồn còn lại sau phiếu (tính dồn nếu cùng 1 hàng)
  const leftOf = (l: Line) => {
    const cur = stockById.get(l.productId) ?? 0
    const q = parseQty(l.qty) ?? 0
    return isIssue ? cur - q : cur + q
  }

  const valid = draft.lines.filter((l) => (parseQty(l.qty) ?? 0) > 0 || (parseQty(l.kg) ?? 0) > 0)

  const save = async () => {
    if (!valid.length || saving) return
    setSaving(true)
    for (const l of valid) {
      await saveMovement(kind, {
        date: draft.date,
        productId: l.productId,
        qty: parseQty(l.qty),
        kg: parseQty(l.kg),
        note: l.note.trim() || null,
        createdAt: '',
        ...(isIssue ? { customer: draft.party.trim() || null } : { sourceName: draft.party.trim() || null }),
      } as Receipt & Issue)
    }
    try {
      localStorage.removeItem(key)
    } catch {
      /* bỏ qua */
    }
    setSaving(false)
    onClose()
  }

  const clear = () => {
    if (draft.lines.length && !confirm('Xoá phiếu đang nhập?')) return
    setDraft({ date: draft.date, party: '', lines: [] })
    setSearching(true)
  }

  const totalQty = valid.reduce((s, l) => s + (parseQty(l.qty) ?? 0), 0)

  return (
    <Modal
      title={isIssue ? 'Phiếu xuất kho' : 'Phiếu nhập kho'}
      onClose={onClose}
      className="sheet-full"
      footer={
        <div className="me-foot">
          <div className="me-sum">
            <strong>{valid.length} dòng</strong>
            <small>tổng {fmtQty(totalQty)}</small>
          </div>
          <button className="btn ghost danger" onClick={clear}>Xoá</button>
          <button className="btn primary me-save" disabled={!valid.length || saving} onClick={save}>
            {saving ? 'Đang lưu…' : `Lưu phiếu`}
          </button>
        </div>
      }
    >
      <div className="me-head">
        <label className="me-date">
          <span>Ngày</span>
          <input type="date" value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value || todayISO() })} />
        </label>
        <label className="me-party">
          <span>{isIssue ? 'Khách hàng' : 'Tên trên phiếu'}</span>
          <input value={draft.party} onChange={(e) => setDraft({ ...draft, party: e.target.value })} placeholder={isIssue ? 'vd: Minh Chi' : 'vd: TAN m18 xi'} />
        </label>
      </div>

      {draft.lines.length > 0 && (
        <ul className="me-lines">
          {draft.lines.map((l) => {
            const p = pMap.get(l.productId)
            const left = leftOf(l)
            const qn = parseQty(l.qty)
            return (
              <li key={l.key} className="me-line">
                <div className="me-line-top">
                  <div className="grow">
                    <strong>{p?.name}</strong>
                    <small className={isIssue && qn && left < 0 ? 'neg' : 'muted'}>
                      Tồn {fmtQty(stockById.get(l.productId) ?? 0)}
                      {qn ? ` → ${fmtQty(left)}` : ''} {p?.unit}
                      {isIssue && qn != null && left < 0 ? ' · vượt tồn' : ''}
                    </small>
                  </div>
                  <button className="icon-btn" onClick={() => setDraft((d) => ({ ...d, lines: d.lines.filter((x) => x.key !== l.key) }))} aria-label="Bỏ dòng">✕</button>
                </div>
                <div className="me-line-qty">
                  <button className="step" onClick={() => step(l, -1)} aria-label="Giảm">−</button>
                  <input
                    ref={(el) => {
                      if (el) qtyRefs.current.set(l.key, el)
                      else qtyRefs.current.delete(l.key)
                    }}
                    inputMode="decimal"
                    value={l.qty}
                    onChange={(e) => setLine(l.key, { qty: e.target.value })}
                    placeholder="0"
                    enterKeyHint="done"
                  />
                  <button className="step" onClick={() => step(l, 1)} aria-label="Tăng">+</button>
                  <span className="unit">{p?.unit}</span>
                  <button className={`chip more ${l.more || l.kg || l.note ? 'on' : ''}`} onClick={() => setLine(l.key, { more: !l.more })}>
                    {l.kg ? `${fmtKg(parseQty(l.kg))} kg` : 'kg / ghi chú'}
                  </button>
                </div>
                {l.more && (
                  <div className="me-line-more">
                    <input inputMode="decimal" value={l.kg} onChange={(e) => setLine(l.key, { kg: e.target.value })} placeholder="Khối lượng (kg)" />
                    <input value={l.note} onChange={(e) => setLine(l.key, { note: e.target.value })} placeholder="Ghi chú" />
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {searching ? (
        <div className="me-search">
          <div className="search me-search-box">
            <span aria-hidden>⌕</span>
            <input
              autoFocus={draft.lines.length > 0}
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Tìm hàng: tan 10, dan 16…"
              enterKeyHint="search"
              onKeyDown={(e) => e.key === 'Enter' && results[0] && addProduct(results[0])}
            />
            {draft.lines.length > 0 && <button className="btn ghost" onClick={() => setSearching(false)}>Xong</button>}
          </div>
          <ul className="me-results">
            {results.slice(0, 40).map((p) => {
              const added = draft.lines.some((l) => l.productId === p.id)
              return (
                <li key={p.id} onClick={() => addProduct(p)} className={added ? 'added' : ''}>
                  <div className="grow">
                    <strong>{p.name}</strong>
                    <small>{p.group}</small>
                  </div>
                  <span className={`me-stock ${(stockById.get(p.id!) ?? 0) <= 0 ? 'neg' : ''}`}>
                    {fmtQty(stockById.get(p.id!) ?? 0)} <small>{p.unit}</small>
                  </span>
                  <span className="me-add">{added ? '✓' : '+'}</span>
                </li>
              )
            })}
            {results.length === 0 && <li className="muted">Không tìm thấy “{q}”</li>}
          </ul>
        </div>
      ) : (
        <button className="btn me-add-btn" onClick={() => setSearching(true)}>+ Thêm hàng</button>
      )}
      <p className="muted small me-hint">Ngày {fmtDate(draft.date)} · phiếu đang nhập được tự lưu nháp</p>
    </Modal>
  )
}
