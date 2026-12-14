import { useMemo, useState } from 'react'
import { useStock } from '../lib/repo'
import { fmtKg, fmtQty, normalize } from '../lib/format'
import { Chips, Empty, SearchBox, StatusBadge } from '../components/ui'
import type { StockRow, StockStatus } from '../types'
import { AdjustHistory, AdjustStockModal } from '../components/AdjustStock'

type StatusFilter = 'all' | StockStatus

export default function InventoryPage() {
  const rows = useStock()
  const [q, setQ] = useState('')
  const [group, setGroup] = useState('all')
  const [status, setStatus] = useState<StatusFilter>('all')
  const [adjusting, setAdjusting] = useState<StockRow | null>(null)
  const [showHistory, setShowHistory] = useState(false)

  const groups = useMemo(() => [...new Set((rows ?? []).map((r) => r.product.group).filter(Boolean))], [rows])

  const filtered = useMemo(() => {
    const n = normalize(q.trim())
    return (rows ?? []).filter(
      (r) =>
        (group === 'all' || r.product.group === group) &&
        (status === 'all' || r.status === status) &&
        (!n || normalize(`${r.product.name} ${r.product.group}`).includes(n)),
    )
  }, [rows, q, group, status])

  if (!rows) return <Empty>Đang tải…</Empty>

  const count = (s: StockStatus) => rows.filter((r) => r.status === s).length

  return (
    <>
      <section className="stats">
        <button className={`stat ${status === 'all' ? 'on' : ''}`} onClick={() => setStatus('all')}>
          <small>Mặt hàng</small>
          <strong>{rows.length}</strong>
        </button>
        <button className={`stat warn ${status === 'low' ? 'on' : ''}`} onClick={() => setStatus(status === 'low' ? 'all' : 'low')}>
          <small>Sắp hết</small>
          <strong>{count('low')}</strong>
        </button>
        <button className={`stat danger ${status === 'out' ? 'on' : ''}`} onClick={() => setStatus(status === 'out' ? 'all' : 'out')}>
          <small>Hết hàng</small>
          <strong>{count('out')}</strong>
        </button>
      </section>

      <div className="toolbar">
        <SearchBox value={q} onChange={setQ} />
        <button className={`btn ${showHistory ? 'primary' : ''}`} onClick={() => setShowHistory((v) => !v)}>
          {showHistory ? 'Ẩn lịch sử' : 'Lịch sử cập nhật tồn'}
        </button>
      </div>
      {showHistory && (
        <section className="history-panel">
          <h3>Lịch sử cập nhật tồn</h3>
          <AdjustHistory />
        </section>
      )}
      <Chips
        value={group}
        onChange={setGroup}
        options={[{ value: 'all', label: 'Tất cả nhóm' }, ...groups.map((g) => ({ value: g, label: g }))]}
      />

      {filtered.length === 0 ? (
        <Empty>Không có mặt hàng phù hợp.</Empty>
      ) : (
        <>
          {/* Máy tính: bảng giống sheet Tồn kho */}
          <div className="table-wrap desktop-only">
            <table>
              <thead>
                <tr>
                  <th>Tên hàng</th>
                  <th>Nhóm</th>
                  <th>ĐVT</th>
                  <th className="num">Tồn đầu kỳ</th>
                  <th className="num">Tổng nhập</th>
                  <th className="num">Tổng xuất</th>
                  <th className="num">Điều chỉnh</th>
                  <th className="num">Tồn hiện tại</th>
                  <th className="num">Tồn tối thiểu</th>
                  <th>Trạng thái</th>
                  <th className="num">Kg/ĐVT</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {filtered.map((r) => (
                  <tr key={r.product.id}>
                    <td className="strong">{r.product.name}</td>
                    <td>{r.product.group}</td>
                    <td>{r.product.unit}</td>
                    <td className="num">{fmtQty(r.product.openingQty)}</td>
                    <td className="num pos">{r.totalIn ? fmtQty(r.totalIn) : '–'}</td>
                    <td className="num neg">{r.totalOut ? fmtQty(r.totalOut) : '–'}</td>
                    <td className="num">{r.totalAdj ? (r.totalAdj > 0 ? '+' : '') + fmtQty(r.totalAdj) : '–'}</td>
                    <td className="num strong">{fmtQty(r.current)}</td>
                    <td className="num">{fmtQty(r.product.minQty)}</td>
                    <td><StatusBadge status={r.status} /></td>
                    <td className="num muted">{fmtKg(r.product.kgPerUnit)}</td>
                    <td>
                      <button className="btn sm-btn" onClick={() => setAdjusting(r)}>Cập nhật tồn</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* iPhone: danh sách thẻ */}
          <ul className="cards mobile-only">
            {filtered.map((r) => (
              <li key={r.product.id} className="card row tap" onClick={() => setAdjusting(r)}>
                <div className="grow">
                  <div className="strong">{r.product.name}</div>
                  <small className="muted">
                    {r.product.group} · Nhập {fmtQty(r.totalIn)} · Xuất {fmtQty(r.totalOut)}
                  </small>
                </div>
                <div className="right">
                  <div className="big">
                    {fmtQty(r.current)} <small>{r.product.unit}</small>
                  </div>
                  {r.status !== 'ok' && <StatusBadge status={r.status} />}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      {adjusting && <AdjustStockModal row={adjusting} onClose={() => setAdjusting(null)} />}
    </>
  )
}
