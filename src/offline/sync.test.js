import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../services/api", () => ({
  api: {
    get: vi.fn(),
    post: vi.fn()
  }
}));

import { api } from "../services/api";
import { localDb } from "../db/localDb";
import { useAuthStore } from "../stores/authStore";
import { syncPendingSales } from "./syncEngine";

describe("offline outbox synchronization", () => {
  beforeEach(async () => {
    Object.defineProperty(globalThis, "navigator", {
      value: { onLine: true },
      configurable: true
    });
    await localDb.transaction("rw", localDb.sales, localDb.outbox, localDb.products, localDb.metadata, async () => {
      await localDb.sales.clear();
      await localDb.outbox.clear();
      await localDb.products.clear();
      await localDb.metadata.clear();
    });
    useAuthStore.setState({ user: { shopId: "shop-test" } });
    vi.clearAllMocks();
  });

  it("posts outbox jobs after backend reachability and marks the local sale acknowledged", async () => {
    const idempotencyKey = "sale-key";
    await localDb.sales.add({
      id: "local-sale",
      shopId: "shop-test",
      idempotencyKey,
      syncStatus: "pending",
      pendingServerValidation: true
    });
    await localDb.outbox.add({
      idempotencyKey,
      shopId: "shop-test",
      entity: "sale",
      operation: "create",
      payload: { idempotencyKey },
      status: "pending",
      attempts: 0,
      createdAt: new Date().toISOString(),
      nextAttemptAt: new Date().toISOString()
    });
    api.get.mockResolvedValue({ data: { success: true } });
    api.post.mockResolvedValue({
      data: {
        data: {
          id: "server-sale",
          invoiceNumber: "INV-1",
          status: "COMPLETED",
          subtotal: "10.00",
          discount: "0.00",
          taxableAmount: "10.00",
          taxAmount: "0.00",
          grandTotal: "10.00",
          amountReceived: "10.00",
          balanceDue: "0.00",
          roundOff: "0.00",
          items: []
        }
      }
    });

    const result = await syncPendingSales();
    expect(api.get).toHaveBeenCalledWith("/health", { timeout: 5000 });
    expect(api.post).toHaveBeenCalledWith("/billing", { idempotencyKey }, { timeout: 15000 });
    expect(result.synchronized).toBe(1);
    expect((await localDb.sales.get("local-sale")).pendingServerValidation).toBe(false);
    expect((await localDb.outbox.get(idempotencyKey)).status).toBe("synced");
  });

  it("does not drain the queue when the server health probe fails", async () => {
    await localDb.outbox.add({
      idempotencyKey: "pending-key",
      shopId: "shop-test",
      entity: "sale",
      operation: "create",
      payload: {},
      status: "pending",
      attempts: 0,
      createdAt: new Date().toISOString(),
      nextAttemptAt: new Date().toISOString()
    });
    api.get.mockRejectedValue(new Error("Server unavailable"));

    const result = await syncPendingSales();
    expect(result.reachable).toBe(false);
    expect(api.post).not.toHaveBeenCalled();
    expect((await localDb.outbox.get("pending-key")).status).toBe("pending");
  });
});
