import { NextResponse } from "next/server";
import { createNoStoreAdminClient } from "@/lib/supabase/admin-no-store";
import { pickFloatingCoupon } from "@/lib/floating-coupon";

// GET /api/coupons/floating — cupom exibido no widget flutuante da loja.
//
// Consulta o banco a cada requisição: o client "no-store" impede que o Data
// Cache do Next guarde a resposta do Supabase (mesma correção de
// lib/pricing-server.ts). Antes, a consulta ficava em cache e o widget seguia
// mostrando um cupom já desativado no admin.
//
// Só aparece cupom flutuante + ativo + dentro da validade + abaixo do limite
// de usos; com mais de um, o mais recente. Nenhum → null.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

const NO_STORE = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
  "CDN-Cache-Control": "no-store",
  "Vercel-CDN-Cache-Control": "no-store",
};

export async function GET() {
  const { data, error } = await createNoStoreAdminClient()
    .from("coupons")
    .select("code, floating_title, floating_description, value, type, is_floating, active, expires_at, max_uses, used_count, created_at")
    .eq("is_floating", true)
    .eq("active", true);

  if (error) {
    console.error("[cupom flutuante] Falha ao consultar:", error.message);
    return NextResponse.json(null, { headers: NO_STORE });
  }

  const coupon = pickFloatingCoupon(data ?? []);
  if (!coupon) return NextResponse.json(null, { headers: NO_STORE });

  return NextResponse.json(
    {
      code: coupon.code,
      floating_title: coupon.floating_title,
      floating_description: coupon.floating_description,
      value: coupon.value,
      type: coupon.type,
    },
    { headers: NO_STORE }
  );
}
