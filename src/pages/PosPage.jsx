import { useEffect, useMemo, useState } from "react";
import { Barcode, Minus, Plus, Printer, Search, Trash2 } from "lucide-react";
import { useAuthStore } from "../stores/authStore";
import { getCachedCatalog, refreshLocalCatalog } from "../offline/catalog";
import { getLocalSales, saveSaleLocally } from "../offline/sales";
import { syncPendingSales } from "../offline/syncEngine";
import { calculateLocalSale } from "../offline/billing";

export default function PosPage() {
  const [products, setProducts] = useState([]);
  const [search, setSearch] = useState("");
  const [cart, setCart] = useState([]);
  const [discount, setDiscount] = useState(0);
  const [paymentMethod, setPaymentMethod] = useState("CASH");
  const [amountReceived, setAmountReceived] = useState("");
  const [splitPayments, setSplitPayments] = useState([
    { id: "split-cash", method: "CASH", amount: "" },
    { id: "split-upi", method: "UPI", amount: "" }
  ]);
  const [roundOffEnabled, setRoundOffEnabled] = useState(false);
  const [taxMode, setTaxMode] = useState("INTRA_STATE");
  const [error, setError] = useState("");
  const [completedSale, setCompletedSale] = useState(null);
  const [recentSales, setRecentSales] = useState([]);
  const [connection, setConnection] = useState(navigator.onLine);
  const user = useAuthStore((state) => state.user);
  const shopId = user?.shopId;

  useEffect(() => {
    if (!shopId) return undefined;
    let active = true;
    async function loadCatalog() {
      try {
        const cached = await getCachedCatalog(shopId);
        if (active && cached.products.length) setProducts(cached.products);
      } catch (cacheError) {
        console.error("Could not read the local catalog", cacheError);
      }
      try {
        const fresh = await refreshLocalCatalog(shopId);
        if (active) setProducts(fresh.products);
      } catch (loadError) {
        const local = await getCachedCatalog(shopId);
        if (active && !local.products.length) {
          setError(loadError?.response?.data?.error?.message ?? "Catalog unavailable. Connect to the server for initial product sync.");
        }
      }
      if (active) setRecentSales(await getLocalSales(shopId));
    }
    loadCatalog();

    const onNetwork = async () => {
      setConnection(navigator.onLine);
      if (navigator.onLine) {
        await syncPendingSales();
        try {
          const fresh = await refreshLocalCatalog(shopId);
          if (active) setProducts(fresh.products);
          if (active) setRecentSales(await getLocalSales(shopId));
        } catch (syncError) {
          console.error("Reconnect sync failed", syncError);
        }
      }
    };
    window.addEventListener("online", onNetwork);
    window.addEventListener("offline", onNetwork);
    return () => {
      active = false;
      window.removeEventListener("online", onNetwork);
      window.removeEventListener("offline", onNetwork);
    };
  }, [shopId]);

  const visibleProducts = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return products;
    return products.filter((product) =>
      product.name.toLowerCase().includes(term) ||
      product.sku?.toLowerCase().includes(term) ||
      product.barcode?.toLowerCase().includes(term)
    );
  }, [products, search]);

  const totals = useMemo(() => {
    if (!cart.length) {
      return {
        subtotal: 0, discount: 0, taxable: 0, tax: 0, cgst: 0,
        sgst: 0, grandTotal: 0, roundOff: 0, calculatedItems: []
      };
    }
    try {
      return calculateLocalSale(cart, discount, roundOffEnabled, taxMode);
    } catch (calculationError) {
      return {
        subtotal: 0, discount: 0, taxable: 0, tax: 0, cgst: 0,
        sgst: 0, grandTotal: 0, roundOff: 0, calculatedItems: [],
        error: calculationError.message
      };
    }
  }, [cart, discount, roundOffEnabled, taxMode]);

  function addProduct(product) {
    if (Number(product.availableStock) <= 0) {
      setError(`${product.name} is out of stock`);
      return;
    }
    setError("");
    setCart((current) => {
      const existing = current.find((item) => item.id === product.id);
      if (existing) {
        if (existing.quantity >= Number(product.availableStock)) return current;
        return current.map((item) => item.id === product.id ? { ...item, quantity: item.quantity + 1 } : item);
      }
      return [...current, { ...product, quantity: 1, discount: 0 }];
    });
  }

  function setQuantity(id, quantity) {
    setCart((current) => current.map((item) => {
      if (item.id !== id) return item;
      const max = Number(item.availableStock);
      return { ...item, quantity: Math.max(1, Math.min(max, quantity)) };
    }));
  }

  function setItemDiscount(id, value) {
    setCart((current) => current.map((item) =>
      item.id === id ? { ...item, discount: Math.max(0, Number(value || 0)) } : item
    ));
  }

  function handleProductSearchKeyDown(event) {
    if (event.key !== "Enter") return;
    event.preventDefault();
    const term = search.trim().toLowerCase();
    const exact = products.find((product) =>
      [product.barcode, product.sku].some((value) => value?.toLowerCase() === term)
    );
    if (exact) {
      addProduct(exact);
      setSearch("");
    } else if (visibleProducts.length === 1) {
      addProduct(visibleProducts[0]);
      setSearch("");
    } else {
      setError(term ? "No exact barcode or SKU match. Choose a product from the results." : "Scan or enter a product code.");
    }
  }

  async function completeSale() {
    if (!user?.shopId || !user?.id) {
      setError("Your local session is missing shop details. Sign in again while connected.");
      return;
    }
    if (!cart.length) {
      setError("Add at least one product");
      return;
    }
    setError("");
    try {
      const payments = paymentMethod === "SPLIT"
        ? splitPayments.map(({ method, amount }) => ({
          method,
          amount: Number(amount || 0)
        }))
        : [{
          method: paymentMethod,
          amount: paymentMethod === "CREDIT"
            ? 0
            : Number(amountReceived || totals.grandTotal)
        }];
      const localSale = await saveSaleLocally({
        shopId: user.shopId,
        userId: user.id,
        items: cart,
        overallDiscount: Number(discount || 0),
        payments,
        roundOffEnabled,
        taxMode
      });
      setCompletedSale(localSale);
      setCart([]);
      setDiscount(0);
      setAmountReceived("");
      setSplitPayments([
        { id: "split-cash", method: "CASH", amount: "" },
        { id: "split-upi", method: "UPI", amount: "" }
      ]);
      setProducts(await getCachedCatalog(user.shopId).then((catalog) => catalog.products));
      setRecentSales(await getLocalSales(user.shopId));
      if (navigator.onLine) {
        await syncPendingSales();
        const updated = await getLocalSales(user.shopId);
        setRecentSales(updated);
        const syncedSale = updated.find((sale) => sale.id === localSale.id);
        if (syncedSale) setCompletedSale(syncedSale);
      }
    } catch (saleError) {
      setError(saleError?.response?.data?.error?.message ?? saleError?.message ?? "Could not save sale locally");
    }
  }

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (character) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[character]);
  }

  function printReceipt(sale = completedSale) {
    if (!sale) return;
    const rows = sale.items.map((item) =>
      `<tr><td>${escapeHtml(item.product?.name)}</td><td>${escapeHtml(item.quantity)}</td><td>₹${Number(item.total).toFixed(2)}</td></tr>`
    ).join("");
    const taxBreakdown = sale.taxMode === "INTER_STATE"
      ? `<p>IGST: ₹${Number(sale.igstAmount ?? 0).toFixed(2)}</p>`
      : `<p>CGST: ₹${Number(sale.cgstAmount ?? 0).toFixed(2)}</p><p>SGST: ₹${Number(sale.sgstAmount ?? 0).toFixed(2)}</p>`;
    const receipt = window.open("", "_blank", "width=420,height=700");
    if (!receipt) {
      setError("Allow pop-ups to print the invoice");
      return;
    }
    receipt.document.write(`<!doctype html><html><head><title>${escapeHtml(sale.invoiceNumber)}</title>
      <style>body{font-family:Arial,sans-serif;width:320px;margin:20px auto}h1{text-align:center;font-size:18px}table{width:100%;border-collapse:collapse}td,th{padding:6px 2px;border-bottom:1px solid #ddd;text-align:left;font-size:12px}.totals{text-align:right;margin-top:12px}@media print{@page{margin:4mm}}</style></head>
      <body><h1>SmartShop</h1><p><strong>Invoice:</strong> ${escapeHtml(sale.invoiceNumber)}${sale.pendingServerValidation ? " (PENDING SYNC)" : ""}<br><strong>Date:</strong> ${escapeHtml(new Date(sale.createdAt).toLocaleString())}</p>
      <table><thead><tr><th>Item</th><th>Qty</th><th>Total</th></tr></thead><tbody>${rows}</tbody></table>
      <div class="totals"><p>Subtotal: ₹${Number(sale.subtotal).toFixed(2)}</p><p>Discount: ₹${Number(sale.discount).toFixed(2)}</p><p>Taxable amount: ₹${Number(sale.taxableAmount).toFixed(2)}</p>${taxBreakdown}<p>Round-off: ₹${Number(sale.roundOff ?? 0).toFixed(2)}</p><p><strong>Grand Total: ₹${Number(sale.grandTotal).toFixed(2)}</strong></p><p>Paid: ₹${Number(sale.amountReceived).toFixed(2)} | Due: ₹${Number(sale.balanceDue).toFixed(2)}</p><p>Change: ₹${Number(sale.changeReturned ?? 0).toFixed(2)}</p></div>
      <script>window.onload=()=>{window.print()}</script></body></html>`);
    receipt.document.close();
  }

  return (
    <div className="pos-page">
      <div className="pos-products">
        <div className="page-heading"><div><span className="eyebrow">Counter</span><h1>POS Billing</h1><p className="billing-hint">Selling price is before GST; tax is calculated and added to the bill.</p></div></div>
        <div className={`offline-banner ${connection ? "online" : "offline"}`}>
          {connection ? "Online — sales are saved locally before server validation." : "Offline — sales are saved on this device and will sync when the server is reachable."}
        </div>
        {error && <div className="alert">{error}</div>}
        <label className="search-box pos-search"><Search size={16} /><Barcode size={16} /><input autoFocus value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={handleProductSearchKeyDown} placeholder="Search or scan barcode, press Enter to add" /></label>
        <div className="product-grid">
          {visibleProducts.map((product) => (
            <button className="product-tile" key={product.id} onClick={() => addProduct(product)}>
              <strong>{product.name}</strong>
              <span>₹{Number(product.sellingPrice).toFixed(2)}</span>
              <small>{product.availableStock} in stock</small>
            </button>
          ))}
          {!visibleProducts.length && <div className="empty"><p>No matching products. <a href="/">Add products from Dashboard.</a></p></div>}
        </div>
      </div>
      <aside className="cart-panel">
        <h2>Current bill</h2>
        <div className="cart-items">
          {cart.map((item) => (
            <div className="cart-item" key={item.id}>
              <div className="cart-name"><strong>{item.name}</strong><span>₹{Number(item.sellingPrice).toFixed(2)} each · GST {item.gstPercentage}%</span></div>
              <div className="quantity">
                <button onClick={() => setQuantity(item.id, item.quantity - 1)}><Minus size={14} /></button>
                <input type="number" min="1" value={item.quantity} onChange={(e) => setQuantity(item.id, Number(e.target.value))} />
                <button onClick={() => setQuantity(item.id, item.quantity + 1)}><Plus size={14} /></button>
              </div>
              <input className="item-discount" type="number" min="0" max={item.sellingPrice} step="0.01" value={item.discount} onChange={(e) => setItemDiscount(item.id, e.target.value)} title="Discount per unit" aria-label={`Discount per unit for ${item.name}`} />
              <button className="remove" onClick={() => setCart((current) => current.filter((row) => row.id !== item.id))}><Trash2 size={15} /></button>
              <div className="cart-line-total">Line total incl. GST: ₹{(Number(totals.calculatedItems.find((line) => line.item.id === item.id)?.totalPaise ?? 0) / 100).toFixed(2)}</div>
            </div>
          ))}
          {!cart.length && <div className="empty"><p>Cart is empty</p></div>}
        </div>
        <div className="cart-summary">
          <label>Bill discount ₹<input type="number" min="0" step="0.01" value={discount} onChange={(e) => setDiscount(e.target.value)} /></label>
          <label>GST type
            <select value={taxMode} onChange={(e) => setTaxMode(e.target.value)}>
              <option value="INTRA_STATE">Within state — CGST + SGST</option>
              <option value="INTER_STATE">Inter-state — IGST</option>
            </select>
          </label>
          <label className="round-toggle"><input type="checkbox" checked={roundOffEnabled} onChange={(e) => setRoundOffEnabled(e.target.checked)} /> Round to nearest rupee</label>
          <label>Payment method
            <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
              <option value="CASH">Cash</option><option value="UPI">UPI</option><option value="CARD">Card</option>
              <option value="BANK_TRANSFER">Bank Transfer</option><option value="CREDIT">Credit/Udhar</option><option value="SPLIT">Split payment</option>
            </select>
          </label>
          {paymentMethod === "SPLIT" ? (
            <div className="split-payments">
              <strong>Split amounts</strong>
              {splitPayments.map((payment) => (
                <div className="split-row" key={payment.id}>
                  <select value={payment.method} onChange={(e) => setSplitPayments((current) => current.map((row) => row.id === payment.id ? { ...row, method: e.target.value } : row))}>
                    <option value="CASH">Cash</option><option value="UPI">UPI</option><option value="CARD">Card</option>
                    <option value="BANK_TRANSFER">Bank transfer</option><option value="CREDIT">Credit</option>
                  </select>
                  <input aria-label={`${payment.method} payment amount`} type="number" min="0" step="0.01" value={payment.amount} onChange={(e) => setSplitPayments((current) => current.map((row) => row.id === payment.id ? { ...row, amount: e.target.value } : row))} placeholder="0.00" />
                  {splitPayments.length > 1 && <button type="button" onClick={() => setSplitPayments((current) => current.filter((row) => row.id !== payment.id))}>Remove</button>}
                </div>
              ))}
              <button type="button" onClick={() => setSplitPayments((current) => [...current, { id: crypto.randomUUID(), method: "CASH", amount: "" }])}>Add payment method</button>
            </div>
          ) : (
            <label>{paymentMethod === "CASH" ? "Cash tendered ₹" : "Payment received ₹"}<input type="number" min="0" step="0.01" value={amountReceived} onChange={(e) => setAmountReceived(e.target.value)} placeholder={paymentMethod === "CREDIT" ? "0.00" : totals.grandTotal.toFixed(2)} /></label>
          )}
          {totals.error && <div className="alert">{totals.error}</div>}
          <div className="summary-row"><span>Subtotal</span><strong>₹{totals.subtotal.toFixed(2)}</strong></div>
          <div className="summary-row"><span>Discount</span><strong>-₹{totals.discount.toFixed(2)}</strong></div>
          <div className="summary-row"><span>Taxable amount</span><strong>₹{totals.taxable.toFixed(2)}</strong></div>
          {taxMode === "INTER_STATE" ? (
            <div className="summary-row"><span>IGST</span><strong>₹{totals.igst.toFixed(2)}</strong></div>
          ) : (
            <>
              <div className="summary-row"><span>CGST</span><strong>₹{totals.cgst.toFixed(2)}</strong></div>
              <div className="summary-row"><span>SGST</span><strong>₹{totals.sgst.toFixed(2)}</strong></div>
            </>
          )}
          {roundOffEnabled && <div className="summary-row"><span>Round-off</span><strong>₹{totals.roundOff.toFixed(2)}</strong></div>}
          <div className="summary-row grand"><span>Grand total</span><strong>₹{totals.grandTotal.toFixed(2)}</strong></div>
          <div className="summary-row"><span>Balance due</span><strong>₹{Math.max(0, totals.grandTotal - Math.min(totals.grandTotal, paymentMethod === "CREDIT" ? 0 : paymentMethod === "SPLIT" ? splitPayments.filter((payment) => payment.method !== "CREDIT").reduce((sum, payment) => sum + Number(payment.amount || 0), 0) : Number(amountReceived || totals.grandTotal))).toFixed(2)}</strong></div>
          {paymentMethod === "CASH" && <div className="summary-row"><span>Change</span><strong>₹{Math.max(0, Number(amountReceived || totals.grandTotal) - totals.grandTotal).toFixed(2)}</strong></div>}
          <div className="summary-actions">
            <button className="primary" onClick={completeSale}>Complete sale</button>
            {completedSale && <button onClick={() => printReceipt()}><Printer size={16} /> Print</button>}
          </div>
          {completedSale && <div className="local-confirmation">
            <strong>{completedSale.pendingServerValidation ? "Saved on this device" : "Sale synchronized"}</strong>
            <span>{completedSale.invoiceNumber}</span>
            {completedSale.pendingServerValidation && <small>Server validation pending</small>}
          </div>}
        </div>
      </aside>
      <section className="recent-local-sales">
        <h2>Recent sales on this device</h2>
        {recentSales.slice(0, 5).map((sale) => (
          <div className="local-sale-row" key={sale.id}>
            <span><strong>{sale.invoiceNumber}</strong><small>{new Date(sale.createdAt).toLocaleString()}</small></span>
            <span>₹{Number(sale.grandTotal).toFixed(2)}</span>
            <span className={`status ${sale.syncStatus === "synced" ? "active" : "inactive"}`}>
              {sale.syncStatus === "synced" ? "Synced" : "Pending"}
            </span>
          </div>
        ))}
      </section>
    </div>
  );
}
