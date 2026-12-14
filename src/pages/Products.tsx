import { useMemo, useState } from 'react'
import { removeProduct, saveProduct, useProducts } from '../lib/repo'
import { fmtKg, fmtQty, normalize, parseQty } from '../lib/format'
import { Empty, Modal, SearchBox } from '../components/ui'
import type { Product } from '../types'

const BLANK: Product = { name: '', group: '', unit: 'bao', openingQty: 0, minQty: null, kgPerUnit: null, note: '', sortOrder: 0, active: true }

export default function ProductsPage() {
  const products = useProducts(true)
  const [q, setQ] = useState('')
  const [showHidden, setShowHidden] = useState(false)
  const [editing, setEditing] = useState<Product | null>(null)

  const filtered = useMemo(() => {
    const n = normalize(q.trim())
    return (products ?? []).filter(
      (p) => (showHidden || p.active) && (!n || normalize(`${p.name} ${p.group}`).includes(n)),
    )
  }, [products, q, showHidden])

  return (
    <>
      <div className="toolbar">
        <SearchBox value={q} onChange={setQ} />
        <label className="check">
          <input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} />
          Hiện hàng đã ẩn
        </label>
        <button className="btn primary" onClick={() => setEditing(BLANK)}>+ Thêm mặt hàng</button>
      </div>

      {!products ? (
        <Empty>Đang tải…</Empty>
      ) : (
        <ul className="cards">
          {filtered.map((p) => (
            <li key={p.id} className={`card row tap ${p.active ? '' : 'faded'}`} onClick={() => setEditing(p)}>
              <div className="grow">
                <div className="strong">{p.name} {!p.active && <small className="muted">(đã ẩn)</small>}</div>
                <small className="muted">
                  {[p.group, p.unit, p.kgPerUnit != null && `${fmtKg(p.kgPerUnit)} kg/${p.unit}`, p.note].filter(Boolean).join(' · ')}
                </small>
              </div>
              <div className="right">
                <small className="muted">Tồn đầu</small>
                <div className="strong">{fmtQty(p.openingQty)}</div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {editing && products && <ProductForm initial={editing} all={products} onClose={() => setEditing(null)} />}
    </>
  )
}

function ProductForm({ initial, all, onClose }: { initial: Product; all: Product[]; onClose: () => void }) {
  const [f, setF] = useState({
    ...initial,
    openingQty: fmtQty(initial.openingQty),
    minQty: fmtQty(initial.minQty),
    kgPerUnit: fmtKg(initial.kgPerUnit),
  })
  const [err, setErr] = useState('')
  const groups = [...new Set(all.map((p) => p.group).filter(Boolean))]
  const units = [...new Set(all.map((p) => p.unit).filter(Boolean))]
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value })

  const submit = async () => {
    const name = f.name.trim()
    if (!name) return setErr('Nhập tên hàng')
    if (all.some((p) => p.id !== initial.id && p.name.toLowerCase() === name.toLowerCase())) return setErr('Tên hàng đã tồn tại')
    await saveProduct({
      ...initial,
      name,
      group: f.group.trim(),
      unit: f.unit.trim(),
      note: f.note.trim(),
      openingQty: parseQty(f.openingQty) ?? 0,
      minQty: parseQty(f.minQty),
      kgPerUnit: parseQty(f.kgPerUnit),
      active: f.active,
    })
    onClose()
  }

  const remove = async () => {
    if (!initial.id || !confirm(`Xoá "${initial.name}"?`)) return
    const r = await removeProduct(initial.id)
    if (r === 'hidden') alert('Mặt hàng đã có phiếu nhập/xuất nên được ẩn thay vì xoá.')
    onClose()
  }

  return (
    <Modal
      title={initial.id ? 'Sửa mặt hàng' : 'Thêm mặt hàng'}
      onClose={onClose}
      footer={
        <>
          {initial.id && <button className="btn danger ghost" onClick={remove}>Xoá</button>}
          <span className="grow" />
          <button className="btn" onClick={onClose}>Huỷ</button>
          <button className="btn primary" onClick={submit}>Lưu</button>
        </>
      }
    >
      <label className="field">
        <span>Tên hàng</span>
        <input value={f.name} onChange={set('name')} autoFocus={!initial.id} />
      </label>
      <div className="grid2">
        <label className="field">
          <span>Nhóm</span>
          <input value={f.group} onChange={set('group')} list="groups" />
          <datalist id="groups">{groups.map((g) => <option key={g} value={g} />)}</datalist>
        </label>
        <label className="field">
          <span>ĐVT</span>
          <input value={f.unit} onChange={set('unit')} list="units" />
          <datalist id="units">{units.map((u) => <option key={u} value={u} />)}</datalist>
        </label>
        <label className="field">
          <span>Tồn đầu kỳ</span>
          <input inputMode="decimal" value={f.openingQty} onChange={set('openingQty')} />
        </label>
        <label className="field">
          <span>Tồn tối thiểu</span>
          <input inputMode="decimal" value={f.minQty} onChange={set('minQty')} placeholder="báo Sắp hết" />
        </label>
        <label className="field">
          <span>Số kg / ĐVT</span>
          <input inputMode="decimal" value={f.kgPerUnit} onChange={set('kgPerUnit')} />
        </label>
        <label className="check field-check">
          <input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />
          Đang kinh doanh
        </label>
      </div>
      <label className="field">
        <span>Ghi chú</span>
        <input value={f.note} onChange={set('note')} />
      </label>
      {err && <ul className="errors"><li>{err}</li></ul>}
    </Modal>
  )
}
