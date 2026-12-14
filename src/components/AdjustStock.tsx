/**
 * Cập nhật tồn kho thủ công + lưu lý do (khách trả hàng, kiểm kho đếm thiếu/dư…).
 * Không sửa phiếu nhập/xuất cũ — mỗi lần cập nhật là 1 dòng "điều chỉnh" riêng, xoá được để hoàn tác.
 */
import { useMemo, useState } from 'react'
import type { Adjustment, Product, StockRow } from '../types'
import { deleteAdjustment, saveAdjustment, useAdjustments, useProducts } from '../lib/repo'
import { ADJUST_REASONS } from '../lib/stock'
import { fmtDate, fmtQty, parseQty, todayISO } from '../lib/format'
import { Modal } from './ui'

type Mode = 'count' | 'delta'

export function AdjustStockModal({ row, onClose }: { row: StockRow; onClose: () => void }) {
  const p = row.product
  const [mode, setMode] = useState<Mode>('count')
  const [value, setValue] = useState('')
  const [sign, setSign] = useState<1 | -1>(1)
  const [reason, setReason] = useState('')
  const [note, setNote] = useState('')
  const [date, setDate] = useState(todayISO())
  const [errors, setErrors] = useState<string[]>([])
  const history = useAdjustments(p.id, 10)

  const n = parseQty(value)
  const delta = n == null ? null : mode === 'count' ? n - row.current : sign * n
  const after = delta == null ? null : row.current + delta

  const save = async () => {
    const errs: string[] = []
    if (n == null) errs.push(mode === 'count' ? 'Nhập số tồn thực tế' : 'Nhập số lượng cần cộng/trừ')
    else if (n < 0) errs.push('Số không được âm')
    else if (delta === 0) errs.push('Tồn không thay đổi')
    if (!reason) errs.push('Chọn lý do cập nhật')
    if (reason === 'Khác' && !note.trim()) errs.push('Ghi rõ lý do vào ô Ghi chú')
    if (!date) errs.push('Thiếu ngày')
    setErrors(errs)
    if (errs.length) return
    await saveAdjustment({
      date,
      productId: p.id!,
      delta: delta!,
      beforeQty: row.current,
      afterQty: after!,
      reason,
      note: note.trim() || null,
      createdAt: '',
    })
    onClose()
  }

  const undo = async (a: Adjustment) => {
    if (confirm(`Huỷ lần cập nhật ngày ${fmtDate(a.date)} (${a.delta > 0 ? '+' : ''}${fmtQty(a.delta)} ${p.unit})?`)) await deleteAdjustment(a.id!)
  }

  return (
    <Modal
      title={`Cập nhật tồn: ${p.name}`}
      onClose={onClose}
      footer={
        <>
          <span className="grow" />
          <button className="btn" onClick={onClose}>Huỷ</button>
          <button className="btn primary" onClick={save}>Lưu cập nhật</button>
        </>
      }
    >
      <div className="adj-now">
        <div>
          <small>Tồn đang ghi nhận</small>
          <strong>{fmtQty(row.current)} <span>{p.unit}</span></strong>
        </div>
        <div className="arrow">→</div>
        <div>
          <small>Tồn sau cập nhật</small>
          <strong className={after == null ? 'muted' : after < 0 ? 'neg' : ''}>
            {after == null ? '…' : fmtQty(after)} <span>{p.unit}</span>
          </strong>
          {delta != null && delta !== 0 && (
            <em className={delta > 0 ? 'pos' : 'neg'}>{delta > 0 ? '+' : ''}{fmtQty(delta)}</em>
          )}
        </div>
      </div>

      <div className="seg">
        <button className={mode === 'count' ? 'on' : ''} onClick={() => setMode('count')}>Nhập số đếm thực tế</button>
        <button className={mode === 'delta' ? 'on' : ''} onClick={() => setMode('delta')}>Cộng / trừ số lượng</button>
      </div>

      {mode === 'count' ? (
        <label className="field">
          <span>Tồn thực tế đếm được ({p.unit})</span>
          <input autoFocus inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} placeholder={`vd: ${fmtQty(row.current)}`} />
        </label>
      ) : (
        <div className="field">
          <span>Số lượng ({p.unit})</span>
          <div className="row gap nowrap">
            <div className="seg small-seg">
              <button className={sign === 1 ? 'on pos' : ''} onClick={() => setSign(1)}>+ Tăng</button>
              <button className={sign === -1 ? 'on neg' : ''} onClick={() => setSign(-1)}>− Giảm</button>
            </div>
            <input autoFocus inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} placeholder="vd: 2" />
          </div>
        </div>
      )}

      <div className="field">
        <span>Lý do</span>
        <div className="reason-chips">
          {ADJUST_REASONS.map((r) => (
            <button key={r} className={`chip ${reason === r ? 'on' : ''}`} onClick={() => setReason(r)}>{r}</button>
          ))}
        </div>
      </div>
      <div className="grid2">
        <label className="field">
          <span>Ngày</span>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label className="field">
          <span>Ghi chú {reason === 'Khác' ? '(bắt buộc)' : ''}</span>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="vd: Khách Minh Chi trả 2 bao" />
        </label>
      </div>
      {errors.length > 0 && <ul className="errors">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}

      {history && history.length > 0 && (
        <>
          <h4 className="sec">Các lần cập nhật trước</h4>
          <ul className="adj-list">
            {history.map((a) => (
              <AdjItem key={a.id} a={a} unit={p.unit} onUndo={() => undo(a)} />
            ))}
          </ul>
        </>
      )}
    </Modal>
  )
}

function AdjItem({ a, unit, name, onUndo }: { a: Adjustment; unit?: string; name?: string; onUndo: () => void }) {
  return (
    <li>
      <div className="grow">
        <div>
          <span className="muted">{fmtDate(a.date)}</span> · {name && <strong>{name} · </strong>}
          <span className="adj-reason">{a.reason}</span>
        </div>
        <small className="muted">
          {fmtQty(a.beforeQty)} → {fmtQty(a.afterQty)} {unit}
          {a.note ? ` · ${a.note}` : ''}
        </small>
      </div>
      <strong className={a.delta > 0 ? 'pos' : 'neg'}>{a.delta > 0 ? '+' : ''}{fmtQty(a.delta)}</strong>
      <button className="icon-btn sm" onClick={onUndo} title="Huỷ lần cập nhật này">↶</button>
    </li>
  )
}

/** Lịch sử cập nhật tồn của tất cả mặt hàng (trang Tồn kho) */
export function AdjustHistory() {
  const list = useAdjustments(null, 200)
  const products = useProducts(true)
  const pMap = useMemo(() => new Map((products ?? []).map((p) => [p.id!, p] as [number, Product])), [products])
  if (!list) return null
  if (list.length === 0) return <p className="muted small">Chưa có lần cập nhật tồn nào.</p>
  const undo = async (a: Adjustment) => {
    const p = pMap.get(a.productId)
    if (confirm(`Huỷ lần cập nhật ${p?.name ?? ''} ngày ${fmtDate(a.date)}? Tồn sẽ trở lại như trước.`)) await deleteAdjustment(a.id!)
  }
  return (
    <ul className="adj-list card">
      {list.map((a) => {
        const p = pMap.get(a.productId)
        return <AdjItem key={a.id} a={a} unit={p?.unit} name={p?.name ?? '(đã xoá)'} onUndo={() => undo(a)} />
      })}
    </ul>
  )
}
