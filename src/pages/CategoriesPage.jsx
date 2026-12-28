import { useEffect, useState } from "react";
import { Plus, FolderTree, Trash2 } from "lucide-react";
import { api } from "../services/api";

export default function CategoriesPage() {
  const [categories, setCategories] = useState([]);
  const [search, setSearch] = useState("");
  const [form, setForm] = useState({ name: "", description: "" });
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState("");

  async function load() {
    const response = await api.get("/categories", { params: search ? { search } : {} });
    setCategories(response.data.data);
  }

  useEffect(() => { load().catch(() => setError("Could not load categories")); }, [search]);

  async function submit(event) {
    event.preventDefault();
    setError("");
    try {
      if (editing) await api.put(`/categories/${editing}`, form);
      else await api.post("/categories", form);
      setForm({ name: "", description: "" });
      setEditing(null);
      await load();
    } catch (submitError) {
      setError(submitError?.response?.data?.error?.message ?? "Could not save category");
    }
  }

  async function remove(id) {
    if (!window.confirm("Delete this unused category?")) return;
    try {
      await api.delete(`/categories/${id}`);
      await load();
    } catch (deleteError) {
      setError(deleteError?.response?.data?.error?.message ?? "Could not delete category");
    }
  }

  function edit(category) {
    setEditing(category.id);
    setForm({ name: category.name, description: category.description ?? "" });
  }

  return (
    <div className="page">
      <div className="page-heading">
        <div><span className="eyebrow">Catalog</span><h1>Categories</h1></div>
      </div>
      {error && <div className="alert">{error}</div>}
      <div className="category-layout">
        <form className="panel form-grid compact" onSubmit={submit}>
          <h2>{editing ? "Edit category" : "New category"}</h2>
          <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Category name" />
          <textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Description" />
          <button className="primary" type="submit"><Plus size={16} /> {editing ? "Save" : "Create"}</button>
          {editing && <button type="button" onClick={() => { setEditing(null); setForm({ name: "", description: "" }); }}>Cancel</button>}
        </form>
        <div className="table-card">
          <div className="toolbar"><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search categories" /></div>
          {categories.length === 0 ? <div className="empty"><FolderTree /><p>No categories found</p></div> : (
            <table>
              <thead><tr><th>Name</th><th>Products</th><th></th></tr></thead>
              <tbody>{categories.map((category) => (
                <tr key={category.id}>
                  <td><strong>{category.name}</strong><small>{category.description || ""}</small></td>
                  <td>{category._count?.products ?? 0}</td>
                  <td className="row-actions"><button onClick={() => edit(category)}>Edit</button><button title="Delete" onClick={() => remove(category.id)}><Trash2 size={15} /></button></td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
