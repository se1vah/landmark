/**
 * Shared calculation helpers for Quotations.
 */

/**
 * Calculates Taxable Amount using:
 * Taxable Amount = Total Deposit Amount - (Loading/Unloading Charge at Godown + Transport Taken or Return)
 * Treats NULL or empty values as 0.
 */
export function calculateTaxableAmount(quotation) {
  if (!quotation) return 0;
  const totalDeposit =
    parseFloat(quotation.total_deposit_amount ?? quotation.total_deposite_amount) || 0;
  const loadingCharge = parseFloat(quotation.loading_or_unloading_charge_at_godown) || 0;
  const transportCharge = parseFloat(quotation.transport_taken_or_return) || 0;

  return Number((totalDeposit - (loadingCharge + transportCharge)).toFixed(2));
}
