import { useMemo, useState } from 'react'
import { useAllMovements, useProducts } from '../lib/repo'
import { computeReport } from '../lib/stock'
import { fmtDate, fmtQty, monthRange, normalize } from '../lib/format'
import { Empty, SearchBox } from '../components/ui'

export default function ReportPage() {
  const products = useProducts()
  const mv = useAllMovements()
  const [[from, to], setRange] = useState(() => monthRange())
  const [q, setQ] = useState('')
  const [onlyActive, setOnlyActive] = useState(false)

  const rows = useMemo(() => {
    if (!products || !mv) return undefined
    const n = normalize(q.trim())
    return computeReport(products, mv.receipts, mv.issues, from, to, mv.adjustments).filter(
      (r) =>
        (!onlyActive || r.inQty || r.outQty || r.adjQty) &&
        (!n || normalize(`${r.product.name} ${r.product.group}`).includes(n)),
    )
  }, [products, mv, from, to, q, onlyActive])

  const exportCsv = () => {
    if (!rows) return
    const head = ['STT', 'Tên hàng', 'Nhóm', 'ĐVT', 'Tồn đầu kỳ', 'Nhập trong kỳ', 'Xuất trong kỳ', 'Điều chỉnh', 'Tồn cuối kỳ']
    const lines = rows.map((r, i) =>
      [i + 1, r.product.name, r.product.group, r.product.unit, fmtQty(r.opening), fmtQty(r.inQty), fmtQty(r.outQty), fmtQty(r.adjQty), fmtQty(r.closing)]
        .map((c) => `"${String(c).replace(/"/g, '""')}"`)
        .join(','),
    )
    const blob = new Blob(['﻿' + [head.join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `bao-cao-NXT_${from}_${to}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  return (
    <>
      <div className="toolbar">
        <label className="field inline">
          <span>Từ</span>
          <input type="date" value={from} onChange={(e) => setRange([e.target.value, to])} />
        </label>
        <label className="field inline">
          <span>Đến</span>
          <input type="date" value={to} onChange={(e) => setRange([from, e.target.value])} />
        </label>
        <SearchBox value={q} onChange={setQ} />
        <label className="check">
          <input type="checkbox" checked={onlyActive} onChange={(e) => setOnlyActive(e.target.checked)} />
          Chỉ hàng có phát sinh
        </label>
        <button className="btn" onClick={exportCsv}>Xuất CSV</button>
      </div>
      <p className="summary">Kỳ {fmtDate(from)} – {fmtDate(to)}</p>

      {!rows ? (
        <Empty>Đang tải…</Empty>
      ) : rows.length === 0 ? (
        <Empty>Không có dữ liệu.</Empty>
      ) : (
        <div className="table-wrap">
          <table className="report">
            <thead>
              <tr>
                <th>Tên hàng</th>
                <th className="desktop-cell">Nhóm</th>
                <th className="desktop-cell">ĐVT</th>
                <th className="num">Đầu kỳ</th>
                <th className="num">Nhập</th>
                <th className="num">Xuất</th>
                <th className="num">Điều chỉnh</th>
                <th className="num">Cuối kỳ</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.product.id}>
                  <td className="strong">{r.product.name}</td>
                  <td className="desktop-cell">{r.product.group}</td>
                  <td className="desktop-cell">{r.product.unit}</td>
                  <td className="num">{fmtQty(r.opening)}</td>
                  <td className="num pos">{r.inQty ? fmtQty(r.inQty) : '–'}</td>
                  <td className="num neg">{r.outQty ? fmtQty(r.outQty) : '–'}</td>
                  <td className="num">{r.adjQty ? (r.adjQty > 0 ? '+' : '') + fmtQty(r.adjQty) : '–'}</td>
                  <td className="num strong">{fmtQty(r.closing)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}
