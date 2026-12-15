import { useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { deleteOrder, saveOrderAndDeduct, useOrders, useProducts, useStock } from '../lib/repo'
import { fmtDate, fmtQty, normalize, parseQty, todayISO } from '../lib/format'
import { Modal, ProductPicker } from '../components/ui'
import { useIsMobile } from '../lib/useIsMobile'
import type { Order, Product } from '../types'
import {
  accountingMessage,
  customerMessage,
  emptyDraft,
  kgText,
  lineKg,
  moneyText,
  newLine,
  shouldDeduct,
  canonicalWarehouse,
  totals,
  warehouseMessage,
  type OrderDraft,
  type OrderLine,
} from '../lib/invoice'

/** Dòng hàng trên form: các ô số giữ dạng chữ để gõ "28,8" hay "26.000" không bị nhảy. */
interface FormLine {
  id: string
  name: string
  shortName: string
  kg: string
  qty: string
  unit: string
  warehouse: string
  price: string
  productId?: number | null // mặt hàng trong danh mục (để trừ kho)
}
interface FormState {
  customer: string
  lines: FormLine[]
  taxNote: string
  draft: boolean
  accountingKg: OrderDraft['accountingKg']
  savedOrderId?: number | null // đã lưu & trừ kho → chặn trừ 2 lần
}

const STORAGE_KEY = 'stock-flow.invoice-draft'
const DEFAULT_WAREHOUSES = ['Quận 6', 'Quận 8']

const toForm = (l: OrderLine): FormLine => ({ id: l.id, name: '', shortName: '', kg: '', qty: '', unit: l.unit, warehouse: l.warehouse, price: '' })
const blankForm = (): FormState => {
  const d = emptyDraft()
  return { ...d, lines: d.lines.map(toForm) }
}
const parsePrice = (s: string) => {
  const digits = s.replace(/[^\d]/g, '')
  return digits ? Number(digits) : null
}
const toLine = (f: FormLine): OrderLine => ({
  id: f.id,
  name: f.name,
  shortName: "", // bỏ ô Tên gửi kho: kho nhận đúng tên hàng
  kgPerUnit: parseQty(f.kg),
  qty: parseQty(f.qty),
  unit: f.unit.trim() || 'thùng',
  warehouse: f.warehouse,
  price: parsePrice(f.price),
})

function loadForm(): FormState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) return JSON.parse(raw) as FormState
  } catch {
    /* bỏ qua */
  }
  return blankForm()
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // Dự phòng cho trang http (iPhone chặn clipboard API khi không có HTTPS)
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    ta.setSelectionRange(0, text.length)
    const ok = document.execCommand('copy')
    ta.remove()
    return ok
  }
}

/** Nhớ kg/thùng, ĐVT, giá, kho của từng mặt hàng đã từng lên đơn → lần sau gõ tên là tự điền. */
const MEMORY_KEY = 'stock-flow.item-memory'
type ItemMemory = Record<string, { name: string; kg: string; unit: string; price: string; warehouse: string }>
const memKey = (name: string) => normalize(name.trim())
function loadMemory(): ItemMemory {
  try {
    return JSON.parse(localStorage.getItem(MEMORY_KEY) ?? '{}') as ItemMemory
  } catch {
    return {}
  }
}
const shortWh = (w: string) => w.replace(/^Quận\s*/i, 'Q')
const UNITS = ['thùng', 'bao', 'hộp', 'cuộn', 'kg']

