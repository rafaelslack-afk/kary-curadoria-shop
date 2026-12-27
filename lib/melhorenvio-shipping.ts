const ME_BASE =
  process.env.MELHORENVIO_ENV === 'production'
    ? 'https://melhorenvio.com.br/api/v2'
    : 'https://sandbox.melhorenvio.com.br/api/v2'

const ME_TOKEN =
  process.env.MELHORENVIO_ENV === 'production'
    ? process.env.MELHORENVIO_TOKEN_PRODUCTION
    : process.env.MELHORENVIO_TOKEN_SANDBOX

const meHeaders = {
  Authorization: `Bearer ${ME_TOKEN}`,
  'Content-Type': 'application/json',
  'User-Agent': 'KVO Kary Curadoria (contato@karycuradoria.com.br)',
  Accept: 'application/json',
}

export interface MEProduct {
  name: string
  quantity: number
  weight: number   // kg
  width: number    // cm
  height: number   // cm
  length: number   // cm
  unitPrice: number
}

export interface MEOrderData {
  orderNumber: number
  service: string // ex: 'PAC', 'SEDEX'
  customerName: string
  customerDocument: string
  customerEmail: string
  customerPhone: string
  address: {
    cep: string
    street: string
    number: string
    complement?: string
    neighborhood: string
    city: string
    state: string
  }
  products: MEProduct[]
  /**
   * Nota fiscal do envio. Ausente = declaração de conteúdo (payload de sempre).
   * Presente = options.invoice.key + CNPJ e IE do remetente.
   */
  invoice?: {
    key: string
    companyDocument: string // CNPJ da loja
    stateRegister: string   // inscrição estadual da loja
    /** XML da NF-e (texto puro), quando anexado por arquivo. */
    xmlContent?: string | null
  }
}

// ── Mensagens de erro do Melhor Envio em português ──────────────────────────
// O ME responde { message, errors: { campo: [mensagens] } }. Em vez de mostrar
// o JSON cru, junta as mensagens; nunca inclui dados pessoais do payload.
const MSG_EXIGE_NOTA =
  'Esta transportadora exige nota fiscal para este estado. Anexe o XML da NF-e acima e gere novamente.'

export class MEJaPagoError extends Error {}

function textosDoErro(body: unknown): string[] {
  const out: string[] = []
  const visitar = (v: unknown) => {
    if (typeof v === 'string') out.push(v)
    else if (Array.isArray(v)) v.forEach(visitar)
    else if (v && typeof v === 'object') Object.values(v as Record<string, unknown>).forEach(visitar)
  }
  if (body && typeof body === 'object') {
    const b = body as Record<string, unknown>
    if (b.errors) visitar(b.errors)
    else if (b.error) visitar(b.error)
    else if (typeof b.message === 'string') out.push(b.message)
  } else if (typeof body === 'string') out.push(body)
  return Array.from(new Set(out.map((t) => t.trim()).filter(Boolean)))
}

export function mensagemErroME(etapa: string, status: number, body: unknown): string {
  const textos = textosDoErro(body)
  const juntos = textos.join(' ').toLowerCase()
  if (juntos.includes('declaração de conteúdo') && juntos.includes('nota fiscal')) return MSG_EXIGE_NOTA
  if (textos.length > 0) return `O Melhor Envio recusou ${etapa}: ${textos.join(' ')}`
  return `O Melhor Envio recusou ${etapa} (HTTP ${status}). Tente novamente em instantes.`
}

async function lerCorpo(res: Response): Promise<unknown> {
  const t = await res.text().catch(() => '')
  try { return t ? JSON.parse(t) : null } catch { return t }
}

