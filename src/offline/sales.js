import { localDb } from "../db/localDb";
import { calculateLocalSale } from "./billing";

function makeUuid() {
  if (!globalThis.crypto?.randomUUID) {
    throw new Error("Secure random UUID generation is unavailable in this browser");
  }
  return globalThis.crypto.randomUUID();
}

export async function saveSaleLocally({
  shopId,
  userId,
  items,
  overallDiscount,
  payments,
  customerId = null,
  roundOffEnabled = false,
  taxMode = "INTRA_STATE"
}) {
  const calculation = calculateLocalSale(items, overallDiscount, roundOffEnabled, taxMode);
  const idempotencyKey = makeUuid();
  const localSaleId = makeUuid();
  if (!Array.isArray(payments) || payments.length === 0) {
    throw new Error("Select at least one payment method");
  }
  const tendered = payments.reduce((total, payment) => {
    const amount = Number(payment.amount);
    if (!Number.isFinite(amount) || amount < 0) throw new Error("Enter a valid payment amount");
    return payment.method === "CREDIT" ? total : total + Math.round(amount * 100);
  }, 0);
  const hasNonCashPayment = payments.some((payment) =>
    !["CASH", "CREDIT"].includes(payment.method) && Number(payment.amount) > 0
  );
  const grandTotalPaise = Math.round(calculation.grandTotal * 100);
  if (tendered > grandTotalPaise && hasNonCashPayment) {
    throw new Error("Only cash payments can include change");
  }
  const appliedPaise = Math.min(tendered, grandTotalPaise);
  const changeReturnedPaise = tendered - appliedPaise;

  const createdAt = new Date().toISOString();
  const salePayload = {
    idempotencyKey,
    customerId,
    overallDiscount: Number(overallDiscount),
    amountReceived: appliedPaise / 100,
    roundOffEnabled,
    taxMode,
    payments,
    items: items.map((item) => ({
      productId: item.id,
      quantity: Number(item.quantity),
      discount: Math.round(Number(item.discount || 0) * Number(item.quantity) * 100) / 100
    }))
  };
  const sale = {
    id: localSaleId,
    idempotencyKey,
    shopId,
    cashierId: userId,
    invoiceNumber: `LOCAL-${createdAt.replace(/\D/g, "").slice(0, 14)}-${localSaleId}`,
    status: "COMPLETED",
    syncStatus: "pending",
    pendingServerValidation: true,
    subtotal: calculation.subtotal.toFixed(2),
    discount: calculation.discount.toFixed(2),
    taxAmount: calculation.tax.toFixed(2),
    cgstAmount: calculation.cgst.toFixed(2),
    sgstAmount: calculation.sgst.toFixed(2),
    igstAmount: calculation.igst.toFixed(2),
    taxMode,
    taxableAmount: calculation.taxable.toFixed(2),
    grandTotal: calculation.grandTotal.toFixed(2),
    amountReceived: (appliedPaise / 100).toFixed(2),
    balanceDue: ((grandTotalPaise - appliedPaise) / 100).toFixed(2),
    roundOff: calculation.roundOff.toFixed(2),
    changeReturned: (changeReturnedPaise / 100).toFixed(2),
    createdAt,
    items: calculation.calculatedItems.map(({ item, taxablePaise, taxPaise, cgstPaise, sgstPaise, igstPaise, totalPaise, discountPaise }) => ({
      productId: item.id,
      quantity: Number(item.quantity),
      unitPrice: Number(item.sellingPrice).toFixed(4),
      purchaseCost: Number(item.purchasePrice).toFixed(4),
      discount: (discountPaise / 100).toFixed(2),
      gstPercentage: Number(item.gstPercentage).toFixed(2),
      taxableAmount: (taxablePaise / 100).toFixed(2),
      taxAmount: (taxPaise / 100).toFixed(2),
      cgstAmount: (cgstPaise / 100).toFixed(2),
      sgstAmount: (sgstPaise / 100).toFixed(2),
      igstAmount: (igstPaise / 100).toFixed(2),
      taxMode,
      total: (totalPaise / 100).toFixed(2),
      product: { ...item }
    })),
    payments: (() => {
      let remainingPaise = appliedPaise;
      return payments.map((payment) => {
        const tenderPaise = Math.round(Number(payment.amount) * 100);
        const appliedPaymentPaise = payment.method === "CREDIT"
          ? 0
          : Math.min(tenderPaise, remainingPaise);
        remainingPaise -= appliedPaymentPaise;
        return {
          ...payment,
          tenderedAmount: Number(payment.amount).toFixed(2),
          amount: (appliedPaymentPaise / 100).toFixed(2)
        };
      });
    })()
  };

  await localDb.transaction("rw", localDb.sales, localDb.outbox, localDb.products, async () => {
    for (const item of items) {
      const cached = await localDb.products.get(item.id);
      if (!cached || cached.shopId !== shopId || !cached.isActive) {
        throw new Error(`${item.name} is not available in the local catalog`);
      }
      if (Number(cached.availableStock) < Number(item.quantity)) {
        throw new Error(`Insufficient cached stock for ${item.name}`);
      }
    }

    await localDb.sales.add(sale);
    await localDb.outbox.add({
      idempotencyKey,
      shopId,
      entity: "sale",
      operation: "create",
      payload: salePayload,
      status: "pending",
      attempts: 0,
      createdAt,
      nextAttemptAt: createdAt,
      lastError: null
    });

    for (const item of items) {
      const cached = await localDb.products.get(item.id);
      await localDb.products.update(item.id, {
        availableStock: (Number(cached.availableStock) - Number(item.quantity)).toFixed(4)
      });
    }
  });

  return sale;
}

export async function getLocalSales(shopId, limit = 50) {
  const sales = await localDb.sales.where("shopId").equals(shopId).toArray();
  return sales.sort((left, right) => right.createdAt.localeCompare(left.createdAt)).slice(0, limit);
}

export async function retryFailedSales(shopId) {
  const failed = await localDb.outbox.where("shopId").equals(shopId)
    .filter((job) => job.entity === "sale" && job.status === "failed")
    .toArray();
  await Promise.all(failed.map((job) => localDb.outbox.update(job.idempotencyKey, {
    status: "pending",
    nextAttemptAt: new Date().toISOString(),
    lastError: null
  })));
}

export async function getOutboxCounts(shopId) {
  const jobs = await localDb.outbox.where("shopId").equals(shopId).toArray();
  const failures = jobs
    .filter((job) => job.status === "failed")
    .map((job) => ({
      idempotencyKey: job.idempotencyKey,
      message: job.lastError,
      attempts: job.attempts
    }));
  return {
    pending: jobs.filter((job) => job.status === "pending" || job.status === "retry").length,
    failed: failures.length,
    failures
  };
}