export default function InvoicePage() {
  const products = useProducts()
  const [form, setForm] = useState<FormState>(loadForm)
  const [memory, setMemory] = useState<ItemMemory>(loadMemory)
  const [copied, setCopied] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const stock = useStock()
  const stockOf = (id?: number | null) => stock?.find((r) => r.product.id === id)?.current
  const tableRef = useRef<HTMLDivElement>(null)
  const isMobile = useIsMobile()
  const [tab, setTab] = useState<'order' | 'msg'>('order')
  const [sheet, setSheet] = useState<{ line: FormLine; isNew: boolean } | null>(null)

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(form))
    } catch {
      /* bỏ qua */
    }
  }, [form])

  // Ghi nhớ thông số từng mặt hàng (chỉ dòng đã có tên + kg)
  useEffect(() => {
    const next = { ...memory }
    let changed = false
    for (const l of form.lines) {
      if (!l.name.trim() || !l.kg.trim()) continue
      const k = memKey(l.name)
      const v = { name: l.name.trim(), kg: l.kg, unit: l.unit, price: l.price, warehouse: l.warehouse }
      const old = next[k]
      if (!old || old.kg !== v.kg || old.unit !== v.unit || old.price !== v.price || old.warehouse !== v.warehouse || old.name !== v.name) {
        next[k] = v
        changed = true
      }
    }
    if (changed) {
      setMemory(next)
      try {
        localStorage.setItem(MEMORY_KEY, JSON.stringify(next))
      } catch {
        /* bỏ qua */
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.lines])

  const order: OrderDraft = useMemo(() => ({ ...form, lines: form.lines.map(toLine) }), [form])
  const sum = useMemo(() => totals(order.lines), [order])
  const messages = useMemo(
    () => [
      { key: 'customer', title: 'Gửi khách hàng', text: customerMessage(order) },
      { key: 'warehouse', title: 'Gửi kho', text: warehouseMessage(order) },
      { key: 'accounting', title: 'Gửi kế toán', text: accountingMessage(order) },
    ],
    [order],
  )

  // Gợi ý tên: hàng đã từng lên đơn trước, rồi tới danh mục kho
  const nameOptions = useMemo(() => {
    const seen = new Set<string>()
    const out: string[] = []
    for (const n of [...Object.values(memory).map((m) => m.name), ...(products ?? []).map((p) => p.name)]) {
      const k = memKey(n)
      if (!seen.has(k)) {
        seen.add(k)
        out.push(n)
      }
    }
    return out
  }, [memory, products])

  const setLine = (id: string, patch: Partial<FormLine>) =>
    setForm((f) => ({ ...f, lines: f.lines.map((l) => (l.id === id ? { ...l, ...patch } : l)) }))

  /** Thông số tự điền theo tên: từ lần lên đơn trước (memory) hoặc từ danh mục kho. */
  const prefill = (l: FormLine, name: string): Partial<FormLine> => {
    const p = products?.find((x) => normalize(x.name) === memKey(name))
    const m = memory[memKey(name)]
    return {
      name: m?.name ?? p?.name ?? name.trim().replace(/^\p{Ll}/u, (c) => c.toUpperCase()),
      ...(m
        ? { kg: l.kg || m.kg, unit: m.unit || l.unit, price: l.price || m.price, warehouse: m.warehouse || l.warehouse }
        : p
          ? { kg: l.kg || (p.kgPerUnit != null ? kgText(p.kgPerUnit) : ''), unit: p.unit }
          : {}),
      productId: p?.id ?? (l.productId && products?.find((x) => x.id === l.productId)?.name === name ? l.productId : null),
    }
  }

  /** Gõ xong tên (Enter / rời ô): tự điền kg, ĐVT, giá, kho. */
  const commitName = (id: string) => {
    const l = form.lines.find((x) => x.id === id)
    if (!l || !l.name.trim()) return
    flushSync(() => setLine(l.id, prefill(l, l.name)))
  }

  const addLine = (focusNew = false) => {
    flushSync(() =>
      setForm((f) => {
        const last = f.lines[f.lines.length - 1]
        return { ...f, lines: [...f.lines, { ...toForm(newLine()), unit: last?.unit ?? 'thùng', warehouse: last?.warehouse ?? '' }] }
      }),
    )
    if (focusNew) {
      const names = tableRef.current?.querySelectorAll<HTMLInputElement>('input[data-col="name"]')
      names?.[names.length - 1]?.focus()
    }
  }

  /** Enter: sang ô kế trong dòng; ô cuối → dòng dưới (tạo mới nếu chưa có). */
  const onCellKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return
    e.preventDefault()
    if (e.currentTarget.dataset.col === 'name') commitName(e.currentTarget.dataset.line!)
    const cells = [...(tableRef.current?.querySelectorAll<HTMLInputElement>('input[data-cell]') ?? [])]
    const i = cells.indexOf(e.currentTarget)
    if (i < 0) return
    if (i === cells.length - 1) addLine(true)
    else {
      cells[i + 1].focus()
      cells[i + 1].select()
    }
  }

  const removeLine = (id: string) =>
    setForm((f) => ({ ...f, lines: f.lines.length > 1 ? f.lines.filter((l) => l.id !== id) : [toForm(newLine())] }))

  const reset = () => confirm('Xoá đơn đang soạn để làm đơn mới?') && setForm(blankForm())

  const doCopy = async (key: string, text: string) => {
    if (await copyText(text)) {
      setCopied(key)
      setTimeout(() => setCopied((c) => (c === key ? null : c)), 1500)
    }
  }

  const share = (text: string) => navigator.share?.({ text }).catch(() => {})
  const hasLines = form.lines.some((l) => l.name.trim())

  const confirmModal = confirming && products && (
    <ConfirmDeduct
      form={form}
      products={products}
      stockOf={stockOf}
      onClose={() => setConfirming(false)}
      onSaved={(orderId, lines) => {
        setForm((f) => ({ ...f, lines, savedOrderId: orderId }))
        setConfirming(false)
      }}
    />
  )

  // ================= Giao diện điện thoại =================
  if (isMobile) {
    const filled = form.lines.filter((l) => l.name.trim())
    const openNew = () => {
      const last = filled[filled.length - 1]
      setSheet({ line: { ...toForm(newLine()), unit: last?.unit ?? 'thùng', warehouse: last?.warehouse ?? '' }, isNew: true })
    }
    const saveLine = (line: FormLine, again: boolean) => {
      setForm((f) => {
        const exists = f.lines.some((l) => l.id === line.id)
        const kept = f.lines.filter((l) => l.name.trim() || l.id === line.id)
        return { ...f, lines: exists ? kept.map((l) => (l.id === line.id ? line : l)) : [...kept, line] }
      })
      if (again) setSheet({ line: { ...toForm(newLine()), unit: line.unit, warehouse: line.warehouse }, isNew: true })
      else setSheet(null)
    }
    return (
      <div className="inv-m">
        <div className="seg inv-tabs">
          <button className={tab === 'order' ? 'on' : ''} onClick={() => setTab('order')}>
            Đơn hàng{filled.length ? ` (${filled.length})` : ''}
          </button>
          <button className={tab === 'msg' ? 'on' : ''} onClick={() => setTab('msg')} disabled={!hasLines}>
            Tin nhắn gửi đi
          </button>
        </div>

        {tab === 'order' ? (
          <>
            <div className="card order-head">
              <input
                className="customer-input"
                value={form.customer}
                onChange={(e) => setForm({ ...form, customer: e.target.value })}
                placeholder="Tên khách hàng…"
                enterKeyHint="done"
              />
              <div className="order-opts">
                <select value={form.taxNote} onChange={(e) => setForm({ ...form, taxNote: e.target.value })}>
                  <option>Chưa thuế</option>
                  <option>Có thuế</option>
                  <option value="">Không ghi thuế</option>
                </select>
                <select value={form.accountingKg} onChange={(e) => setForm({ ...form, accountingKg: e.target.value as FormState['accountingKg'] })}>
                  <option value="total">KT: tổng kg</option>
                  <option value="perUnit">KT: kg/thùng</option>
                </select>
                <label className="check">
                  <input type="checkbox" checked={form.draft} onChange={(e) => setForm({ ...form, draft: e.target.checked })} />
                  Nháp
                </label>
              </div>
            </div>

            {filled.length === 0 ? (
              <button className="inv-empty" onClick={openNew}>
                <span>+</span>
                Thêm mặt hàng đầu tiên
              </button>
            ) : (
              <ul className="inv-lines">
                {filled.map((l) => {
                  const line = toLine(l)
                  const kg = lineKg(line)
                  const wh = canonicalWarehouse(l.warehouse)
                  return (
                    <li key={l.id} onClick={() => setSheet({ line: l, isNew: false })}>
                      <div className="il-top">
                        <strong>{l.name}</strong>
                        {wh && <span className={`il-wh ${shouldDeduct(wh) ? 'deduct' : ''}`}>{shortWh(wh)}</span>}
                      </div>
                      <div className="il-calc">
                        <b>{l.qty || '?'} {l.unit}</b> × {l.kg || '?'} kg
                        <span className="grow" />
                        <b className="pos">{kg != null ? `${kgText(kg)} kg` : ''}</b>
                      </div>
                      {line.price != null && (
                        <div className="il-money">
                          {l.price}đ/kg<span className="grow" />{kg != null ? `${moneyText(kg * line.price)}đ` : ''}
                        </div>
                      )}
                      <DeductTag saved={!!form.savedOrderId} line={l} product={products?.find((p) => p.id === l.productId)} current={stockOf(l.productId)} />
                    </li>
                  )
                })}
                <li className="il-add" onClick={openNew}>+ Thêm hàng</li>
              </ul>
            )}
            {hasLines && (
              <button className="btn ghost danger inv-reset" onClick={reset}>Xoá đơn, làm đơn mới</button>
            )}
          </>
        ) : (
          <div className="inv-msgs">
            {messages.map((m) => (
              <div key={m.key} className="card msg">
                <h3>{m.title}</h3>
                <pre>{m.text}</pre>
                <div className="msg-actions">
                  <button className={`btn ${copied === m.key ? 'done' : 'primary'}`} onClick={() => doCopy(m.key, m.text)}>
                    {copied === m.key ? '✓ Đã copy' : 'Copy'}
                  </button>
                  {'share' in navigator && <button className="btn" onClick={() => share(m.text)}>Chia sẻ (Zalo…)</button>}
                </div>
              </div>
            ))}
            <OrderHistory />
          </div>
        )}

        <div className="inv-bar">
          <div className="inv-bar-sum">
            <strong>{kgText(sum.kg)} kg</strong>
            <small>{kgText(sum.units)} {filled[0]?.unit ?? 'thùng'}{sum.money > 0 ? ` · ${moneyText(sum.money)}đ` : ''}</small>
          </div>
          {form.savedOrderId ? (
            <button className="btn" onClick={reset}>✓ Đã lưu #{form.savedOrderId} · Đơn mới</button>
          ) : (
            <button className="btn primary" disabled={!hasLines} onClick={() => setConfirming(true)}>Lưu & trừ kho Q6</button>
          )}
        </div>

        {sheet && (
          <LineSheet
            key={sheet.line.id}
            initial={sheet.line}
            isNew={sheet.isNew}
            memory={memory}
            products={products ?? []}
            prefill={prefill}
            onSave={saveLine}
            onDelete={() => {
              removeLine(sheet.line.id)
              setSheet(null)
            }}
            onClose={() => setSheet(null)}
          />
        )}
        {confirmModal}
      </div>
    )
  }

  // ================= Giao diện máy tính =================
  return (
    <div className="invoice">
      <section className="invoice-form">
        <div className="card order-head">
          <input
            className="customer-input"
            value={form.customer}
            onChange={(e) => setForm({ ...form, customer: e.target.value })}
            placeholder="Tên khách hàng…"
            aria-label="Tên khách hàng"
          />
          <div className="order-opts">
            <select value={form.taxNote} onChange={(e) => setForm({ ...form, taxNote: e.target.value })} aria-label="Thuế">
              <option>Chưa thuế</option>
              <option>Có thuế</option>
              <option value="">Không ghi thuế</option>
            </select>
            <select
              value={form.accountingKg}
              onChange={(e) => setForm({ ...form, accountingKg: e.target.value as FormState['accountingKg'] })}
              aria-label="Kg gửi kế toán"
              title="Kg ghi trong tin gửi kế toán"
            >
              <option value="total">KT: tổng kg</option>
              <option value="perUnit">KT: kg/thùng</option>
            </select>
            <label className="check">
              <input type="checkbox" checked={form.draft} onChange={(e) => setForm({ ...form, draft: e.target.checked })} />
              Nháp
            </label>
          </div>
        </div>

        <datalist id="inv-products">{nameOptions.map((n) => <option key={n} value={n} />)}</datalist>

        <div className="card order-table" ref={tableRef}>
          <div className="ol-row ol-header">
            <span>#</span>
            <span>Tên hàng</span>
            <span className="r">Kg/thùng</span>
            <span className="r">SL</span>
            <span>ĐVT</span>
            <span>Kho</span>
            <span className="r">Giá đ/kg</span>
            <span className="r">Thành</span>
            <span />
          </div>
          {form.lines.map((l, i) => {
            const line = toLine(l)
            const kg = lineKg(line)
            const product = products?.find((p) => p.id === l.productId)
            return (
              <div key={l.id} className="ol-item">
                <div className="ol-row">
                  <span className="ol-idx">{i + 1}</span>
                  <label className="c c-name">
                    <input
                      data-cell
                      data-col="name"
                      data-line={l.id}
                      list="inv-products"
                      value={l.name}
                      onChange={(e) => setLine(l.id, { name: e.target.value })}
                      onBlur={() => commitName(l.id)}
                      onKeyDown={onCellKey}
                      placeholder="Tên hàng…"
                      autoComplete="off"
                    />
                  </label>
                  <label className="c c-kg">
                    <span className="cap">Kg/thùng</span>
                    <input data-cell inputMode="decimal" value={l.kg} onChange={(e) => setLine(l.id, { kg: e.target.value })} onKeyDown={onCellKey} placeholder="34,2" />
                  </label>
                  <label className="c c-qty">
                    <span className="cap">Số lượng</span>
                    <input data-cell inputMode="decimal" value={l.qty} onChange={(e) => setLine(l.id, { qty: e.target.value })} onKeyDown={onCellKey} placeholder="23" />
                  </label>
                  <label className="c c-unit">
                    <span className="cap">ĐVT</span>
                    <select value={l.unit} onChange={(e) => setLine(l.id, { unit: e.target.value })}>
                      {[...new Set([l.unit, ...UNITS])].filter(Boolean).map((u) => <option key={u}>{u}</option>)}
                    </select>
                  </label>
                  <div className="c c-wh">
                    <span className="cap">Kho</span>
                    <div className="wh-toggle">
                      {DEFAULT_WAREHOUSES.map((w) => (
                        <button
                          key={w}
                          type="button"
                          tabIndex={-1}
                          className={canonicalWarehouse(l.warehouse) === w ? `on ${shouldDeduct(w) ? 'deduct' : ''}` : ''}
                          onClick={() => setLine(l.id, { warehouse: w })}
                          title={shouldDeduct(w) ? `${w}: tự trừ kho` : `${w}: chỉ ghi chú`}
                        >
                          {shortWh(w)}
                        </button>
                      ))}
                    </div>
                  </div>
                  <label className="c c-price">
                    <span className="cap">Giá đ/kg</span>
                    <input
                      data-cell
                      inputMode="numeric"
                      value={l.price}
                      onChange={(e) => {
                        const n = parsePrice(e.target.value)
                        setLine(l.id, { price: n == null ? '' : moneyText(n) })
                      }}
                      onKeyDown={onCellKey}
                      placeholder="26.000"
                    />
                  </label>
                  <div className="c c-res">
                    <strong>{kg != null ? `${kgText(kg)} kg` : '–'}</strong>
                    <small>{kg != null && line.price != null ? `${moneyText(kg * line.price)}đ` : ''}</small>
                  </div>
                  <button className="icon-btn sm c-x" tabIndex={-1} onClick={() => removeLine(l.id)} aria-label="Xoá dòng">✕</button>
                </div>
                {l.name.trim() && (
                  <DeductTag saved={!!form.savedOrderId} line={l} product={product} current={stockOf(l.productId)} />
                )}
              </div>
            )
          })}
          <div className="ol-foot">
            <button className="btn ghost" onClick={() => addLine(true)}>+ Thêm dòng</button>
            <span className="grow" />
            <span className="ol-total">
              <b>{kgText(sum.units)}</b> {form.lines[0]?.unit || 'thùng'} · <b>{kgText(sum.kg)} kg</b>
              {sum.money > 0 && <> · <b>{moneyText(sum.money)}đ</b></>}
            </span>
          </div>
        </div>

        <div className="order-actions">
          {form.savedOrderId ? (
            <div className="saved-note grow">✓ Đã lưu đơn #{form.savedOrderId} và trừ kho Quận 6.</div>
          ) : (
            <button className="btn primary grow" onClick={() => setConfirming(true)} disabled={!hasLines}>
              Lưu đơn & trừ kho Q6
            </button>
          )}
          <button className="btn" onClick={reset}>Đơn mới</button>
        </div>
        <p className="muted small kbd-hint desktop-only">
          Enter: sang ô kế · Enter ở ô Giá: xuống dòng mới · Gõ tên hàng đã từng lên đơn → tự điền kg, giá, kho
        </p>
        <button className="btn primary mobile-only" onClick={() => document.getElementById('inv-out')?.scrollIntoView({ behavior: 'smooth' })}>
          Xem tin nhắn để gửi ↓
        </button>
      </section>

      <section className="invoice-out" id="inv-out">
        {messages.map((m) => (
          <div key={m.key} className="card msg">
            <div className="msg-head">
              <h3>{m.title}</h3>
              {'share' in navigator && (
                <button className="btn sm-btn" onClick={() => share(m.text)}>Chia sẻ</button>
              )}
              <button className={`btn sm-btn ${copied === m.key ? 'done' : 'primary'}`} onClick={() => doCopy(m.key, m.text)} disabled={!m.text.trim() || !hasLines}>
                {copied === m.key ? '✓ Đã copy' : 'Copy'}
              </button>
            </div>
            <pre>{hasLines ? m.text : 'Nhập dòng hàng để soạn tin…'}</pre>
          </div>
        ))}
        <OrderHistory />
      </section>

      {confirmModal}
    </div>
  )
}

