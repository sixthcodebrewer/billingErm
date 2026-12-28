import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Banknote, Boxes, ReceiptText } from "lucide-react";
import { ProductsPage } from "./ProductsPage";
import { getCachedCatalog } from "../offline/catalog";
import { getLocalSales } from "../offline/sales";
import { useAuthStore } from "../stores/authStore";

export default function DashboardPage() {
  const shopId = useAuthStore((state) => state.user?.shopId);
  const [metrics, setMetrics] = useState({ products: 0, lowStock: 0, sales: 0, revenue: 0 });

  const loadMetrics = useCallback(async () => {
    if (!shopId) return;
    const [{ products }, sales] = await Promise.all([
      getCachedCatalog(shopId),
      getLocalSales(shopId)
    ]);
    const today = new Date().toLocaleDateString();
    const todaySales = sales.filter((sale) =>
      new Date(sale.createdAt).toLocaleDateString() === today && sale.status !== "CANCELLED"
    );
    setMetrics({
      products: products.filter((product) => product.isActive).length,
      lowStock: products.filter((product) =>
        product.isActive && Number(product.availableStock) <= Number(product.minimumStock)
      ).length,
      sales: todaySales.length,
      revenue: todaySales.reduce((sum, sale) => sum + Number(sale.grandTotal), 0)
    });
  }, [shopId]);

  useEffect(() => {
    loadMetrics();
    window.addEventListener("smartshop:catalog-updated", loadMetrics);
    window.addEventListener("smartshop:sales-updated", loadMetrics);
    return () => {
      window.removeEventListener("smartshop:catalog-updated", loadMetrics);
      window.removeEventListener("smartshop:sales-updated", loadMetrics);
    };
  }, [loadMetrics]);

  return (
    <div className="dashboard-page">
      <div className="page-heading">
        <div><span className="eyebrow">Shop overview</span><h1>Dashboard</h1></div>
      </div>
      <div className="dashboard-metrics">
        <div className="metric-card"><Boxes /><span>Active products</span><strong>{metrics.products}</strong></div>
        <div className="metric-card"><AlertTriangle /><span>Low stock</span><strong>{metrics.lowStock}</strong></div>
        <div className="metric-card"><ReceiptText /><span>Today's bills on this device</span><strong>{metrics.sales}</strong></div>
        <div className="metric-card"><Banknote /><span>Today's sales on this device</span><strong>₹{metrics.revenue.toFixed(2)}</strong></div>
      </div>
      <section className="dashboard-catalog">
        <div className="catalog-heading">
          <div><span className="eyebrow">Manage catalog</span><h2>Products and stock</h2></div>
          <p>Add, edit, archive, or delete products here. Billing only reads the catalog.</p>
        </div>
        <ProductsPage onCatalogUpdated={loadMetrics} />
      </section>
    </div>
  );
}
