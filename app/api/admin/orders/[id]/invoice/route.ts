import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { remetenteFiscal } from "@/lib/melhorenvio-remetente";
import { NFE_XML_MAX_BYTES, avisosNFe, erroEmitente, lerXmlNFe, validarChave } from "@/lib/nfe";

// NF-e do pedido, usada na etiqueta do Melhor Envio (em vez da declaração de
// conteúdo). GET: situação; POST: anexar (XML ou só a chave); DELETE: remover.
//
// Sem XML nem dados pessoais no log. Depois que a etiqueta é paga no Melhor
// Envio, a nota fica travada: o item pago está ligado a ela.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };
const LIMITE_CORPO = NFE_XML_MAX_BYTES + 64 * 1024; // XML + campos do JSON

type Admin = ReturnType<typeof createAdminClient>;

async function carregar(admin: Admin, orderId: string) {
  const [orderRes, invRes, shipRes] = await Promise.all([
    admin
      .from("orders")
      .select("id, order_number, subtotal, guest_cpf, shipping_address_json, label_url")
      .eq("id", orderId)
      .maybeSingle(),
    admin
      .from("order_invoices")
      .select("access_key, number, series, issued_at, total, issuer_ie, xml, created_at")
      .eq("order_id", orderId)
      .maybeSingle(),
    admin.from("order_shipments").select("paid_at, generated_at, me_order_id").eq("order_id", orderId).maybeSingle(),
  ]);
  if (invRes.error) throw new Error(`order_invoices: ${invRes.error.message}`);
  if (shipRes.error) throw new Error(`order_shipments: ${shipRes.error.message}`);
  return { order: orderRes.data, invoice: invRes.data, shipment: shipRes.data };
}

/** Etiqueta paga ou gerada: a nota não pode mais ser trocada nem removida. */
function travada(order: { label_url: string | null } | null, ship: { paid_at: string | null; generated_at: string | null } | null) {
  return !!(order?.label_url || ship?.paid_at || ship?.generated_at);
}

