import { Navigate, Route, Routes } from "react-router-dom";
import LoginPage from "./pages/LoginPage";
import { useAuthStore } from "./stores/authStore";
import CategoriesPage from "./pages/CategoriesPage";
import PosPage from "./pages/PosPage";
import SalesPage from "./pages/SalesPage";
import DashboardPage from "./pages/DashboardPage";
import SyncStatus from "./components/SyncStatus";

function ProtectedRoute({ children }) {
  const accessToken = useAuthStore((state) => state.accessToken);
  return accessToken ? children : <Navigate to="/login" replace />;
}

function Shell() {
  const { user, logout } = useAuthStore();
  return (
    <main className="shell">
      <aside>
        <div className="brand">SmartShop</div>
        <nav>
          <a href="/">Dashboard</a>
          <a href="/billing">POS Billing</a>
          <a href="/sales">Sales</a>
          <a href="/categories">Categories</a>
          <a href="/inventory">Inventory</a>
        </nav>
      </aside>
      <section>
        <header>
          <SyncStatus />
          <span>{user?.shopName ?? "SmartShop"}</span>
          <button onClick={logout}>Sign out</button>
        </header>
        <div className="content">
          <Routes>
            <Route path="/" element={<DashboardPage />} />
            <Route path="/products" element={<Navigate to="/" replace />} />
            <Route path="/categories" element={<CategoriesPage />} />
            <Route path="/billing" element={<PosPage />} />
            <Route path="/sales" element={<SalesPage />} />
            <Route path="*" element={<div className="page"><h1>Module pending</h1><p>This module is implemented in a later phase.</p></div>} />
          </Routes>
        </div>
      </section>
    </main>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        path="/*"
        element={
          <ProtectedRoute>
            <Shell />
          </ProtectedRoute>
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