// Passo 1: Adicionar frete ao carrinho do ME
export async function addToMECart(orderData: MEOrderData) {
  // PAC = 1, SEDEX = 2, J&T Express Standard = 33
  const serviceUpper = orderData.service.toUpperCase()
  const serviceId =
    serviceUpper.includes('J&T') || serviceUpper.includes('STANDARD')
      ? 33
      : serviceUpper.includes('SEDEX')
        ? 2
        : 1

  const payload = {
    service: serviceId,
    agency: null,
    from: {
      name: 'Kary Curadoria',
      phone: '11913187730',
      email: 'contato@karycuradoria.com.br',
      document: process.env.MELHORENVIO_CPF ?? '',         // CPF titular da conta ME
      company_document: process.env.MELHORENVIO_CNPJ ?? '', // CNPJ da loja
      state_register: '',
      address: 'Rua Min. Firmino Whitaker',
      complement: 'Box 142',
      number: '49',
      district: 'Brás',
      city: 'São Paulo',
      country_id: 'BR',
      postal_code: process.env.MELHORENVIO_CEP_ORIGEM ?? '03012020',
      note: '',
    },
    to: {
      name: orderData.customerName,
      phone: orderData.customerPhone.replace(/\D/g, ''),
      email: orderData.customerEmail,
      document: orderData.customerDocument.replace(/\D/g, ''),
      address: orderData.address.street,
      complement: orderData.address.complement ?? '',
      number: orderData.address.number,
      district: orderData.address.neighborhood,
      city: orderData.address.city,
      state_abbr: orderData.address.state,
      country_id: 'BR',
      postal_code: orderData.address.cep.replace(/\D/g, ''),
      note: '',
    },
    products: orderData.products.map((p) => ({
      name: p.name,
      quantity: p.quantity,
      unitary_value: p.unitPrice,
      weight: p.weight,
    })),
    // ── Volume único consolidado ──────────────────────────────────────────
    // Melhor Envio rejeita envios com múltiplos volumes em transportadoras
    // que não suportam multi-volume (PAC, SEDEX padrão, etc.).
    // Solução: sempre 1 caixa única com:
    //   peso    = soma de todos os itens (× quantidade)
    //   largura = máximo entre todos os produtos
    //   altura  = máximo entre todos os produtos
    //   comprimento = soma dos comprimentos (× quantidade), limitado a 100cm
    volumes: (() => {
      const DEFAULT = { weight: 0.5, width: 20, height: 5, length: 30 }

      const consolidated = orderData.products.reduce(
        (acc, p) => {
          const qty = p.quantity ?? 1
          acc.weight += (p.weight > 0 ? p.weight : DEFAULT.weight) * qty
          acc.width   = Math.max(acc.width,  p.width  > 0 ? p.width  : DEFAULT.width)
          acc.height  = Math.max(acc.height, p.height > 0 ? p.height : DEFAULT.height)
          acc.length  = Math.min(
            acc.length + (p.length > 0 ? p.length : DEFAULT.length) * qty,
            100 // limite máximo Correios: 100 cm
          )
          return acc
        },
        { weight: 0, width: 0, height: 0, length: 0 }
      )

      // Dimensões mínimas aceitas pelos Correios
      return [{
        weight: Math.max(consolidated.weight, 0.3),
        width:  Math.max(consolidated.width,  11),
        height: Math.max(consolidated.height,  2),
        length: Math.max(consolidated.length, 16),
      }]
    })(),
    options: {
      insurance_value: orderData.products.reduce(
        (sum, p) => sum + p.unitPrice * p.quantity,
        0
      ),
      receipt: false,
      own_hand: false,
      reverse: false,
      non_commercial: false,
      invoice: { key: null },
      platform: 'KVO',
      tags: [`pedido-${orderData.orderNumber}`],
    },
  }

  // Com nota fiscal (docs ME, "Nota Fiscal vs. Declaração de Conteúdo"):
  // options.invoice.key + inscrição estadual em from.state_register, CNPJ em
  // from.company_document, non_commercial = false e sem options.dce.
  // Sem nota o payload acima segue exatamente como sempre foi.
  if (orderData.invoice) {
    payload.from.company_document = orderData.invoice.companyDocument
    payload.from.state_register = orderData.invoice.stateRegister
    payload.options.non_commercial = false
    // XML puro em options.invoice.xml_content, como o ERP da loja já faz
    // (a doc do ME cita o campo; o ERP envia o texto do arquivo, sem base64).
    // Só a chave (sem XML) continua indo apenas com `key`.
    ;(payload.options as { invoice: { key: string | null; xml_content?: string } }).invoice = {
      key: orderData.invoice.key,
      ...(orderData.invoice.xmlContent ? { xml_content: orderData.invoice.xmlContent } : {}),
    }
  }

  const res = await fetch(`${ME_BASE}/me/cart`, {
    method: 'POST',
    headers: meHeaders,
    body: JSON.stringify(payload),
  })

  if (!res.ok) {
    throw new Error(mensagemErroME('o envio ao carrinho', res.status, await lerCorpo(res)))
  }

  return res.json() as Promise<{ id: string; [key: string]: unknown }>
}

