import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { localDb } from "../db/localDb";
import { saveSaleLocally } from "./sales";
import { calculateLocalSale } from "./billing";

const shopId = "shop-test";
const product = {
  id: "product-test",
  shopId,
  name: "Test item",
  sku: "TEST-1",
  isActive: true,
  sellingPrice: "100.0000",
  purchasePrice: "60.0000",
  gstPercentage: "18.00",
  availableStock: "5.0000",
  minimumStock: "1.0000"
};

describe("offline sale persistence", () => {
  beforeEach(async () => {
    await localDb.transaction("rw", localDb.products, localDb.sales, localDb.outbox, async () => {
      await localDb.products.clear();
      await localDb.sales.clear();
      await localDb.outbox.clear();
      await localDb.products.put({ ...product });
    });
  });

  it("writes the sale and outbox atomically and updates cached stock", async () => {
    const sale = await saveSaleLocally({
      shopId,
      userId: "cashier-test",
      items: [{ ...product, quantity: 2, discount: 0 }],
      overallDiscount: 0,
      payments: [{ method: "CASH", amount: 236 }]
    });

    expect(sale.pendingServerValidation).toBe(true);
    expect(await localDb.sales.count()).toBe(1);
    expect(await localDb.outbox.count()).toBe(1);
    expect((await localDb.products.get(product.id)).availableStock).toBe("3.0000");
  });

  it("does not partially write a sale when cached stock is insufficient", async () => {
    await expect(saveSaleLocally({
      shopId,
      userId: "cashier-test",
      items: [{ ...product, quantity: 6, discount: 0 }],
      overallDiscount: 0,
      payments: [{ method: "CASH", amount: 708 }]
    })).rejects.toThrow("Insufficient cached stock");

    expect(await localDb.sales.count()).toBe(0);
    expect(await localDb.outbox.count()).toBe(0);
    expect((await localDb.products.get(product.id)).availableStock).toBe("5.0000");
  });

  it("applies bill discounts before GST and splits local tax", () => {
    const result = calculateLocalSale(
      [{ ...product, quantity: 1, discount: 0 }],
      10
    );
    expect(result.taxable.toFixed(2)).toBe("90.00");
    expect(result.tax.toFixed(2)).toBe("16.20");
    expect(result.cgst.toFixed(2)).toBe("8.10");
    expect(result.sgst.toFixed(2)).toBe("8.10");
    expect(result.grandTotal.toFixed(2)).toBe("106.20");
  });

  it("uses IGST for inter-state bills", () => {
    const result = calculateLocalSale(
      [{ ...product, quantity: 1, discount: 0 }],
      0,
      false,
      "INTER_STATE"
    );
    expect(result.igst.toFixed(2)).toBe("18.00");
    expect(result.cgst.toFixed(2)).toBe("0.00");
    expect(result.sgst.toFixed(2)).toBe("0.00");
  });

  it("stores cash tender and change separately from the paid invoice amount", async () => {
    const sale = await saveSaleLocally({
      shopId,
      userId: "cashier-test",
      items: [{ ...product, quantity: 1, discount: 0 }],
      overallDiscount: 0,
      payments: [{ method: "CASH", amount: 120 }]
    });
    expect(sale.amountReceived).toBe("118.00");
    expect(sale.changeReturned).toBe("2.00");
    expect(sale.payments[0].amount).toBe("118.00");
  });
});
