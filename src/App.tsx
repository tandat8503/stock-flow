import { NavLink, Route, Routes, Navigate, useLocation } from 'react-router-dom'
import InventoryPage from './pages/Inventory'
import MovementsPage from './pages/Movements'
import ReportPage from './pages/Report'
import ProductsPage from './pages/Products'
import SettingsPage from './pages/Settings'
import InvoicePage from './pages/Invoice'

const NAV = [
  { to: '/', label: 'Tồn kho', icon: '▦', end: true },
  { to: '/nhap', label: 'Nhập kho', icon: '↓' },
  { to: '/xuat', label: 'Xuất kho', icon: '↑' },
  { to: '/len-don', label: 'Lên đơn', icon: '✎' },
  { to: '/bao-cao', label: 'Báo cáo', icon: '≡' },
  { to: '/mat-hang', label: 'Mặt hàng', icon: '◫' },
]

const TITLES: Record<string, string> = {
  '/': 'Tồn kho hiện tại',
  '/nhap': 'Nhập kho',
  '/xuat': 'Xuất kho',
  '/bao-cao': 'Báo cáo Nhập – Xuất – Tồn',
  '/mat-hang': 'Danh mục mặt hàng',
  '/len-don': 'Lên đơn',
  '/cai-dat': 'Cài đặt & sao lưu',
}

export default function App() {
  const { pathname } = useLocation()
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <img src="/icons/icon-192.png" alt="" />
          <div>
            <strong>Kho hàng</strong>
            <small>Nhập – Xuất – Tồn</small>
          </div>
        </div>
        <nav>
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end}>
              <span className="ico">{n.icon}</span>
              {n.label}
            </NavLink>
          ))}
        </nav>
        <NavLink to="/cai-dat" className="sidebar-foot">
          <span className="ico">⚙</span>Cài đặt & sao lưu
        </NavLink>
      </aside>

      <main className="main">
        <header className="topbar">
          <h1>{TITLES[pathname] ?? 'Kho hàng'}</h1>
          <NavLink to="/cai-dat" className="icon-btn mobile-only" aria-label="Cài đặt">⚙</NavLink>
        </header>
        <div className="content">
          <Routes>
            <Route path="/" element={<InventoryPage />} />
            <Route path="/nhap" element={<MovementsPage kind="receipt" key="receipt" />} />
            <Route path="/xuat" element={<MovementsPage kind="issue" key="issue" />} />
            <Route path="/len-don" element={<InvoicePage />} />
            <Route path="/bao-cao" element={<ReportPage />} />
            <Route path="/mat-hang" element={<ProductsPage />} />
            <Route path="/cai-dat" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </div>
      </main>

      <nav className="tabbar">
        {NAV.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.end}>
            <span className="ico">{n.icon}</span>
            <span>{n.label.replace(' kho', '')}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  )
}
