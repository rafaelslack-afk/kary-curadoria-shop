// Dados fiscais do remetente (a loja) para a etiqueta do Melhor Envio.
// Server-only: lê variáveis de ambiente.
//
// MELHORENVIO_CNPJ  CNPJ da loja (já usado no payload do carrinho).
// MELHORENVIO_IE    Inscrição estadual da loja. Obrigatória para etiqueta com
//                   nota fiscal quando o XML não traz a IE do emitente (por
//                   exemplo, quando só a chave foi digitada).

const digitos = (v: string | undefined) => (v ?? "").replace(/\D/g, "");

export function remetenteFiscal(): { cnpj: string; ie: string | null } {
  const ie = (process.env.MELHORENVIO_IE ?? "").trim();
  return { cnpj: digitos(process.env.MELHORENVIO_CNPJ), ie: ie || null };
}
