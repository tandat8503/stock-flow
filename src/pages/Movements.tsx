import { useMemo, useState } from 'react'
import { deleteMovement, saveMovement, useMovements, useProducts, useStock } from '../lib/repo'
import { fmtDate, fmtKg, fmtQty, monthRange, normalize, parseQty, todayISO } from '../lib/format'
import { validateMovement } from '../lib/stock'
import { Empty, Modal, ProductPicker, SearchBox } from '../components/ui'
import QuickEntry from '../components/QuickEntry'
import MobileEntry from '../components/MobileEntry'
import type { Issue, MovementKind, Product, Receipt } from '../types'

type Row = Receipt & Issue

const TEXT = {
  receipt: { add: 'Nhập hàng', party: 'Tên trên phiếu nhập', partyHint: 'vd: TAN m18 xi', partyKey: 'sourceName' as const },
  issue: { add: 'Xuất hàng', party: 'Khách hàng / Nơi nhận', partyHint: 'vd: Công ty Minh Chi', partyKey: 'customer' as const },
}

export default function MovementsPage({ kind }: { kind: MovementKind }) {
  const t = TEXT[kind]
  const [[from, to], setRange] = useState(() => monthRange())
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState<Partial<Row> | null>(null)
  const [mobileEntry, setMobileEntry] = useState(false)
  const rows = useMovements(kind, from, to) as Row[] | undefined
  const products = useProducts(true)
  const pMap = useMemo(() => new Map((products ?? []).map((p) => [p.id!, p])), [products])
  const stock = useStock()
  const stockById = useMemo(() => new Map((stock ?? []).map((s) => [s.product.id!, s.current])), [stock])
  const activeProducts = useMemo(() => (products ?? []).filter((p) => p.active), [products])

  const filtered = useMemo(() => {
    const n = normalize(q.trim())
    if (!n) return rows ?? []
    return (rows ?? []).filter((r) => {
      const p = pMap.get(r.productId)
      return normalize(`${p?.name} ${p?.group} ${r[t.partyKey] ?? ''} ${r.note ?? ''}`).includes(n)
    })
  }, [rows, q, pMap, t.partyKey])

  const byDate = useMemo(() => {
    const g = new Map<string, Row[]>()
    for (const r of filtered) g.set(r.date, [...(g.get(r.date) ?? []), r])
    return [...g.entries()]
  }, [filtered])

  const totalQty = filtered.reduce((s, r) => s + (r.qty ?? 0), 0)

  return (
    <>
      {products && stock && (
        <div className="desktop-only">
          <QuickEntry kind={kind} products={activeProducts} stockById={stockById} />
        </div>
      )}

      <div className="toolbar">
        <label className="field inline">
          <span>Từ</span>
          <input type="date" value={from} onChange={(e) => setRange([e.target.value, to])} />
        </label>
        <label className="field inline">
          <span>Đến</span>
          <input type="date" value={to} onChange={(e) => setRange([from, e.target.value])} />
        </label>
        <SearchBox value={q} onChange={setQ} placeholder="Tìm hàng, khách, ghi chú…" />

      </div>

      <p className="summary">
        {filtered.length} dòng · tổng số lượng <strong>{fmtQty(totalQty)}</strong>
      </p>

      {!rows ? (
        <Empty>Đang tải…</Empty>
      ) : byDate.length === 0 ? (
        <Empty>Chưa có phiếu trong khoảng ngày này.</Empty>
      ) : (
        <>
          <div className="table-wrap desktop-only">
            <table className="mv-table">
              <thead>
                <tr>
                  <th>Ngày</th>
                  <th>Tên hàng</th>
                  <th>Nhóm</th>
                  <th>ĐVT</th>
                  <th className="num">Số lượng</th>
                  <th className="num">Khối lượng</th>
                  <th>{t.party}</th>
                  <th>Ghi chú</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((r, i) => {
                  const p = pMap.get(r.productId)
                  const newDay = i === 0 || filtered[i - 1].date !== r.date
                  return (
                    <tr key={r.id} className={`tap ${newDay ? 'day-start' : ''}`} onClick={() => setEditing(r)} title="Bấm để sửa / xoá">
                      <td className="muted">{newDay ? fmtDate(r.date) : ''}</td>
                      <td className="strong">{p?.name ?? '(đã xoá)'}</td>
                      <td>{p?.group}</td>
                      <td>{p?.unit}</td>
                      <td className={`num strong ${kind === 'receipt' ? 'pos' : 'neg'}`}>{r.qty != null ? fmtQty(r.qty) : '–'}</td>
                      <td className="num">{fmtKg(r.kg)}</td>
                      <td>{r[t.partyKey]}</td>
                      <td className="muted">{r.note}{r.qty == null && r.kg != null ? ' (chỉ kg – không tính tồn)' : ''}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <div className="mobile-only">
            {byDate.map(([date, list]) => (
          <section key={date} className="day">
            <h3>{fmtDate(date)} <small>{list.length} dòng</small></h3>
            <ul className="cards">
              {list.map((r) => {
                const p = pMap.get(r.productId)
                const kgOnly = r.qty == null && r.kg != null
                return (
                  <li key={r.id} className="card row tap" onClick={() => setEditing(r)}>
                    <div className="grow">
                      <div className="strong">{p?.name ?? '(đã xoá)'}</div>
                      <small className="muted">
                        {[p?.group, r[t.partyKey], r.note].filter(Boolean).join(' · ')}
                      </small>
                      {kgOnly && <div className="warn-text">Chỉ có kg – không tính tồn</div>}
                    </div>
                    <div className="right">
                      <div className={`big ${kind === 'receipt' ? 'pos' : 'neg'}`}>
                        {r.qty != null ? `${kind === 'receipt' ? '+' : '−'}${fmtQty(r.qty)}` : '–'} <small>{p?.unit}</small>
                      </div>
                      {r.kg != null && <small className="muted">{fmtKg(r.kg)} kg</small>}
                    </div>
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
          </div>
        </>
      )}

      <button className="fab mobile-only fab-wide" onClick={() => setMobileEntry(true)} aria-label={t.add}>
        + {kind === 'issue' ? 'Xuất hàng' : 'Nhập hàng'}
      </button>

      {mobileEntry && products && stock && (
        <MobileEntry kind={kind} products={activeProducts} stockById={stockById} onClose={() => setMobileEntry(false)} />
      )}

      {editing && products && (
        <MovementForm kind={kind} initial={editing} products={products} onClose={() => setEditing(null)} />
      )}
    </>
  )
}

function MovementForm({ kind, initial, products, onClose }: { kind: MovementKind; initial: Partial<Row>; products: Product[]; onClose: () => void }) {
  const t = TEXT[kind]
  const stock = useStock()
  const [date, setDate] = useState(initial.date ?? todayISO())
  const [productId, setProductId] = useState<number | null>(initial.productId ?? null)
  const [qty, setQty] = useState(initial.qty != null ? fmtQty(initial.qty) : '')
  const [kg, setKg] = useState(initial.kg != null ? fmtKg(initial.kg) : '')
  const [party, setParty] = useState((initial[t.partyKey] as string | null) ?? '')
  const [note, setNote] = useState(initial.note ?? '')
  const [errors, setErrors] = useState<string[]>([])

  const activeProducts = products.filter((p) => p.active || p.id === initial.productId)
  const product = products.find((p) => p.id === productId)
  const current = stock?.find((s) => s.product.id === productId)?.current

  const submit = async (again: boolean) => {
    const m = { date, productId: productId ?? 0, qty: parseQty(qty), kg: parseQty(kg) }
    const errs = validateMovement(m, !!product)
    // TODO logic: kiểm tra xuất vượt tồn, quy đổi kg → ĐVT, khoá sửa phiếu cũ…
    setErrors(errs)
    if (errs.length) return
    await saveMovement(kind, {
      ...(initial as Row),
      ...m,
      [t.partyKey]: party.trim() || null,
      note: note.trim() || null,
    } as Row)
    if (again) {
      setProductId(null)
      setQty('')
      setKg('')
      setNote('')
    } else onClose()
  }

  const remove = async () => {
    if (initial.id && confirm('Xoá dòng này?')) {
      await deleteMovement(kind, initial.id)
      onClose()
    }
  }

  return (
    <Modal
      title={initial.id ? `Sửa phiếu ${kind === 'receipt' ? 'nhập' : 'xuất'}` : t.add}
      onClose={onClose}
      footer={
        <>
          {initial.id && <button className="btn danger ghost" onClick={remove}>Xoá</button>}
          <span className="grow" />
          {!initial.id && <button className="btn" onClick={() => submit(true)}>Lưu & nhập tiếp</button>}
          <button className="btn primary" onClick={() => submit(false)}>Lưu</button>
        </>
      }
    >
      <label className="field">
        <span>Ngày</span>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </label>
      <label className="field">
        <span>Tên hàng</span>
        <ProductPicker products={activeProducts} value={productId} onChange={setProductId} autoFocus={!initial.id} />
      </label>
      {product && (
        <p className="hint">
          {product.group} · ĐVT: <strong>{product.unit}</strong>
          {current != null && <> · Tồn hiện tại: <strong>{fmtQty(current)}</strong></>}
          {product.kgPerUnit != null && <> · {fmtKg(product.kgPerUnit)} kg/{product.unit}</>}
        </p>
      )}
      <div className="grid2">
        <label className="field">
          <span>Số lượng{product ? ` (${product.unit})` : ''}</span>
          <input inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} placeholder="vd: 10 hoặc 4 1/2" />
        </label>
        <label className="field">
          <span>Khối lượng (kg)</span>
          <input inputMode="decimal" value={kg} onChange={(e) => setKg(e.target.value)} placeholder="không bắt buộc" />
        </label>
      </div>
      <label className="field">
        <span>{t.party}</span>
        <input value={party} onChange={(e) => setParty(e.target.value)} placeholder={t.partyHint} />
      </label>
      <label className="field">
        <span>Ghi chú</span>
        <input value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      {errors.length > 0 && (
        <ul className="errors">
          {errors.map((e) => <li key={e}>{e}</li>)}
        </ul>
      )}
    </Modal>
  )
}
