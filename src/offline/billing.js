export function calculateLocalSale(
  items,
  overallDiscount = 0,
  roundOffEnabled = false,
  taxMode = "INTRA_STATE"
) {
  if (!items.length) throw new Error("Add at least one product");

  let subtotalPaise = 0;
  const rows = items.map((item) => {
    const quantity = Number(item.quantity);
    const unitPrice = Number(item.sellingPrice);
    const unitDiscount = Number(item.discount ?? 0);
    const unitDiscountPaise = Math.round(unitDiscount * 100);
    const gstPercentage = Number(item.gstPercentage);
    if (
      !Number.isFinite(quantity) || quantity <= 0 ||
      !Number.isFinite(unitPrice) || unitPrice < 0 ||
      !Number.isFinite(unitDiscount) || unitDiscount < 0 ||
      unitDiscountPaise > Math.round(unitPrice * 100) ||
      !Number.isFinite(gstPercentage) || gstPercentage < 0
    ) {
      throw new Error(`Invalid billing values for ${item.name}`);
    }

    const grossPaise = Math.round(unitPrice * quantity * 100);
    const itemDiscountPaise = Math.round(unitDiscount * quantity * 100);
    subtotalPaise += grossPaise;
    return {
      item,
      quantity,
      grossPaise,
      itemDiscountPaise,
      taxableBeforeOverallDiscountPaise: grossPaise - itemDiscountPaise,
      gstPercentage
    };
  });

  const overallDiscountPaise = Math.round(Number(overallDiscount) * 100);
  const baseTaxablePaise = rows.reduce(
    (sum, item) => sum + item.taxableBeforeOverallDiscountPaise,
    0
  );
  if (
    !Number.isFinite(overallDiscountPaise) ||
    overallDiscountPaise < 0 ||
    overallDiscountPaise > baseTaxablePaise
  ) {
    throw new Error("Overall discount cannot exceed taxable subtotal");
  }

  const allocations = rows.map((item, index) => {
    if (baseTaxablePaise === 0) return { index, paise: 0, remainder: 0 };
    const numerator = item.taxableBeforeOverallDiscountPaise * overallDiscountPaise;
    return {
      index,
      paise: Math.floor(numerator / baseTaxablePaise),
      remainder: numerator % baseTaxablePaise
    };
  });
  let allocatedPaise = allocations.reduce((sum, allocation) => sum + allocation.paise, 0);
  for (const allocation of [...allocations].sort((a, b) => b.remainder - a.remainder)) {
    if (allocatedPaise >= overallDiscountPaise) break;
    allocation.paise += 1;
    allocatedPaise += 1;
  }

  let taxPaise = 0;
  let cgstPaise = 0;
  let sgstPaise = 0;
  const calculatedItems = rows.map((row, index) => {
    const overallAllocatedPaise = allocations[index].paise;
    const taxablePaise = row.taxableBeforeOverallDiscountPaise - overallAllocatedPaise;
    const itemTaxPaise = Math.round(taxablePaise * row.gstPercentage / 100);
    const itemCgstPaise = taxMode === "INTER_STATE" ? 0 : Math.floor(itemTaxPaise / 2);
    const itemSgstPaise = taxMode === "INTER_STATE" ? 0 : itemTaxPaise - itemCgstPaise;
    const itemIgstPaise = taxMode === "INTER_STATE" ? itemTaxPaise : 0;
    const totalPaise = taxablePaise + itemTaxPaise;
    taxPaise += itemTaxPaise;
    cgstPaise += itemCgstPaise;
    sgstPaise += itemSgstPaise;
    return {
      item: row.item,
      taxablePaise,
      taxPaise: itemTaxPaise,
      cgstPaise: itemCgstPaise,
      sgstPaise: itemSgstPaise,
      igstPaise: itemIgstPaise,
      totalPaise,
      discountPaise: row.itemDiscountPaise + overallAllocatedPaise
    };
  });
  const rawTotalPaise = calculatedItems.reduce((sum, item) => sum + item.totalPaise, 0);
  const grandTotalPaise = roundOffEnabled
    ? Math.round(rawTotalPaise / 100) * 100
    : rawTotalPaise;
  const itemDiscountPaise = rows.reduce((sum, row) => sum + row.itemDiscountPaise, 0);

  return {
    subtotal: subtotalPaise / 100,
    itemDiscount: itemDiscountPaise / 100,
    overallDiscount: overallDiscountPaise / 100,
    discount: (itemDiscountPaise + overallDiscountPaise) / 100,
    taxable: calculatedItems.reduce((sum, item) => sum + item.taxablePaise, 0) / 100,
    tax: taxPaise / 100,
    cgst: cgstPaise / 100,
    sgst: sgstPaise / 100,
    igst: taxMode === "INTER_STATE" ? taxPaise / 100 : 0,
    grandTotal: grandTotalPaise / 100,
    roundOff: (grandTotalPaise - rawTotalPaise) / 100,
    calculatedItems
  };
}