function DeductTag({ line, product, current, saved }: { line: FormLine; product?: Product; current?: number; saved: boolean }) {
  if (saved) {
    return shouldDeduct(line.warehouse) ? (
      <div className="tag tag-ok">✓ Đã trừ kho{product ? `: ${product.name} · tồn còn ${fmtQty(current)} ${product.unit}` : ''}</div>
    ) : (
      null
    )
  }
  if (!line.warehouse.trim()) return <div className="tag tag-warn">Chưa chọn kho – sẽ không trừ kho</div>
  if (!shouldDeduct(line.warehouse)) return null // kho khác (Q8): nút kho đã cho biết, không cần nhãn
  if (!product) return <div className="tag tag-warn">Quận 6: chưa khớp mặt hàng trong kho – chọn khi lưu đơn</div>
  const qty = parseQty(line.qty) ?? 0
  const after = (current ?? 0) - qty
  return (
    <div className={`tag ${after < 0 ? 'tag-bad' : 'tag-ok'}`}>
      Trừ kho: {product.name} · tồn {fmtQty(current)} → {fmtQty(after)} {product.unit}
    </div>
  )
}

function ConfirmDeduct({
  form,
  products,
  stockOf,
  onClose,
  onSaved,
}: {
  form: FormState
  products: Product[]
  stockOf: (id?: number | null) => number | undefined
  onClose: () => void
  onSaved: (orderId: number, lines: FormLine[]) => void
}) {
  const [date, setDate] = useState(todayISO())
  const [picks, setPicks] = useState<Record<string, number | null>>(() =>
    Object.fromEntries(form.lines.map((l) => [l.id, l.productId ?? null])),
  )
  const [errors, setErrors] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const used = form.lines.filter((l) => l.name.trim())
  const deduct = used.filter((l) => shouldDeduct(l.warehouse))
  const noted = used.filter((l) => !shouldDeduct(l.warehouse))

  const save = async () => {
    const errs: string[] = []
    for (const l of deduct) {
      if (!picks[l.id]) errs.push(`"${l.name}": chọn mặt hàng trong kho để trừ`)
      if (!parseQty(l.qty)) errs.push(`"${l.name}": thiếu số lượng`)
    }
    setErrors(errs)
    if (errs.length) return
    setBusy(true)
    const order: Order = {
      date,
      customer: form.customer.trim(),
      taxNote: form.taxNote,
      createdAt: new Date().toISOString(),
      lines: used.map((l) => {
        const r = toLine(l)
        const isDeduct = shouldDeduct(l.warehouse)
        return {
          name: r.name.trim(),
          shortName: r.shortName.trim(),
          kgPerUnit: r.kgPerUnit,
          qty: r.qty,
          unit: r.unit,
          warehouse: canonicalWarehouse(r.warehouse),
          price: r.price,
          productId: (isDeduct ? picks[l.id] : l.productId) ?? null,
          deducted: isDeduct,
          issueId: null,
        }
      }),
    }
    const id = await saveOrderAndDeduct(order)
    onSaved(id, form.lines.map((l) => (picks[l.id] ? { ...l, productId: picks[l.id] } : l)))
  }

  return (
    <Modal
      title="Lưu đơn & trừ kho"
      onClose={onClose}
      footer={
        <>
          <span className="grow" />
          <button className="btn" onClick={onClose}>Huỷ</button>
          <button className="btn primary" onClick={save} disabled={busy}>
            {deduct.length ? `Lưu & trừ ${deduct.length} dòng Quận 6` : 'Lưu đơn'}
          </button>
        </>
      }
    >
      <label className="field">
        <span>Ngày xuất</span>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </label>

      <h4 className="sec">Trừ kho Quận 6 ({deduct.length})</h4>
      {deduct.length === 0 && <p className="muted small">Không có dòng nào thuộc Quận 6.</p>}
      {deduct.map((l) => {
        const pid = picks[l.id]
        const p = products.find((x) => x.id === pid)
        const cur = stockOf(pid)
        const qty = parseQty(l.qty) ?? 0
        const after = (cur ?? 0) - qty
        return (
          <div key={l.id} className="confirm-line">
            <div className="row">
              <strong className="grow">{l.name}</strong>
              <span className="neg strong">−{fmtQty(qty)} {l.unit}</span>
            </div>
            <ProductPicker products={products} value={pid} onChange={(id) => setPicks({ ...picks, [l.id]: id })} />
            {p && (
              <small className={after < 0 ? 'neg' : 'muted'}>
                Tồn {p.name}: {fmtQty(cur)} → {fmtQty(after)} {p.unit}
                {after < 0 && ' (âm kho!)'}
              </small>
            )}
          </div>
        )
      })}

      {noted.length > 0 && (
        <>
          <h4 className="sec">Chỉ ghi chú – không trừ kho ({noted.length})</h4>
          <ul className="noted">
            {noted.map((l) => (
              <li key={l.id}>
                <strong>{canonicalWarehouse(l.warehouse) || '(chưa chọn kho)'}</strong>: {l.name} – {l.qty || '?'} {l.unit}
              </li>
            ))}
          </ul>
        </>
      )}
      {errors.length > 0 && (
        <ul className="errors">{errors.map((e) => <li key={e}>{e}</li>)}</ul>
      )}
    </Modal>
  )
}