/**
 * Situação de um item/etiqueta do ME (GET /me/orders/{id}).
 * null quando o item não existe mais (404).
 */
export async function getMEOrder(meOrderId: string): Promise<{
  id: string
  status: string | null
  paid_at: string | null
  generated_at: string | null
  canceled_at: string | null
} | null> {
  const res = await fetch(`${ME_BASE}/me/orders/${encodeURIComponent(meOrderId)}`, {
    method: 'GET',
    headers: meHeaders,
  })
  if (res.status === 404) return null
  if (!res.ok) throw new Error(mensagemErroME('a consulta da etiqueta', res.status, await lerCorpo(res)))
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const d = (await res.json()) as any
  return {
    id: String(d?.id ?? meOrderId),
    status: d?.status ?? null,
    paid_at: d?.paid_at ?? null,
    generated_at: d?.generated_at ?? null,
    canceled_at: d?.canceled_at ?? null,
  }
}

/** Remove um item ainda NÃO pago do carrinho (DELETE /me/cart/{id}). */
export async function removeFromMECart(meOrderId: string) {
  const res = await fetch(`${ME_BASE}/me/cart/${encodeURIComponent(meOrderId)}`, {
    method: 'DELETE',
    headers: meHeaders,
  })
  if (!res.ok && res.status !== 404) {
    throw new Error(mensagemErroME('a remoção do item do carrinho', res.status, await lerCorpo(res)))
  }
}

// Passo 2: Comprar o frete (débita da carteira ME)
export async function purchaseMEShipment(cartItemId: string) {
  const res = await fetch(`${ME_BASE}/me/shipment/checkout`, {
    method: 'POST',
    headers: meHeaders,
    body: JSON.stringify({ orders: [cartItemId] }),
  })

  if (!res.ok) {
    const errorData = await lerCorpo(res)
    const errorStr = JSON.stringify(errorData ?? '').toLowerCase()
    // Item já pago (docs ME: 422 "Existe uma ou mais orders que já foram
    // pagas."): não é erro para quem reaproveita o mesmo item.
    if (errorStr.includes('já foram pagas') || errorStr.includes('already paid')) {
      throw new MEJaPagoError('Item já pago no Melhor Envio')
    }
    if (
      errorStr.includes('saldo') ||
      errorStr.includes('balance') ||
      errorStr.includes('insufficient')
    ) {
      throw new Error(
        'Saldo insuficiente na carteira do Melhor Envio. ' +
        'Acesse melhorenvio.com.br → Melhor Carteira → ' +
        'Adicionar saldo e tente novamente.'
      )
    }
    throw new Error(mensagemErroME('a compra do frete', res.status, errorData))
  }

  return res.json()
}

// Passo 3: Gerar etiqueta
export async function generateMELabel(cartItemId: string) {
  const res = await fetch(`${ME_BASE}/me/shipment/generate`, {
    method: 'POST',
    headers: meHeaders,
    body: JSON.stringify({ orders: [cartItemId] }),
  })

  if (!res.ok) {
    throw new Error(mensagemErroME('a geração da etiqueta', res.status, await lerCorpo(res)))
  }

  return res.json()
}

// Passo 4: Imprimir etiqueta (obter URL do PDF)
export async function printMELabel(cartItemId: string) {
  const res = await fetch(`${ME_BASE}/me/shipment/print`, {
    method: 'POST',
    headers: meHeaders,
    body: JSON.stringify({ mode: 'public', orders: [cartItemId] }),
  })

  if (!res.ok) {
    throw new Error(mensagemErroME('a impressão da etiqueta', res.status, await lerCorpo(res)))
  }

  return res.json() as Promise<{ url?: string }>
}

// Passo 5: Buscar código de rastreio
export async function getMETracking(cartItemId: string): Promise<string | null> {
  const res = await fetch(
    `${ME_BASE}/me/orders/tracking?orders[]=${cartItemId}`,
    { method: 'GET', headers: meHeaders }
  )

  if (!res.ok) return null

  const data = await res.json()
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (data as any)?.[cartItemId]?.tracking ?? null
}
