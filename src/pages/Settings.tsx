import { useRef, useState } from 'react'
import { exportBackup, resetToSeed, restoreBackup, type Backup } from '../db'
import { todayISO } from '../lib/format'

export default function SettingsPage() {
  const file = useRef<HTMLInputElement>(null)
  const [msg, setMsg] = useState('')

  const download = async () => {
    const data = await exportBackup()
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `kho-sao-luu_${todayISO()}.json`
    a.click()
    URL.revokeObjectURL(a.href)
    setMsg('Đã tải file sao lưu.')
  }

  const upload = async (f: File) => {
    try {
      const data = JSON.parse(await f.text()) as Backup
      if (!Array.isArray(data.products) || !Array.isArray(data.receipts) || !Array.isArray(data.issues)) throw new Error()
      if (!confirm(`Thay toàn bộ dữ liệu hiện tại bằng file "${f.name}"?`)) return
      await restoreBackup(data)
      setMsg(`Đã khôi phục: ${data.products.length} mặt hàng, ${data.receipts.length} dòng nhập, ${data.issues.length} dòng xuất.`)
    } catch {
      setMsg('File không đúng định dạng sao lưu.')
    }
  }

  const reset = async () => {
    if (!confirm('Xoá dữ liệu hiện tại và nạp lại dữ liệu gốc từ Google Sheet?')) return
    await resetToSeed()
    setMsg('Đã nạp lại dữ liệu gốc.')
  }

  return (
    <div className="settings">
      <section className="card">
        <h3>Sao lưu dữ liệu</h3>
        <p className="muted">
          Dữ liệu đang lưu ngay trên thiết bị này (máy tính và iPhone lưu riêng). Nên tải file sao lưu định kỳ;
          có thể dùng file này để chuyển dữ liệu sang thiết bị khác.
        </p>
        <div className="row gap">
          <button className="btn primary" onClick={download}>Tải file sao lưu</button>
          <button className="btn" onClick={() => file.current?.click()}>Khôi phục từ file…</button>
          <input ref={file} type="file" accept="application/json" hidden onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
        </div>
      </section>

      <section className="card">
        <h3>Cài app lên iPhone</h3>
        <ol className="muted">
          <li>Mở trang web bằng Safari.</li>
          <li>Bấm nút Chia sẻ (ô vuông có mũi tên).</li>
          <li>Chọn “Thêm vào MH chính”. App sẽ mở toàn màn hình và dùng được khi mất mạng.</li>
        </ol>
      </section>

      <section className="card">
        <h3>Dữ liệu gốc</h3>
        <p className="muted">Nạp lại dữ liệu đã chuyển từ file Google Sheet (99 mặt hàng, phiếu nhập/xuất tới 12/12/2026).</p>
        <button className="btn danger ghost" onClick={reset}>Nạp lại dữ liệu gốc</button>
      </section>

      {msg && <p className="toast">{msg}</p>}
    </div>
  )
}
