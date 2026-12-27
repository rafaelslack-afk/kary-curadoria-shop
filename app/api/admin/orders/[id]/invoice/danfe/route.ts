import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { dadosDanfe } from "@/lib/nfe";

// Dados do DANFE Simplificado do pedido, montados a partir do XML guardado em
// order_invoices. Só admin. O Melhor Envio não gera o DANFE: a impressão é
// feita pela página /admin/danfe/[id] (mesma abordagem do ERP).

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const unauthorized = await requireAdmin();
  if (unauthorized) return unauthorized;
  try {
    const admin = createAdminClient();
    const [{ data: nota, error }, { data: order }] = await Promise.all([
      admin.from("order_invoices").select("xml").eq("order_id", params.id).maybeSingle(),
      admin.from("orders").select("order_number, tracking_code").eq("id", params.id).maybeSingle(),
    ]);
    if (error) throw new Error(error.message);
    if (!nota) return NextResponse.json({ error: "Este pedido não tem nota fiscal anexada." }, { status: 404, headers: NO_STORE });
    if (!nota.xml) {
      return NextResponse.json(
        { error: "A nota foi anexada só pela chave. Para imprimir o DANFE simplificado, remova a nota e anexe o XML (antes da etiqueta) ou imprima pelo emissor da NF-e." },
        { status: 422, headers: NO_STORE }
      );
    }
    const danfe = dadosDanfe(nota.xml);
    if (!danfe) return NextResponse.json({ error: "Não foi possível ler o XML da nota." }, { status: 422, headers: NO_STORE });
    return NextResponse.json(
      { danfe, pedido: order?.order_number ?? null, rastreio: order?.tracking_code ?? null },
      { headers: NO_STORE }
    );
  } catch (err) {
    console.error("[danfe] Falha ao montar o DANFE do pedido", params.id, (err as Error).message);
    return NextResponse.json({ error: "Não foi possível montar o DANFE." }, { status: 500, headers: NO_STORE });
  }
}
