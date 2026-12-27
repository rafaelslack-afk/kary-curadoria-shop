export const runtime = 'nodejs'

import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import {
  addToMECart,
  purchaseMEShipment,
  generateMELabel,
  printMELabel,
  getMETracking,
  getMEOrder,
  removeFromMECart,
  MEJaPagoError,
} from '@/lib/melhorenvio-shipping'
import { requireAdmin } from "@/lib/admin-auth";
import { remetenteFiscal } from '@/lib/melhorenvio-remetente'

// Nunca pagar duas etiquetas:
// - trava curta em order_shipments.lock_until contra dois cliques simultâneos;
// - o id do item do carrinho é gravado em order_shipments ANTES de pagar;
// - numa nova tentativa, consulta o item no ME (GET /me/orders/{id}) e pula o
//   que já foi feito: não recompra item pago nem regera etiqueta gerada.
// Se o documento mudou (nota anexada ou removida) e o item ainda NÃO foi pago,
// o item antigo sai do carrinho e um novo é criado com o documento atual.
const LOCK_MS = 120_000

export async function POST(
  _request: Request,
  { params }: { params: { id: string } }
) {
  const unauthorized = await requireAdmin();
  if (unauthorized) return unauthorized;

  const admin = createAdminClient()
  let lockAdquirido = false

  try {
    console.log('[label] Buscando pedido id:', params.id)

    // Buscar pedido + itens (sem joins profundos para evitar erro de FK)
    const { data: order, error } = await admin
      .from('orders')
      .select('*, order_items(*)')
      .eq('id', params.id)
      .single()

    console.log('[label] Order number:', order?.order_number, '| Error:', error?.message ?? null)

    if (error || !order) {
      return NextResponse.json(
        { error: `Pedido não encontrado (${error?.message ?? 'null'})` },
        { status: 404 }
      )
    }

    // Buscar dados de dimensões dos produtos via variant_id
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const variantIds = (order.order_items as any[]).map((i: any) => i.variant_id).filter(Boolean)
    const { data: variants } = await admin
      .from('product_variants')
      .select('id, sku, size, color, weight_g, product_id, products(name, weight_g, length_cm, width_cm, height_cm, price)')
      .in('id', variantIds)

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const variantMap: Record<string, any> = {}
    for (const v of variants ?? []) {
      variantMap[v.id] = v
    }

    if (order.status !== 'paid' && order.status !== 'preparing') {
      return NextResponse.json(
        { error: 'Pedido precisa estar pago para gerar etiqueta' },
        { status: 400 }
      )
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const address = order.shipping_address_json as any
    const customerName = order.guest_name ?? 'Cliente'
    const customerEmail = order.guest_email ?? ''
    const customerDoc = (order.guest_cpf ?? '').replace(/\D/g, '')

    // Dimensões padrão de segurança quando o produto não tem cadastro completo
    const DEFAULT_DIMENSIONS = { weight_g: 500, width_cm: 20, height_cm: 5, length_cm: 30 }

    // Montar produtos para o ME usando variantMap
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const products = (order.order_items as any[]).map((item) => {
      const variant = variantMap[item.variant_id]
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const product = (variant?.products as any)

      const missingDims =
        !product?.weight_g && !product?.width_cm &&
        !product?.height_cm && !product?.length_cm
      if (missingDims) {
        console.warn(
          `[Melhor Envio] Produto sem dimensões cadastradas — usando padrão:`,
          { product_id: item.product_id, product_name: item.product_name }
        )
      }

      return {
        name: item.product_name as string,
        quantity: item.quantity as number,
        weight: ((product?.weight_g ?? variant?.weight_g ?? DEFAULT_DIMENSIONS.weight_g) as number) / 1000,
        width:  (product?.width_cm  ?? DEFAULT_DIMENSIONS.width_cm)  as number,
        height: (product?.height_cm ?? DEFAULT_DIMENSIONS.height_cm) as number,
        length: (product?.length_cm ?? DEFAULT_DIMENSIONS.length_cm) as number,
        unitPrice: Number(item.unit_price),
      }
    })

    // ── Documento do envio: nota fiscal anexada ou declaração de conteúdo ──
    const { data: nota, error: notaErr } = await admin
      .from('order_invoices')
      .select('access_key, number, issuer_ie, xml')
      .eq('order_id', params.id)
      .maybeSingle()
    if (notaErr) throw new Error(`Não foi possível ler a nota fiscal do pedido (${notaErr.message}).`)

    let invoice: { key: string; companyDocument: string; stateRegister: string; xmlContent: string | null } | undefined
    if (nota) {
      const loja = remetenteFiscal()
      const ie = (nota.issuer_ie ?? '').trim() || loja.ie
      if (!loja.cnpj) {
        return NextResponse.json({ error: 'Para gerar a etiqueta com nota fiscal, configure o CNPJ da loja (MELHORENVIO_CNPJ).' }, { status: 400 })
      }
      if (!ie) {
        return NextResponse.json({ error: 'Para gerar a etiqueta com nota fiscal falta a inscrição estadual da loja: o XML anexado não traz a IE e MELHORENVIO_IE não está configurada.' }, { status: 400 })
      }
      if ((order.shipping_service ?? '').toLowerCase().includes('azul')) {
        return NextResponse.json({ error: 'Etiqueta com nota fiscal pela Azul Cargo não é suportada (exige o conteúdo do XML no envio). Use outra transportadora.' }, { status: 400 })
      }
      invoice = { key: nota.access_key, companyDocument: loja.cnpj, stateRegister: ie, xmlContent: nota.xml ?? null }
    }
    const chaveDesejada = invoice?.key ?? null

    // ── Trava contra dois cliques simultâneos ──
    const agora = new Date()
    const { error: insErr } = await admin
      .from('order_shipments')
      .upsert({ order_id: params.id }, { onConflict: 'order_id', ignoreDuplicates: true })
    if (insErr) throw new Error(`Controle de etiquetas indisponível (${insErr.message}).`)
    const { data: travado, error: lockErr } = await admin
      .from('order_shipments')
      .update({ lock_until: new Date(agora.getTime() + LOCK_MS).toISOString(), updated_at: agora.toISOString() })
      .eq('order_id', params.id)
      .or(`lock_until.is.null,lock_until.lt.${agora.toISOString()}`)
      .select('me_order_id, invoice_key, paid_at, generated_at')
    if (lockErr) throw new Error(`Controle de etiquetas indisponível (${lockErr.message}).`)
    if (!travado || travado.length === 0) {
      return NextResponse.json({ error: 'Já existe uma geração de etiqueta em andamento para este pedido. Aguarde alguns segundos e atualize a página.' }, { status: 409 })
    }
    lockAdquirido = true
    const registro = travado[0] as { me_order_id: string | null; invoice_key: string | null; paid_at: string | null; generated_at: string | null }

    // Pedido com etiqueta gerada ANTES do controle em order_shipments: não há
    // item do ME para reaproveitar, então gerar de novo compraria outra
    // etiqueta. Bloqueado de propósito (decisão do lojista); quem precisar de
    // uma nova etiqueta para esse pedido gera pelo painel do Melhor Envio.
    if (!registro.me_order_id && order.label_url) {
      return NextResponse.json(
        { error: 'Este pedido já tem etiqueta gerada. Para não pagar outra, a geração foi bloqueada: use "Imprimir Etiqueta". Se precisar de uma nova etiqueta, gere pelo painel do Melhor Envio.' },
        { status: 409 }
      )
    }

    const salvar = async (campos: Record<string, unknown>) => {
      const { error: e } = await admin
        .from('order_shipments')
        .update({ ...campos, updated_at: new Date().toISOString() })
        .eq('order_id', params.id)
      if (e) throw new Error(`Não foi possível registrar o andamento da etiqueta (${e.message}).`)
    }

    // ── Reaproveita o item já criado no Melhor Envio, se houver ──
    let meId: string | null = registro.me_order_id
    let pago = !!registro.paid_at
    let gerado = !!registro.generated_at
    if (meId) {
      const info = await getMEOrder(meId)
      if (!info || info.canceled_at || info.status === 'canceled') {
        // Item não existe mais ou foi cancelado: começa de novo.
        meId = null; pago = false; gerado = false
        await salvar({ me_order_id: null, invoice_key: null, paid_at: null, generated_at: null })
      } else {
        pago = pago || !!info.paid_at
        gerado = gerado || !!info.generated_at
        const docMudou = (registro.invoice_key ?? null) !== chaveDesejada
        if (docMudou && pago) {
          return NextResponse.json({ error: 'A etiqueta deste pedido já foi paga com outro documento fiscal. Para trocar a nota, cancele a etiqueta no Melhor Envio.' }, { status: 409 })
        }
        if (docMudou) {
          // Ainda não pago: sai do carrinho e será recriado com o documento atual.
          console.log('[label] Documento mudou; removendo item não pago do carrinho', meId)
          await removeFromMECart(meId)
          meId = null
          await salvar({ me_order_id: null, invoice_key: null, paid_at: null, generated_at: null })
        }
      }
    }

    // Passo 1: Adicionar ao carrinho (só se não houver item reaproveitável)
    if (!meId) {
      console.log('[label] Adicionando ao carrinho ME...', invoice ? '(com nota fiscal)' : '(declaração de conteúdo)')
      const cartItem = await addToMECart({
        orderNumber: order.order_number,
        service: order.shipping_service ?? 'PAC',
        customerName,
        customerDocument: customerDoc,
        customerEmail,
        customerPhone: (address?.telefone ?? address?.phone ?? '11913187730') as string,
        address: {
          cep: (address?.cep ?? '') as string,
          street: (address?.logradouro ?? address?.street ?? '') as string,
          number: (address?.numero ?? address?.number ?? 'S/N') as string,
          complement: (address?.complemento ?? address?.complement) as string | undefined,
          neighborhood: (address?.bairro ?? address?.neighborhood ?? '') as string,
          city: (address?.cidade ?? address?.city ?? '') as string,
          state: (address?.estado ?? address?.state ?? 'SP') as string,
        },
        products,
        ...(invoice ? { invoice } : {}),
      })
      meId = cartItem.id
      // Grava ANTES de pagar: uma falha daqui em diante reaproveita este item.
      await salvar({ me_order_id: meId, invoice_key: chaveDesejada, paid_at: null, generated_at: null })
    } else {
      console.log('[label] Reaproveitando item do carrinho', meId, { pago, gerado })
    }

    // Passo 2: Comprar (débita carteira ME) — nunca para item já pago
    if (!pago) {
      console.log('[label] Comprando frete...', meId)
      try {
        await purchaseMEShipment(meId)
      } catch (e) {
        if (!(e instanceof MEJaPagoError)) throw e
      }
      pago = true
      await salvar({ paid_at: new Date().toISOString() })
    }

    // Passo 3: Gerar etiqueta — só se ainda não foi gerada
    if (!gerado) {
      await generateMELabel(meId)
      gerado = true
      await salvar({ generated_at: new Date().toISOString() })
    }
    const cartItem = { id: meId }

    // Passo 4: Obter URL de impressão
    const printData = await printMELabel(cartItem.id)
    const labelUrl = printData?.url ?? null

    // Passo 5: Obter código de rastreio (ME pode demorar alguns segundos)
    await new Promise((r) => setTimeout(r, 2000))
    const trackingCode = await getMETracking(cartItem.id)

    console.log('[label] Tracking:', trackingCode, '| URL:', labelUrl)

    // Atualizar pedido: status → 'preparing', salvar label_url e tracking (se disponível)
    await admin
      .from('orders')
      .update({
        status: 'preparing',
        label_url: labelUrl,
        ...(trackingCode ? { tracking_code: trackingCode } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq('id', params.id)

    return NextResponse.json({
      ok: true,
      cartItemId: cartItem.id,
      labelUrl,
      trackingCode,
      message: trackingCode
        ? `Etiqueta gerada! Rastreio: ${trackingCode}`
        : 'Etiqueta gerada! Código de rastreio pendente.',
    })
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    console.error('[label] Erro:', msg)
    return NextResponse.json(
      { error: msg ?? 'Erro ao gerar etiqueta' },
      { status: 500 }
    )
  } finally {
    if (lockAdquirido) {
      await admin.from('order_shipments').update({ lock_until: null }).eq('order_id', params.id)
    }
  }
}
