import { useEffect, useState } from "react";
import { Printer } from "lucide-react";
import { api } from "../services/api";

export default function SalesPage() {
  const [sales, setSales] = useState([]);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");

  async function load() {
    try {
      const response = await api.get("/sales", { params: search ? { search } : {} });
      setSales(response.data.data);
    } catch (loadError) {
      setError(loadError?.response?.data?.error?.message ?? "Could not load sales");
    }
  }

  useEffect(() => { load(); }, [search]);

  async function cancelSale(id) {
    const reason = window.prompt("Cancellation reason:");
    if (!reason) return;
    try {
      await api.post(`/sales/${id}/cancel`, { reason, idempotencyKey: crypto.randomUUID() });
      await load();
    } catch (cancelError) {
      setError(cancelError?.response?.data?.error?.message ?? "Could not cancel sale");
    }
  }

  return (
    <div className="page">
      <div className="page-heading"><div><span className="eyebrow">Transactions</span><h1>Sales</h1></div></div>
      {error && <div className="alert">{error}</div>}
      <div className="toolbar"><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search invoice" /></div>
      <div className="table-card">
        {sales.length === 0 ? <div className="empty"><p>No sales found</p></div> : (
          <table><thead><tr><th>Invoice</th><th>Date</th><th>Cashier</th><th>Payment</th><th>Total</th><th>Status</th><th></th></tr></thead>
            <tbody>{sales.map((sale) => (
              <tr key={sale.id}>
                <td><strong>{sale.invoiceNumber}</strong></td>
                <td>{new Date(sale.createdAt).toLocaleString()}</td>
                <td>{sale.cashier?.firstName} {sale.cashier?.lastName}</td>
                <td>{sale.payments?.map((payment) => payment.method).join(", ")}</td>
                <td>₹{Number(sale.grandTotal).toFixed(2)}</td>
                <td><span className={`status ${sale.status.toLowerCase() === "completed" ? "active" : "inactive"}`}>{sale.status}</span></td>
                <td className="row-actions">
                  {sale.status !== "CANCELLED" && <button onClick={() => cancelSale(sale.id)}>Cancel</button>}
                </td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
    </div>
  );
}