function resumo(inv: { access_key: string; number: string | null; series: string | null; issued_at: string | null; total: number | null; issuer_ie: string | null; xml: string | null } | null) {
  if (!inv) return null;
  return {
    chave: inv.access_key,
    numero: inv.number,
    serie: inv.series,
    emitidaEm: inv.issued_at,
    valor: inv.total,
    temXml: !!inv.xml,
    temIe: !!inv.issuer_ie,
  };
}

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const unauthorized = await requireAdmin();
  if (unauthorized) return unauthorized;
  try {
    const { order, invoice, shipment } = await carregar(createAdminClient(), params.id);
    if (!order) return NextResponse.json({ error: "Pedido não encontrado." }, { status: 404, headers: NO_STORE });
    return NextResponse.json(
      { nota: resumo(invoice), travada: travada(order, shipment), ieConfigurada: !!remetenteFiscal().ie },
      { headers: NO_STORE }
    );
  } catch (err) {
    console.error("[nota] Falha ao consultar a nota do pedido", params.id, (err as Error).message);
    return NextResponse.json({ error: "Não foi possível consultar a nota fiscal." }, { status: 500, headers: NO_STORE });
  }
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const unauthorized = await requireAdmin();
  if (unauthorized) return unauthorized;

  const tamanho = Number(req.headers.get("content-length") ?? 0);
  if (tamanho > LIMITE_CORPO) {
    return NextResponse.json({ error: "O arquivo passa de 1 MB. Envie só o XML da NF-e." }, { status: 413, headers: NO_STORE });
  }
  let corpo: { xml?: unknown; chave?: unknown; confirmar?: unknown };
  try {
    const raw = await req.text();
    if (raw.length > LIMITE_CORPO) {
      return NextResponse.json({ error: "O arquivo passa de 1 MB. Envie só o XML da NF-e." }, { status: 413, headers: NO_STORE });
    }
    corpo = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Requisição inválida." }, { status: 400, headers: NO_STORE });
  }

  const admin = createAdminClient();
  try {
    const { order, invoice, shipment } = await carregar(admin, params.id);
    if (!order) return NextResponse.json({ error: "Pedido não encontrado." }, { status: 404, headers: NO_STORE });
    if (travada(order, shipment)) {
      return NextResponse.json({ error: "A etiqueta deste pedido já foi paga ou gerada: a nota não pode mais ser trocada." }, { status: 409, headers: NO_STORE });
    }
    if (invoice) {
      return NextResponse.json({ error: "Este pedido já tem uma nota anexada. Remova-a antes de anexar outra." }, { status: 409, headers: NO_STORE });
    }

    const loja = remetenteFiscal();
    const xml = typeof corpo.xml === "string" && corpo.xml.trim() ? corpo.xml : null;

    let registro: {
      access_key: string; number: string; series: string; issued_at: string | null;
      total: number | null; issuer_cnpj: string; issuer_ie: string | null; xml: string | null;
    };
    let avisos: string[] = [];

    if (xml) {
      const lido = lerXmlNFe(xml);
      if (!lido.ok) return NextResponse.json({ error: lido.erro }, { status: 400, headers: NO_STORE });
      const d = lido.dados;
      const erroCnpj = erroEmitente(d.cnpjEmitente, loja.cnpj);
      if (erroCnpj) return NextResponse.json({ error: erroCnpj }, { status: 400, headers: NO_STORE });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const end = (order.shipping_address_json ?? {}) as any;
      avisos = avisosNFe(d, {
        cpf: order.guest_cpf ?? null,
        cep: end?.cep ?? null,
        uf: end?.estado ?? end?.state ?? null,
        subtotal: order.subtotal != null ? Number(order.subtotal) : null,
      });
      registro = {
        access_key: d.chave, number: d.numero, series: d.serie, issued_at: d.emitidaEm,
        total: d.valorNota, issuer_cnpj: d.cnpjEmitente, issuer_ie: d.ieEmitente, xml,
      };
    } else {
      // Só a chave: formato, modelo, dígito, CNPJ e duplicidade; a IE tem de
      // vir da configuração, porque não há XML para ler.
      const v = validarChave(typeof corpo.chave === "string" ? corpo.chave : "");
      if (!v.ok) return NextResponse.json({ error: v.erro }, { status: 400, headers: NO_STORE });
      const erroCnpj = erroEmitente(v.partes.cnpj, loja.cnpj);
      if (erroCnpj) return NextResponse.json({ error: erroCnpj }, { status: 400, headers: NO_STORE });
      if (!loja.ie) {
        return NextResponse.json(
          { error: "Sem o XML, a inscrição estadual da loja precisa estar configurada (MELHORENVIO_IE). Anexe o XML da NF-e ou configure a IE." },
          { status: 400, headers: NO_STORE }
        );
      }
      registro = {
        access_key: v.chave, number: String(Number(v.partes.numero)), series: String(Number(v.partes.serie)),
        issued_at: null, total: null, issuer_cnpj: v.partes.cnpj, issuer_ie: null, xml: null,
      };
    }

    // Chave já usada em outro pedido
    const { data: dup } = await admin
      .from("order_invoices")
      .select("order_id, orders(order_number)")
      .eq("access_key", registro.access_key)
      .neq("order_id", params.id)
      .maybeSingle();
    if (dup) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const n = (dup as any).orders?.order_number;
      return NextResponse.json({ error: `Esta nota já está anexada a outro pedido${n ? ` (#${n})` : ""}.` }, { status: 409, headers: NO_STORE });
    }

    if (avisos.length > 0 && corpo.confirmar !== true) {
      return NextResponse.json(
        {
          precisaConfirmar: true,
          avisos,
          previa: { chave: registro.access_key, numero: registro.number, serie: registro.series, emitidaEm: registro.issued_at, valor: registro.total },
        },
        { headers: NO_STORE }
      );
    }

    const { error } = await admin.from("order_invoices").insert({ order_id: params.id, ...registro });
    if (error) {
      if (error.code === "23505") {
        return NextResponse.json({ error: "Esta nota já está anexada (a este ou a outro pedido)." }, { status: 409, headers: NO_STORE });
      }
      throw new Error(error.message);
    }
    console.log("[nota] NF-e anexada ao pedido", order.order_number, xml ? "(XML)" : "(chave)");

    const { invoice: salva } = await carregar(admin, params.id);
    return NextResponse.json({ ok: true, nota: resumo(salva), travada: false }, { headers: NO_STORE });
  } catch (err) {
    console.error("[nota] Falha ao anexar a nota do pedido", params.id, (err as Error).message);
    return NextResponse.json({ error: "Não foi possível anexar a nota fiscal. Tente novamente." }, { status: 500, headers: NO_STORE });
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const unauthorized = await requireAdmin();
  if (unauthorized) return unauthorized;
  const admin = createAdminClient();
  try {
    const { order, shipment } = await carregar(admin, params.id);
    if (!order) return NextResponse.json({ error: "Pedido não encontrado." }, { status: 404, headers: NO_STORE });
    if (travada(order, shipment)) {
      return NextResponse.json({ error: "A etiqueta deste pedido já foi paga ou gerada: a nota não pode mais ser removida." }, { status: 409, headers: NO_STORE });
    }
    const { error } = await admin.from("order_invoices").delete().eq("order_id", params.id);
    if (error) throw new Error(error.message);
    console.log("[nota] NF-e removida do pedido", order.order_number);
    return NextResponse.json({ ok: true, nota: null, travada: false }, { headers: NO_STORE });
  } catch (err) {
    console.error("[nota] Falha ao remover a nota do pedido", params.id, (err as Error).message);
    return NextResponse.json({ error: "Não foi possível remover a nota fiscal." }, { status: 500, headers: NO_STORE });
  }
}
