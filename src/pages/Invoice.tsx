import { useEffect, useMemo, useState } from 'react'
import { deleteOrder, saveOrderAndDeduct, useOrders, useProducts, useStock } from '../lib/repo'
import { fmtDate, fmtQty, parseQty, todayISO } from '../lib/format'
import { Modal, ProductPicker } from '../components/ui'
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
  shortName: f.shortName,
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

export default function InvoicePage() {
  const products = useProducts()
  const [form, setForm] = useState<FormState>(loadForm)
  const [copied, setCopied] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const stock = useStock()
  const stockOf = (id?: number | null) => stock?.find((r) => r.product.id === id)?.current

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(form))
    } catch {
      /* bỏ qua */
    }
  }, [form])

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

  const warehouses = useMemo(
    () => [...new Set([...DEFAULT_WAREHOUSES, ...form.lines.map((l) => l.warehouse.trim()).filter(Boolean)])],
    [form.lines],
  )

  const setLine = (id: string, patch: Partial<FormLine>) =>
    setForm((f) => ({ ...f, lines: f.lines.map((l) => (l.id === id ? { ...l, ...patch } : l)) }))

  const onName = (l: FormLine, name: string) => {
    const p = products?.find((x) => x.name.toLowerCase() === name.trim().toLowerCase())
    setLine(l.id, {
      name,
      ...(p && !l.kg && p.kgPerUnit != null ? { kg: kgText(p.kgPerUnit) } : {}),
      ...(p ? { unit: p.unit } : {}),
      productId: p?.id ?? (l.productId && products?.find((x) => x.id === l.productId)?.name === name ? l.productId : null),
    })
  }

  const addLine = () =>
    setForm((f) => {
      const last = f.lines[f.lines.length - 1]
      return { ...f, lines: [...f.lines, { ...toForm(newLine()), unit: last?.unit ?? 'thùng', warehouse: last?.warehouse ?? '' }] }
    })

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

  return (
    <div className="invoice">
      <section className="invoice-form">
        <div className="card">
          <label className="field">
            <span>Tên khách hàng</span>
            <input value={form.customer} onChange={(e) => setForm({ ...form, customer: e.target.value })} placeholder="vd: Thanh Nghị" />
          </label>
          <div className="row gap">
            <label className="field grow">
              <span>Thuế (gửi kế toán)</span>
              <select value={form.taxNote} onChange={(e) => setForm({ ...form, taxNote: e.target.value })}>
                <option>Chưa thuế</option>
                <option>Có thuế</option>
                <option value="">(Không ghi)</option>
              </select>
            </label>
            <label className="field grow">
              <span>Kg gửi kế toán</span>
              <select
                value={form.accountingKg}
                onChange={(e) => setForm({ ...form, accountingKg: e.target.value as FormState['accountingKg'] })}
              >
                <option value="total">Tổng kg của dòng</option>
                <option value="perUnit">Kg của 1 thùng/bao</option>
              </select>
            </label>
            <label className="check field-check">
              <input type="checkbox" checked={form.draft} onChange={(e) => setForm({ ...form, draft: e.target.checked })} />
              Ghi "Nháp"
            </label>
          </div>
        </div>

        <datalist id="inv-products">{products?.map((p) => <option key={p.id} value={p.name} />)}</datalist>
        <datalist id="inv-warehouses">{warehouses.map((w) => <option key={w} value={w} />)}</datalist>
        <datalist id="inv-units"><option value="thùng" /><option value="bao" /><option value="hộp" /></datalist>

        {form.lines.map((l, i) => {
          const line = toLine(l)
          const kg = lineKg(line)
          return (
            <div key={l.id} className="card line-card">
              <div className="line-head">
                <strong>Dòng {i + 1}</strong>
                <span className="line-result">
                  {kg != null ? `= ${kgText(kg)} kg` : ''}
                  {kg != null && line.price != null ? ` · ${moneyText(kg * line.price)}đ` : ''}
                </span>
                <button className="icon-btn sm" onClick={() => removeLine(l.id)} aria-label="Xoá dòng">✕</button>
              </div>
              {l.name.trim() && <DeductTag saved={!!form.savedOrderId} line={l} product={products?.find((p) => p.id === l.productId)} current={stockOf(l.productId)} />}
              <div className="line-grid">
                <label className="field span2">
                  <span>Tên hàng</span>
                  <input list="inv-products" value={l.name} onChange={(e) => onName(l, e.target.value)} placeholder="vd: Bulong 8.8 16x40" />
                </label>
                <label className="field span2">
                  <span>Tên gửi kho <small>(tuỳ chọn)</small></span>
                  <input value={l.shortName} onChange={(e) => setLine(l.id, { shortName: e.target.value })} placeholder={l.name ? `trống = "${l.name}"` : "vd: BL 16x40"} />
                </label>
                <label className="field">
                  <span>Kg / 1 {l.unit || 'thùng'}</span>
                  <input inputMode="decimal" value={l.kg} onChange={(e) => setLine(l.id, { kg: e.target.value })} placeholder="34,2" />
                </label>
                <label className="field">
                  <span>Số lượng</span>
                  <input inputMode="decimal" value={l.qty} onChange={(e) => setLine(l.id, { qty: e.target.value })} placeholder="23" />
                </label>
                <label className="field">
                  <span>ĐVT</span>
                  <input list="inv-units" value={l.unit} onChange={(e) => setLine(l.id, { unit: e.target.value })} />
                </label>
                <label className="field">
                  <span>Kho xuất</span>
                  <input list="inv-warehouses" value={l.warehouse} onChange={(e) => setLine(l.id, { warehouse: e.target.value })} placeholder="Quận 8" />
                </label>
                <label className="field span2">
                  <span>Giá (đ/kg) — chỉ gửi kế toán</span>
                  <input
                    inputMode="numeric"
                    value={l.price}
                    onChange={(e) => {
                      const n = parsePrice(e.target.value)
                      setLine(l.id, { price: n == null ? '' : moneyText(n) })
                    }}
                    placeholder="26.000"
                  />
                </label>
              </div>
            </div>
          )
        })}

        <div className="row gap">
          <button className="btn primary" onClick={addLine}>+ Thêm dòng hàng</button>
          <span className="grow" />
          <button className="btn danger ghost" onClick={reset}>Đơn mới</button>
        </div>

        {form.savedOrderId ? (
          <div className="saved-note">
            ✓ Đã lưu đơn #{form.savedOrderId} và trừ kho Quận 6. Bấm <strong>Đơn mới</strong> để lên đơn khác.
          </div>
        ) : (
          <button className="btn primary big-btn" onClick={() => setConfirming(true)} disabled={!form.lines.some((l) => l.name.trim())}>
            Lưu đơn & trừ kho Quận 6
          </button>
        )}

        <div className="card totals">
          <div><small>Tổng số lượng</small><strong>{kgText(sum.units)}</strong></div>
          <div><small>Tổng khối lượng</small><strong>{kgText(sum.kg)} kg</strong></div>
          <div><small>Thành tiền (tạm tính)</small><strong>{moneyText(sum.money)}đ</strong></div>
        </div>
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
                <button className="btn" onClick={() => share(m.text)}>Chia sẻ</button>
              )}
              <button className={`btn ${copied === m.key ? 'done' : 'primary'}`} onClick={() => doCopy(m.key, m.text)} disabled={!m.text.trim()}>
                {copied === m.key ? '✓ Đã copy' : 'Copy'}
              </button>
            </div>
            <pre>{m.text.trim() ? m.text : 'Nhập dòng hàng để soạn tin…'}</pre>
          </div>
        ))}
        <OrderHistory />
      </section>

      {confirming && products && (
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
      )}
    </div>
  )
}

function DeductTag({ line, product, current, saved }: { line: FormLine; product?: Product; current?: number; saved: boolean }) {
  if (saved) {
    return shouldDeduct(line.warehouse) ? (
      <div className="tag tag-ok">✓ Đã trừ kho{product ? `: ${product.name} · tồn còn ${fmtQty(current)} ${product.unit}` : ''}</div>
    ) : (
      <div className="tag tag-note">{canonicalWarehouse(line.warehouse) || 'Chưa chọn kho'}: đã ghi chú trong đơn</div>
    )
  }
  if (!line.warehouse.trim()) return <div className="tag tag-warn">Chưa chọn kho – sẽ không trừ kho</div>
  if (!shouldDeduct(line.warehouse)) return <div className="tag tag-note">{line.warehouse}: chỉ ghi chú, không trừ kho</div>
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
