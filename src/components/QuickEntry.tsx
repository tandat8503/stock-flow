/**
 * Bảng nhập nhanh kiểu Excel cho Nhập kho / Xuất kho (máy tính).
 *
 * Phím tắt:
 *  - Enter / Tab: sang ô kế (hết dòng → xuống dòng mới).  Shift+Tab / Shift+Enter: lùi lại
 *  - ↑ ↓: lên / xuống dòng.   ⌘D / Ctrl+D: chép ô phía trên (giống Fill Down)
 *  - ⌘Enter / Ctrl+Enter: lưu tất cả
 *  - Dán (⌘V) nhiều dòng copy từ Google Sheet/Excel: cột theo thứ tự
 *    Ngày | Tên hàng | Nhóm | ĐVT | Số lượng | Khối lượng | Khách/Tên phiếu | Ghi chú
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { Issue, MovementKind, Product, Receipt } from '../types'
import { fmtQty, normalize, parseQty, todayISO } from '../lib/format'
import { validateMovement } from '../lib/stock'
import { saveMovement } from '../lib/repo'

interface GridRow {
  key: string
  date: string // dd/mm/yyyy như người dùng gõ
  name: string
  qty: string
  kg: string
  party: string
  note: string
}

// Cột hiển thị — giống thứ tự sheet. editable=false: cột tự điền (Nhóm, ĐVT)
const COLS = [
  { id: 'date', label: 'Ngày', editable: true, width: 98 },
  { id: 'name', label: 'Tên hàng', editable: true, width: 170 },
  { id: 'group', label: 'Nhóm', editable: false, width: 100 },
  { id: 'unit', label: 'ĐVT', editable: false, width: 54 },
  { id: 'qty', label: 'Số lượng', editable: true, width: 80 },
  { id: 'kg', label: 'Khối lượng', editable: true, width: 88 },
  { id: 'party', label: '', editable: true, width: 160 },
  { id: 'note', label: 'Ghi chú', editable: true, width: 130 },
] as const
type EditCol = 'date' | 'name' | 'qty' | 'kg' | 'party' | 'note'
const EDIT_COLS = COLS.filter((c) => c.editable).map((c) => c.id) as EditCol[]

const uid = () => Math.random().toString(36).slice(2, 9)
const pad = (n: number) => String(n).padStart(2, '0')
const isoToVN = (iso: string) => {
  const [y, m, d] = iso.split('-')
  return `${d}/${m}/${y}`
}
const blankRow = (date = isoToVN(todayISO())): GridRow => ({ key: uid(), date, name: '', qty: '', kg: '', party: '', note: '' })
const isEmpty = (r: GridRow) => !r.name.trim() && !r.qty.trim() && !r.kg.trim() && !r.party.trim() && !r.note.trim()

/** "14" → ngày 14 tháng này; "14/12" → năm nay; "14/12/26" hoặc "14/12/2026"; "2026-12-14". */
export function parseVNDate(s: string): string | null {
  const t = s.trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t
  const m = t.match(/^(\d{1,2})(?:[/.-](\d{1,2})(?:[/.-](\d{2,4}))?)?$/)
  if (!m) return null
  const now = new Date()
  const d = +m[1]
  const mo = m[2] ? +m[2] : now.getMonth() + 1
  let y = m[3] ? +m[3] : now.getFullYear()
  if (y < 100) y += 2000
  const dt = new Date(y, mo - 1, d)
  if (dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null
  return `${y}-${pad(mo)}-${pad(d)}`
}

export default function QuickEntry({
  kind,
  products,
  stockById,
}: {
  kind: MovementKind
  products: Product[]
  stockById: Map<number, number>
}) {
  const storageKey = `stock-flow.quick-${kind}`
  const partyLabel = kind === 'issue' ? 'Khách hàng / Nơi nhận' : 'Tên trên phiếu nhập'
  const [rows, setRows] = useState<GridRow[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null') as GridRow[] | null
      if (saved?.length) return saved
    } catch {
      /* bỏ qua */
    }
    return [blankRow()]
  })
  const [active, setActive] = useState<{ r: number; c: EditCol } | null>(null)
  const [hi, setHi] = useState(0) // dòng gợi ý đang chọn
  const [suggestOpen, setSuggestOpen] = useState(false)
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const cells = useRef(new Map<string, HTMLInputElement>())

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(rows))
    } catch {
      /* bỏ qua */
    }
  }, [rows, storageKey])

  const byName = useMemo(() => new Map(products.map((p) => [normalize(p.name), p])), [products])
  const productOf = (name: string) => byName.get(normalize(name.trim()))

  // Kiểm tra từng dòng (giống cột "Kiểm tra" của sheet), có tính dồn số lượng xuất trong bảng
  const checks = useMemo(() => {
    const pending = new Map<number, number>()
    return rows.map((r) => {
      if (isEmpty(r)) return { state: 'empty' as const, text: '' }
      const p = productOf(r.name)
      const date = parseVNDate(r.date)
      const qty = parseQty(r.qty)
      const kg = parseQty(r.kg)
      const errs = validateMovement({ date: date ?? '', productId: p?.id ?? (r.name.trim() ? -1 : 0), qty, kg }, !!p)
      if (r.date.trim() && !date) errs.unshift('Ngày sai')
      if (r.qty.trim() && qty == null) errs.push('Số lượng sai')
      if (r.kg.trim() && kg == null) errs.push('Khối lượng sai')
      if (errs.length) return { state: 'error' as const, text: errs[0] }
      if (kind === 'issue' && p && qty) {
        const left = (stockById.get(p.id!) ?? 0) - (pending.get(p.id!) ?? 0) - qty
        pending.set(p.id!, (pending.get(p.id!) ?? 0) + qty)
        if (left < 0) return { state: 'warn' as const, text: `Vượt tồn (còn ${fmtQty(left + qty)})` }
      }
      if (qty == null && kg != null) return { state: 'warn' as const, text: 'Chỉ kg – không trừ tồn' }
      return { state: 'ok' as const, text: 'OK' }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, byName, stockById, kind])

  const readyCount = checks.filter((c) => c.state === 'ok' || c.state === 'warn').length
  const errorCount = checks.filter((c) => c.state === 'error').length

  // Gợi ý tên hàng cho ô đang gõ
  const suggestions = useMemo(() => {
    if (!active || active.c !== 'name') return []
    const n = normalize(rows[active.r]?.name.trim() ?? '')
    if (!n) return products.slice(0, 12)
    const terms = n.split(/\s+/)
    const list = products.filter((p) => terms.every((t) => normalize(`${p.name} ${p.group}`).includes(t)))
    // ưu tiên tên bắt đầu bằng chữ đang gõ
    return list.sort((a, b) => Number(!normalize(a.name).startsWith(n)) - Number(!normalize(b.name).startsWith(n))).slice(0, 12)
  }, [active, rows, products])

  /** Chuyển ô ngay lập tức (không chờ khung hình kế) để gõ nhanh không bị lọt phím sang ô cũ. */
  const focus = (r: number, c: EditCol) => {
    setActive({ r, c })
    const el = cells.current.get(`${r}:${c}`)
    if (el) {
      el.focus()
      el.select()
    } else {
      requestAnimationFrame(() => {
        const later = cells.current.get(`${r}:${c}`)
        later?.focus()
        later?.select()
      })
    }
  }
  const addRowNow = () => flushSync(() => setRows((rs) => [...rs, blankRow(rs[rs.length - 1]?.date)]))

  const setCell = (r: number, c: EditCol, v: string) => setRows((rs) => rs.map((row, i) => (i === r ? { ...row, [c]: v } : row)))

  const move = (r: number, c: EditCol, dir: 1 | -1) => {
    const ci = EDIT_COLS.indexOf(c)
    let nr = r
    let nc = ci + dir
    if (nc >= EDIT_COLS.length) {
      nc = 1 // xuống dòng → nhảy vào ô Tên hàng (ngày tự lấy theo dòng trên)
      nr = r + 1
    } else if (nc < 0) {
      nc = EDIT_COLS.length - 1
      nr = Math.max(0, r - 1)
    }
    if (nr >= rows.length) addRowNow()
    focus(nr, EDIT_COLS[nc])
  }

  const vertical = (r: number, c: EditCol, dir: 1 | -1) => {
    const nr = r + dir
    if (nr < 0) return
    if (nr >= rows.length) {
      if (isEmpty(rows[r])) return
      addRowNow()
    }
    focus(nr, c)
  }

  const pickSuggestion = (r: number, p: Product) => {
    flushSync(() => {
      setCell(r, 'name', p.name)
      setSuggestOpen(false)
    })
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>, r: number, c: EditCol) => {
    const mod = e.metaKey || e.ctrlKey
    if (mod && e.key === 'Enter') {
      e.preventDefault()
      saveAll()
      return
    }
    if (mod && (e.key === 'd' || e.key === 'D')) {
      e.preventDefault()
      if (r > 0) setCell(r, c, rows[r - 1][c])
      return
    }
    const sugOpen = c === 'name' && suggestOpen && suggestions.length > 0
    if (sugOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault()
      setHi((h) => Math.max(0, Math.min(suggestions.length - 1, h + (e.key === 'ArrowDown' ? 1 : -1))))
      return
    }
    if (e.key === 'Escape') {
      setSuggestOpen(false)
      return
    }
    if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault()
      const back = e.shiftKey
      // Gõ dở tên → Enter chọn gợi ý đang sáng (giống chọn trong danh sách thả xuống)
      if (!back && sugOpen && rows[r].name.trim() && !productOf(rows[r].name)) {
        pickSuggestion(r, suggestions[hi] ?? suggestions[0])
      } else if (c === 'name') {
        // "tan 3" khớp "Tán 3" → đổi về đúng tên trong danh mục
        const exact = productOf(rows[r].name)
        if (exact && exact.name !== rows[r].name) pickSuggestion(r, exact)
      }
      if (c === 'date') {
        const d = parseVNDate(rows[r].date)
        if (d) setCell(r, 'date', isoToVN(d))
      }
      setSuggestOpen(false)
      move(r, c, back ? -1 : 1)
      return
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      vertical(r, c, e.key === 'ArrowDown' ? 1 : -1)
    }
  }

  /** Dán nhiều ô từ Excel/Google Sheet */
  const onPaste = (e: React.ClipboardEvent<HTMLInputElement>, r: number, c: EditCol) => {
    const text = e.clipboardData.getData('text/plain')
    if (!text.includes('\t') && !text.includes('\n')) return
    e.preventDefault()
    const lines = text.replace(/\r/g, '').replace(/\n+$/, '').split('\n')
    let startCol = COLS.findIndex((x) => x.id === c)
    // Dán cả dòng copy từ sheet (bắt đầu bằng ngày) khi đang đứng ở ô Tên hàng → lùi về cột Ngày
    if (c === 'name' && /^\d{1,2}\/\d{1,2}(\/\d{2,4})?$/.test(lines[0].split('\t')[0].trim())) startCol = 0
    setRows((rs) => {
      const next = [...rs]
      lines.forEach((line, i) => {
        const ri = r + i
        const base = next[ri] ?? blankRow(next[ri - 1]?.date ?? rs[rs.length - 1]?.date)
        const row = { ...base }
        line.split('\t').forEach((val, j) => {
          const col = COLS[startCol + j]
          if (!col || !col.editable) return
          ;(row as unknown as Record<string, string>)[col.id] = val.trim()
        })
        const d = parseVNDate(row.date)
        if (d) row.date = isoToVN(d)
        const p = byName.get(normalize(row.name.trim()))
        if (p) row.name = p.name
        next[ri] = row
      })
      return next
    })
    setMessage(`Đã dán ${lines.length} dòng.`)
  }

  /** Danh sách gợi ý dùng position: fixed để không bị khung bảng (cuộn ngang) che mất. */
  const suggestPos = (r: number): React.CSSProperties => {
    const rect = cells.current.get(`${r}:name`)?.getBoundingClientRect()
    if (!rect) return {}
    const below = window.innerHeight - rect.bottom > 260
    return below
      ? { position: 'fixed', left: rect.left, top: rect.bottom + 2 }
      : { position: 'fixed', left: rect.left, bottom: window.innerHeight - rect.top + 2, top: 'auto' }
  }

  const removeRow = (r: number) => setRows((rs) => (rs.length > 1 ? rs.filter((_, i) => i !== r) : [blankRow(rs[0].date)]))

  const saveAll = async () => {
    if (saving) return
    setSaving(true)
    const keep: GridRow[] = []
    let saved = 0
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i]
      const ck = checks[i]
      if (ck.state === 'empty') continue
      if (ck.state === 'error') {
        keep.push(r)
        continue
      }
      const p = productOf(r.name)!
      const party = r.party.trim() || null
      await saveMovement(kind, {
        date: parseVNDate(r.date)!,
        productId: p.id!,
        qty: parseQty(r.qty),
        kg: parseQty(r.kg),
        note: r.note.trim() || null,
        createdAt: '',
        ...(kind === 'issue' ? { customer: party } : { sourceName: party }),
      } as Receipt & Issue)
      saved++
    }
    const lastDate = rows[rows.length - 1]?.date
    setRows(keep.length ? [...keep, blankRow(lastDate)] : [blankRow(lastDate)])
    setMessage(
      saved
        ? `✓ Đã lưu ${saved} dòng.${keep.length ? ` Còn ${keep.length} dòng lỗi cần sửa.` : ''}`
        : keep.length
          ? 'Các dòng đang lỗi, sửa theo cột Kiểm tra rồi lưu lại.'
          : 'Chưa có dòng nào để lưu.',
    )
    setSaving(false)
    focus(keep.length, 'name')
  }

  const clearAll = () => {
    if (rows.some((r) => !isEmpty(r)) && !confirm('Xoá hết các dòng đang nhập (chưa lưu)?')) return
    setRows([blankRow()])
    setMessage('')
  }

  useEffect(() => setHi(0), [active?.r, rows[active?.r ?? 0]?.name])

  return (
    <section className="quick">
      <div className="quick-head">
        <h3>Nhập nhanh {kind === 'issue' ? 'phiếu xuất' : 'phiếu nhập'}</h3>
        <span className="muted small">
          Enter/Tab: ô kế · ↑↓: đổi dòng · ⌘D: chép ô trên · dán nhiều dòng từ Excel/Sheet · ⌘Enter: lưu
        </span>
      </div>
      <div className="grid-wrap">
        <table className="grid">
          <colgroup>
            <col style={{ width: 34 }} />
            {COLS.map((c) => <col key={c.id} style={{ width: c.width }} />)}
            <col style={{ width: 150 }} />
            <col style={{ width: 28 }} />
          </colgroup>
          <thead>
            <tr>
              <th>#</th>
              {COLS.map((c) => (
                <th key={c.id} className={c.editable ? '' : 'ro'}>{c.id === 'party' ? partyLabel : c.label}</th>
              ))}
              <th className="ro">Kiểm tra</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((row, r) => {
              const p = productOf(row.name)
              const ck = checks[r]
              return (
                <tr key={row.key} className={active?.r === r ? 'cur' : ''}>
                  <td className="idx">{r + 1}</td>
                  {COLS.map((col) => {
                    if (!col.editable) {
                      return (
                        <td key={col.id} className="ro">
                          {col.id === 'group' ? p?.group ?? '' : p?.unit ?? ''}
                        </td>
                      )
                    }
                    const c = col.id as EditCol
                    const num = c === 'qty' || c === 'kg'
                    return (
                      <td key={c} className={`${num ? 'num' : ''} ${active?.r === r && active.c === c ? 'focus' : ''}`}>
                        <input
                          ref={(el) => {
                            if (el) cells.current.set(`${r}:${c}`, el)
                            else cells.current.delete(`${r}:${c}`)
                          }}
                          value={row[c]}
                          inputMode={num ? 'decimal' : undefined}
                          placeholder={c === 'date' ? 'dd/mm' : c === 'name' && r === rows.length - 1 ? 'gõ tên…' : ''}
                          onFocus={(e) => {
                            setActive({ r, c })
                            if (c === 'name') setSuggestOpen(true)
                            e.target.select()
                          }}
                          onBlur={() => {
                            if (c === 'date') {
                              const d = parseVNDate(rows[r].date)
                              if (d) setCell(r, 'date', isoToVN(d))
                            }
                            if (c === 'name') setTimeout(() => setSuggestOpen(false), 120)
                          }}
                          onChange={(e) => {
                            setCell(r, c, e.target.value)
                            if (c === 'name') setSuggestOpen(true)
                          }}
                          onKeyDown={(e) => onKeyDown(e, r, c)}
                          onPaste={(e) => onPaste(e, r, c)}
                        />
                        {c === 'name' && suggestOpen && active?.r === r && active.c === 'name' && suggestions.length > 0 && !(p && p.name === row.name) && (
                          <ul className="grid-suggest" style={suggestPos(r)}>
                            {suggestions.map((s, i) => (
                              <li
                                key={s.id}
                                className={i === hi ? 'hi' : ''}
                                onMouseDown={(e) => {
                                  e.preventDefault()
                                  pickSuggestion(r, s)
                                  focus(r, 'qty')
                                }}
                              >
                                <span>{s.name}</span>
                                <small>
                                  {s.group} · tồn {fmtQty(stockById.get(s.id!) ?? 0)} {s.unit}
                                </small>
                              </li>
                            ))}
                          </ul>
                        )}
                      </td>
                    )
                  })}
                  <td className={`check ${ck.state}`}>{ck.text}</td>
                  <td>
                    {!isEmpty(row) && (
                      <button className="icon-btn sm" tabIndex={-1} onClick={() => removeRow(r)} aria-label="Xoá dòng">✕</button>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div className="quick-foot">
        <button className="btn primary" onClick={saveAll} disabled={saving || readyCount === 0}>
          {readyCount ? `Lưu ${readyCount} dòng` : 'Lưu'}
        </button>
        <button className="btn ghost" onClick={() => setRows((rs) => [...rs, blankRow(rs[rs.length - 1]?.date)])}>+ Thêm dòng</button>
        <button className="btn ghost danger" onClick={clearAll}>Xoá bảng</button>
        {errorCount > 0 && <span className="neg small">{errorCount} dòng lỗi</span>}
        <span className="grow" />
        {message && <span className="small quick-msg">{message}</span>}
      </div>
    </section>
  )
}
