import { useEffect, useState } from "react";
import { Plus, Search, PackageSearch, Archive, Trash2 } from "lucide-react";
import { api } from "../services/api";
import { useAuthStore } from "../stores/authStore";
import { refreshLocalCatalog } from "../offline/catalog";

const emptyProduct = {
  name: "",
  sku: "",
  barcode: "",
  categoryId: "",
  purchasePrice: "",
  sellingPrice: "",
  mrp: "",
  gstPercentage: "0",
  hsnCode: "",
  minimumStock: "0",
  availableStock: "0",
  brand: "",
  description: ""
};

export function ProductsPage({ onCatalogUpdated }) {
  const shopId = useAuthStore((state) => state.user?.shopId);
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [search, setSearch] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [status, setStatus] = useState("");
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(emptyProduct);
  const [error, setError] = useState("");

  async function load() {
    try {
      const params = {};
      if (search) params.search = search;
      if (categoryId) params.categoryId = categoryId;
      if (status) params.status = status;
      const [productResponse, categoryResponse] = await Promise.all([
        api.get("/products", { params }),
        api.get("/categories")
      ]);
      setProducts(productResponse.data.data);
      setCategories(categoryResponse.data.data);
      if (shopId) await refreshLocalCatalog(shopId);
      onCatalogUpdated?.();
    } catch (loadError) {
      setError(loadError?.response?.data?.error?.message ?? "Could not load products");
    }
  }

  useEffect(() => {
    load();
  }, [search, categoryId, status]);

  function openCreate() {
    setEditing(null);
    setForm(emptyProduct);
  }

  function openEdit(product) {
    setEditing(product.id);
    setForm({
      name: product.name,
      sku: product.sku,
      barcode: product.barcode ?? "",
      categoryId: product.categoryId ?? "",
      purchasePrice: String(product.purchasePrice),
      sellingPrice: String(product.sellingPrice),
      mrp: String(product.mrp),
      gstPercentage: String(product.gstPercentage),
      hsnCode: product.hsnCode ?? "",
      minimumStock: String(product.minimumStock),
      availableStock: String(product.availableStock),
      brand: product.brand ?? "",
      description: product.description ?? ""
    });
  }

  async function submit(event) {
    event.preventDefault();
    setError("");
    const payload = {
      ...form,
      barcode: form.barcode || null,
      categoryId: form.categoryId || null,
      purchasePrice: Number(form.purchasePrice),
      sellingPrice: Number(form.sellingPrice),
      mrp: Number(form.mrp),
      gstPercentage: Number(form.gstPercentage),
      minimumStock: Number(form.minimumStock),
      availableStock: Number(form.availableStock)
    };
    try {
      if (editing) {
        await api.put(`/products/${editing}`, payload);
      } else {
        await api.post("/products", payload);
      }
      openCreate();
      await load();
    } catch (submitError) {
      setError(submitError?.response?.data?.error?.message ?? "Could not save product");
    }
  }

  async function archiveProduct(id) {
    if (!window.confirm("Archive this product?")) return;
    try {
      await api.patch(`/products/${id}/archive`);
      await load();
    } catch (archiveError) {
      setError(archiveError?.response?.data?.error?.message ?? "Could not archive product");
    }
  }

  async function deleteProduct(id) {
    if (!window.confirm("Delete this product safely? Products with history will be archived.")) return;
    try {
      await api.delete(`/products/${id}`);
      await load();
    } catch (deleteError) {
      setError(deleteError?.response?.data?.error?.message ?? "Could not delete product");
    }
  }

  async function exportCsv() {
    const response = await api.get("/products/export/csv", { responseType: "blob" });
    const url = window.URL.createObjectURL(response.data);
    const link = document.createElement("a");
    link.href = url;
    link.download = "products.csv";
    link.click();
    window.URL.revokeObjectURL(url);
  }

  function parseCsv(text) {
    const lines = text.split(/\r?\n/).filter((line) => line.trim());
    if (lines.length < 2) return [];
    const parseLine = (line) => {
      const values = [];
      let value = "";
      let quoted = false;
      for (let index = 0; index < line.length; index += 1) {
        const char = line[index];
        if (char === '"' && line[index + 1] === '"' && quoted) {
          value += '"';
          index += 1;
        } else if (char === '"') {
          quoted = !quoted;
        } else if (char === "," && !quoted) {
          values.push(value);
          value = "";
        } else {
          value += char;
        }
      }
      values.push(value);
      return values;
    };
    const headers = parseLine(lines[0]).map((header) => header.trim());
    return lines.slice(1).map((line) => {
      const values = parseLine(line);
      return Object.fromEntries(headers.map((header, index) => [header, values[index] ?? ""]));
    }).map((row) => ({
      ...row,
      purchasePrice: Number(row.purchasePrice),
      sellingPrice: Number(row.sellingPrice),
      mrp: Number(row.mrp),
      gstPercentage: Number(row.gstPercentage),
      availableStock: Number(row.availableStock || 0),
      minimumStock: Number(row.minimumStock || 0)
    }));
  }

  async function importCsv(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const rows = parseCsv(await file.text());
      if (!rows.length) throw new Error("The CSV file contains no product rows");
      const response = await api.post("/products/import", { rows });
      setError("");
      await load();
      onCatalogUpdated?.();
      window.alert(`Imported ${response.data.data.created} products; skipped ${response.data.data.skipped}.`);
    } catch (importError) {
      setError(importError?.response?.data?.error?.message ?? importError.message);
    } finally {
      event.target.value = "";
    }
  }

  return (
    <div className="page">
      <div className="page-heading">
        <div>
          <span className="eyebrow">Catalog</span>
          <h1>Products</h1>
        </div>
        <button className="primary" onClick={openCreate}><Plus size={16} /> Add product</button>
        <button onClick={exportCsv}>Export CSV</button>
        <label className="import-button">Import CSV<input type="file" accept=".csv,text/csv" onChange={importCsv} /></label>
      </div>

      {error && <div className="alert">{error}</div>}

      <div className="toolbar">
        <label className="search-box">
          <Search size={16} />
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name, SKU or barcode" />
        </label>
        <select value={categoryId} onChange={(event) => setCategoryId(event.target.value)}>
          <option value="">All categories</option>
          {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
        </select>
        <select value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="">All statuses</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
        </select>
      </div>

      <form className="panel form-grid" onSubmit={submit}>
        <h2>{editing ? "Edit product" : "New product"}</h2>
        <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Product name" />
        <input required value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} placeholder="SKU" />
        <input value={form.barcode} onChange={(e) => setForm({ ...form, barcode: e.target.value })} placeholder="Barcode" />
        <select value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })}>
          <option value="">No category</option>
          {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
        </select>
        <input required type="number" min="0" step="0.01" value={form.purchasePrice} onChange={(e) => setForm({ ...form, purchasePrice: e.target.value })} placeholder="Purchase price" />
        <input required type="number" min="0" step="0.01" value={form.sellingPrice} onChange={(e) => setForm({ ...form, sellingPrice: e.target.value })} placeholder="Selling price" />
        <input required type="number" min="0" step="0.01" value={form.mrp} onChange={(e) => setForm({ ...form, mrp: e.target.value })} placeholder="MRP" />
        <input required type="number" min="0" max="100" step="0.01" value={form.gstPercentage} onChange={(e) => setForm({ ...form, gstPercentage: e.target.value })} placeholder="GST %" />
        <input value={form.hsnCode} onChange={(e) => setForm({ ...form, hsnCode: e.target.value })} placeholder="HSN code" />
        {!editing && <input type="number" min="0" step="0.0001" value={form.availableStock} onChange={(e) => setForm({ ...form, availableStock: e.target.value })} placeholder="Opening stock" />}
        <input type="number" min="0" step="0.0001" value={form.minimumStock} onChange={(e) => setForm({ ...form, minimumStock: e.target.value })} placeholder="Minimum stock" />
        <input value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} placeholder="Brand" />
        <textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Description" />
        <button className="primary" type="submit">{editing ? "Save changes" : "Create product"}</button>
      </form>

      <div className="table-card">
        {products.length === 0 ? (
          <div className="empty"><PackageSearch /><p>No products found</p></div>
        ) : (
          <table>
            <thead><tr><th>Product</th><th>SKU</th><th>Category</th><th>Stock</th><th>Price</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {products.map((product) => (
                <tr key={product.id}>
                  <td><strong>{product.name}</strong><small>{product.brand || ""}</small></td>
                  <td>{product.sku}</td>
                  <td>{product.category?.name ?? "-"}</td>
                  <td className={Number(product.availableStock) <= Number(product.minimumStock) ? "danger" : ""}>{product.availableStock}</td>
                  <td>₹{Number(product.sellingPrice).toFixed(2)}</td>
                  <td><span className={`status ${product.isActive ? "active" : "inactive"}`}>{product.isActive ? "Active" : "Inactive"}</span></td>
                  <td className="row-actions">
                    <button onClick={() => openEdit(product)}>Edit</button>
                    <button title="Archive" onClick={() => archiveProduct(product.id)}><Archive size={15} /></button>
                    <button title="Delete" onClick={() => deleteProduct(product.id)}><Trash2 size={15} /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
