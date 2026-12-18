// ── Percentual do cupom para o ERP ───────────────────────────────────────────
// Função pura (sem Supabase), usada por lib/erp/notify-sale.ts.
//
// O campo de desconto do ERP é em PERCENTUAL. O KVO grava o desconto do cupom
// em reais (orders.discount), aplicado sobre o subtotal dos produtos (sem
// frete). Este percentual é calculado a partir do próprio pedido, e não da
// tabela coupons, para refletir o valor da hora da compra mesmo que o cupom
// seja editado depois. Cupom em valor fixo vira percentual:
// R$ 15,00 sobre R$ 300,00 → 5.
//
// A taxa de cartão (crédito à vista e 4x+ = 5%, 2x–3x = 10%, PIX e débito = 0)
// é regra do ERP: ele soma ao coupon_discount_percent conforme payment_option.

/** Percentual do desconto sobre o subtotal, com 2 casas (0 quando não há). */
export function couponDiscountPercent(
  discount: number | string | null | undefined,
  subtotal: number | string | null | undefined
): number {
  const d = Number(discount ?? 0);
  const s = Number(subtotal ?? 0);
  if (!Number.isFinite(d) || !Number.isFinite(s) || d <= 0 || s <= 0) return 0;
  const pct = Math.min(100, (d / s) * 100);
  return Math.round(pct * 100) / 100;
}
