import { api } from "../services/api";
import { localDb } from "../db/localDb";

export async function refreshLocalCatalog(shopId) {
  const [productsResponse, categoriesResponse] = await Promise.all([
    api.get("/products", { params: { status: "active" } }),
    api.get("/categories")
  ]);
  const products = productsResponse.data.data.map((product) => ({ ...product, shopId }));
  const categories = categoriesResponse.data.data.map((category) => ({ ...category, shopId }));
  const pendingSales = await localDb.outbox
    .where("shopId").equals(shopId)
    .filter((job) => job.entity === "sale" && ["pending", "retry", "failed"].includes(job.status))
    .toArray();
  const pendingQuantities = new Map();
  for (const job of pendingSales) {
    for (const item of job.payload.items) {
      pendingQuantities.set(
        item.productId,
        (pendingQuantities.get(item.productId) ?? 0) + Number(item.quantity)
      );
    }
  }
  const adjustedProducts = products.map((product) => ({
    ...product,
    availableStock: Math.max(
      0,
      Number(product.availableStock) - (pendingQuantities.get(product.id) ?? 0)
    ).toFixed(4)
  }));
  await localDb.transaction("rw", localDb.products, localDb.categories, localDb.metadata, async () => {
    await localDb.products.where("shopId").equals(shopId).delete();
    await localDb.categories.where("shopId").equals(shopId).delete();
    await localDb.products.bulkPut(adjustedProducts);
    await localDb.categories.bulkPut(categories);
    await localDb.metadata.put({ key: `catalog:${shopId}`, value: new Date().toISOString() });
  });
  return { products: adjustedProducts, categories };
}

export async function getCachedCatalog(shopId) {
  const [products, categories] = await Promise.all([
    localDb.products.where("shopId").equals(shopId).toArray(),
    localDb.categories.where("shopId").equals(shopId).toArray()
  ]);
  return { products, categories };
}
