// ── Cupom flutuante: regra única de exibição ─────────────────────────────────
// Funções puras, usadas pela rota /api/coupons/floating e pelo admin.
// Só decide o que o widget da loja MOSTRA; não participa da validação do
// cupom no checkout (que continua em /api/coupons/validate).

export interface FloatingCouponCandidate {
  code: string;
  is_floating: boolean;
  active: boolean;
  expires_at: string | null;
  max_uses: number | null;
  used_count: number | null;
  created_at: string;
}

/** Elegível = flutuante + ativo + dentro da validade + abaixo do limite de usos. */
export function isFloatingEligible(c: FloatingCouponCandidate, now: Date = new Date()): boolean {
  if (!c.is_floating || !c.active) return false;
  if (c.expires_at && new Date(c.expires_at).getTime() <= now.getTime()) return false;
  if (c.max_uses !== null && c.max_uses !== undefined && (c.used_count ?? 0) >= c.max_uses) return false;
  return true;
}

/**
 * Entre os elegíveis, o mais recente (created_at). A tabela não tem campo de
 * prioridade. Nenhum elegível → null (o widget não aparece).
 */
export function pickFloatingCoupon<T extends FloatingCouponCandidate>(list: T[], now: Date = new Date()): T | null {
  const eligible = list.filter((c) => isFloatingEligible(c, now));
  eligible.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  return eligible[0] ?? null;
}

/** Motivo de um cupom marcado como flutuante não estar no site (admin). */
export function floatingBlockReason(c: FloatingCouponCandidate, now: Date = new Date()): string | null {
  if (!c.is_floating) return null;
  if (!c.active) return "inativo";
  if (c.expires_at && new Date(c.expires_at).getTime() <= now.getTime()) return "vencido";
  if (c.max_uses !== null && c.max_uses !== undefined && (c.used_count ?? 0) >= c.max_uses) return "limite de usos atingido";
  return null;
}
