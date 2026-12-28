import Dexie from "dexie";

class SmartShopDatabase extends Dexie {
  constructor() {
    super("smartshop-local");
    this.version(1).stores({
      products: "id, shopId, name, sku, barcode, categoryId, isActive",
      categories: "id, shopId, name",
      sales: "id, shopId, createdAt, syncStatus, invoiceNumber",
      outbox: "idempotencyKey, shopId, status, nextAttemptAt",
      metadata: "key"
    });
    this.version(2).stores({
      products: "id, shopId, name, sku, barcode, categoryId, isActive",
      categories: "id, shopId, name",
      sales: "id, shopId, idempotencyKey, createdAt, syncStatus, invoiceNumber",
      outbox: "idempotencyKey, shopId, status, nextAttemptAt",
      metadata: "key"
    });
  }
}

export const localDb = new SmartShopDatabase();