function OrderHistory() {
  const orders = useOrders()
  if (!orders || orders.length === 0) return null
  const remove = async (o: Order) => {
    const n = o.lines.filter((l) => l.issueId != null).length
    if (confirm(`Xoá đơn #${o.id}${n ? ` và hoàn lại ${n} dòng đã trừ kho Quận 6` : ''}?`)) await deleteOrder(o.id!)
  }
  return (
    <div className="card history">
      <h3>Đơn đã lưu</h3>
      <ul>
        {orders.map((o) => (
          <li key={o.id}>
            <div className="row">
              <strong className="grow">
                #{o.id} · {o.customer || '(không tên)'} <small className="muted">{fmtDate(o.date)}</small>
              </strong>
              <button className="icon-btn sm" onClick={() => remove(o)} aria-label="Xoá đơn">✕</button>
            </div>
            {o.lines.map((l, i) => (
              <div key={i} className="hist-line">
                <span className="grow">{l.name}: {fmtQty(l.qty)} {l.unit}</span>
                {l.deducted ? (
                  <span className="tag tag-ok">{l.warehouse} · đã trừ kho</span>
                ) : (
                  <span className="tag tag-note">{l.warehouse || 'chưa chọn kho'} · ghi chú</span>
                )}
              </div>
            ))}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Bảng sửa 1 dòng hàng trên điện thoại: chọn hàng → nhập số lượng, kg, giá, kho. */
function LineSheet({
  initial,
  isNew,
  memory,
  products,
  prefill,
  onSave,
  onDelete,
  onClose,
}: {
  initial: FormLine
  isNew: boolean
  memory: ItemMemory
  products: Product[]
  prefill: (l: FormLine, name: string) => Partial<FormLine>
  onSave: (l: FormLine, again: boolean) => void
  onDelete: () => void
  onClose: () => void
}) {
  const [l, setL] = useState<FormLine>(initial)
  const [picking, setPicking] = useState(!initial.name.trim())
  const [q, setQ] = useState('')
  const qtyRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!picking) setTimeout(() => qtyRef.current?.focus(), 50)
  }, [picking])

  const options = useMemo(() => {
    const seen = new Set<string>()
    const out: { name: string; sub: string; recent: boolean }[] = []
    for (const m of Object.values(memory)) {
      seen.add(memKey(m.name))
      out.push({ name: m.name, sub: [m.kg && `${m.kg} kg/${m.unit}`, m.price && `${m.price}đ`, m.warehouse && shortWh(m.warehouse)].filter(Boolean).join(' · '), recent: true })
    }
    for (const p of products) {
      if (seen.has(memKey(p.name))) continue
      out.push({ name: p.name, sub: p.group, recent: false })
    }
    const n = normalize(q.trim())
    if (!n) return out
    const terms = n.split(/\s+/)
    return out.filter((o) => terms.every((t) => normalize(`${o.name} ${o.sub}`).includes(t)))
  }, [memory, products, q])

  const choose = (name: string) => {
    setL((cur) => ({ ...cur, ...prefill(cur, name) }))
    setQ('')
    setPicking(false)
  }

  const qty = parseQty(l.qty)
  const kgPer = parseQty(l.kg)
  const price = parsePrice(l.price)
  const total = qty != null && kgPer != null ? Math.round(qty * kgPer * 100) / 100 : null
  const step = (d: number) => {
    const v = Math.max(0, (qty ?? 0) + d)
    setL({ ...l, qty: v ? kgText(v) : '' })
  }
  const canSave = l.name.trim() && qty

  if (picking) {
    const exact = options.some((o) => memKey(o.name) === memKey(q))
    return (
      <Modal title={isNew ? 'Thêm hàng' : 'Đổi mặt hàng'} onClose={onClose} className="sheet-full">
        <div className="search me-search-box">
          <span aria-hidden>⌕</span>
          <input
            autoFocus
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Gõ tên: bulong 16x40, tan 10…"
            enterKeyHint="go"
            onKeyDown={(e) => e.key === 'Enter' && q.trim() && choose(options[0]?.name ?? q)}
          />
        </div>
        <ul className="me-results">
          {q.trim() && !exact && (
            <li className="new-name" onClick={() => choose(q)}>
              <div className="grow"><strong>+ Dùng tên “{q.trim()}”</strong><small>Hàng mới, chưa có trong danh sách</small></div>
            </li>
          )}
          {options.slice(0, 50).map((o) => (
            <li key={o.name} onClick={() => choose(o.name)}>
              <div className="grow">
                <strong>{o.name}</strong>
                <small>{o.sub}</small>
              </div>
              {o.recent && <span className="badge badge-ok">đã dùng</span>}
            </li>
          ))}
        </ul>
      </Modal>
    )
  }

  return (
    <Modal
      title={l.name}
      onClose={onClose}
      className="sheet-line"
      footer={
        <>
          {!isNew && <button className="btn ghost danger" onClick={onDelete}>Xoá</button>}
          <span className="grow" />
          {isNew && <button className="btn" disabled={!canSave} onClick={() => onSave(l, true)}>Lưu & thêm</button>}
          <button className="btn primary" disabled={!canSave} onClick={() => onSave(l, false)}>Xong</button>
        </>
      }
    >
      <button className="ls-change" onClick={() => setPicking(true)}>Đổi mặt hàng ›</button>
      <div className="ls-qty">
        <span>Số lượng</span>
        <div className="ls-stepper">
          <button onClick={() => step(-1)}>−</button>
          <input ref={qtyRef} inputMode="decimal" value={l.qty} onChange={(e) => setL({ ...l, qty: e.target.value })} placeholder="0" />
          <button onClick={() => step(1)}>+</button>
        </div>
        <div className="ls-units">
          {[...new Set([l.unit, ...UNITS])].filter(Boolean).map((u) => (
            <button key={u} className={`chip ${l.unit === u ? 'on' : ''}`} onClick={() => setL({ ...l, unit: u })}>{u}</button>
          ))}
        </div>
      </div>
      <div className="grid2">
        <label className="field">
          <span>Kg / 1 {l.unit}</span>
          <input inputMode="decimal" value={l.kg} onChange={(e) => setL({ ...l, kg: e.target.value })} placeholder="34,2" />
        </label>
        <label className="field">
          <span>Giá (đ/kg)</span>
          <input
            inputMode="numeric"
            value={l.price}
            onChange={(e) => {
              const n = parsePrice(e.target.value)
              setL({ ...l, price: n == null ? '' : moneyText(n) })
            }}
            placeholder="26.000"
          />
        </label>
      </div>
      <div className="field">
        <span>Kho xuất</span>
        <div className="seg ls-wh">
          {DEFAULT_WAREHOUSES.map((w) => (
            <button key={w} className={canonicalWarehouse(l.warehouse) === w ? 'on' : ''} onClick={() => setL({ ...l, warehouse: w })}>
              {w}
              <small>{shouldDeduct(w) ? 'trừ kho' : 'chỉ ghi chú'}</small>
            </button>
          ))}
        </div>
      </div>
      <div className="ls-result">
        {total != null ? (
          <>
            <span>{kgText(qty!)} {l.unit} × {kgText(kgPer!)} kg</span>
            <strong>= {kgText(total)} kg</strong>
            {price != null && <small>{moneyText(total * price)}đ</small>}
          </>
        ) : (
          <span className="muted">Nhập số lượng và kg/{l.unit} để tính</span>
        )}
      </div>
    </Modal>
  )
}
