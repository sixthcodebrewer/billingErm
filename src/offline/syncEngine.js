import { api } from "../services/api";
import { localDb } from "../db/localDb";
import { useAuthStore } from "../stores/authStore";

let syncInProgress = false;

async function backendReachable() {
  try {
    await api.get("/health", { timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

async function updateFailedJob(job, error) {
  const attempts = job.attempts + 1;
  const waitMs = Math.min(60 * 60 * 1000, 1000 * 2 ** Math.min(attempts, 12));
  const terminal = attempts >= 20;
  await localDb.outbox.update(job.idempotencyKey, {
    status: terminal ? "failed" : "retry",
    attempts,
    lastError: error?.response?.data?.error?.message ?? error?.message ?? "Sync failed",
    nextAttemptAt: new Date(Date.now() + waitMs).toISOString()
  });
}

export async function syncPendingSales() {
  if (syncInProgress) return { synchronized: 0, reachable: false };
  const { user } = useAuthStore.getState();
  if (!user?.shopId || !navigator.onLine) return { synchronized: 0, reachable: false };

  syncInProgress = true;
  try {
    if (!(await backendReachable())) return { synchronized: 0, reachable: false };

    const now = new Date().toISOString();
    const jobs = await localDb.outbox
      .where("shopId").equals(user.shopId)
      .filter((job) => ["pending", "retry"].includes(job.status) && job.nextAttemptAt <= now)
      .sortBy("createdAt");
    let synchronized = 0;

    for (const job of jobs) {
      try {
        const response = await api.post("/billing", job.payload, { timeout: 15000 });
        const serverSale = response.data.data;
        await localDb.transaction(
          "rw",
          localDb.sales,
          localDb.outbox,
          localDb.products,
          localDb.metadata,
          async () => {
            const localSale = await localDb.sales
              .where("idempotencyKey").equals(job.idempotencyKey).first();
            if (localSale) {
              await localDb.sales.update(localSale.id, {
                serverSaleId: serverSale.id,
                invoiceNumber: serverSale.invoiceNumber,
                status: serverSale.status,
                syncStatus: "synced",
                pendingServerValidation: false,
                subtotal: String(serverSale.subtotal),
                discount: String(serverSale.discount),
                taxableAmount: String(serverSale.taxableAmount),
                taxAmount: String(serverSale.taxAmount),
                cgstAmount: String(serverSale.cgstAmount),
                sgstAmount: String(serverSale.sgstAmount),
                igstAmount: String(serverSale.igstAmount),
                grandTotal: String(serverSale.grandTotal),
                amountReceived: String(serverSale.amountReceived),
                balanceDue: String(serverSale.balanceDue),
                roundOff: String(serverSale.roundOff),
                changeReturned: String(serverSale.changeReturned)
              });
            }

            for (const serverItem of serverSale.items ?? []) {
              if (serverItem.product?.id) {
                await localDb.products.put({ ...serverItem.product, shopId: user.shopId });
              }
            }
            await localDb.outbox.update(job.idempotencyKey, {
              status: "synced",
              attempts: job.attempts + 1,
              lastError: null,
              syncedAt: new Date().toISOString()
            });
            await localDb.metadata.put({
              key: "lastSuccessfulSync",
              value: new Date().toISOString()
            });
          }
        );
        synchronized += 1;
      } catch (error) {
        await updateFailedJob(job, error);
        const localSale = await localDb.sales
          .where("idempotencyKey").equals(job.idempotencyKey).first();
        if (localSale) await localDb.sales.update(localSale.id, { syncStatus: "retry" });
      }
    }

    return { synchronized, reachable: true };
  } finally {
    syncInProgress = false;
  }
}

export async function checkBackendReachability() {
  if (!navigator.onLine) return false;
  return backendReachable();
}
