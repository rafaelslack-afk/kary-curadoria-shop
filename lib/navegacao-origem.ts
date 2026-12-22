// Marca de "veio do catálogo de atacado" para a faixa de retorno no varejo.
//
// Gravada SÓ quando a cliente clica num link do atacado para o varejo
// (seletor do cabeçalho, link da peça ou convite do carrinho) e apagada quando
// ela volta para /atacado. Fica no sessionStorage (só nesta aba): quem entra
// direto no varejo nunca tem a marca, e o varejo não mostra nada.
//
// Nome de chave e de arquivo neutros de propósito: este módulo é importado por
// componentes da loja de varejo. As funções são client-only (leitura e escrita
// em try/catch); as constantes também são usadas pelo layout no servidor.

export const CHAVE_RETORNO = "kvo-retorno";
export const ATRIBUTO_RESERVA = "data-kvo-retorno";
const CHAVE_CARRINHO_B2B = "kvo-atacado-cart";

/**
 * Script inline do layout da loja de varejo (texto, roda antes da primeira
 * pintura). Fica logo DEPOIS da reserva de altura da faixa: com a marca, e
 * fora de /checkout e /retomar, põe o atributo na própria reserva para ela
 * aparecer sem salto de layout. Não cita o atacado — vai no HTML do varejo.
 */
export const SCRIPT_RESERVA_FAIXA = `try{var r=document.currentScript&&document.currentScript.previousElementSibling;if(r&&sessionStorage.getItem(${JSON.stringify(
  CHAVE_RETORNO
)})&&!/^\\/(checkout|retomar)(\\/|$)/.test(location.pathname))r.setAttribute(${JSON.stringify(
  ATRIBUTO_RESERVA
)},"")}catch(e){}`;

/**
 * Aceita como destino de retorno SOMENTE caminhos internos do catálogo:
 * "/atacado", "/atacado/..." ou "/atacado?...". Qualquer outra coisa
 * (URL absoluta, "//host", barra invertida, espaços) é recusada.
 */
export function urlRetornoValida(url: unknown): string | null {
  if (typeof url !== "string" || url.length > 500) return null;
  if (!(url === "/atacado" || url.startsWith("/atacado/") || url.startsWith("/atacado?"))) return null;
  if (url.includes("//") || /[\\\s]/.test(url)) return null;
  return url;
}

/** Grava a marca com a última URL do catálogo (filtros e busca incluídos). */
export function marcarOrigem(urlCatalogo: string) {
  try {
    const url = urlRetornoValida(urlCatalogo) ?? "/atacado";
    sessionStorage.setItem(CHAVE_RETORNO, JSON.stringify({ url }));
  } catch {
    /* sessionStorage indisponível: sem faixa de retorno */
  }
}

/** URL de retorno válida, ou null quando não há marca. */
export function lerOrigem(): string | null {
  try {
    const raw = sessionStorage.getItem(CHAVE_RETORNO);
    if (!raw) return null;
    return urlRetornoValida((JSON.parse(raw) as { url?: unknown }).url);
  } catch {
    return null;
  }
}

export function limparOrigem() {
  try {
    sessionStorage.removeItem(CHAVE_RETORNO);
  } catch {
    /* ignora */
  }
}

/** Peças no pedido de atacado em andamento (somente leitura do carrinho B2B). */
export function pecasPedidoB2B(): number {
  try {
    const raw = localStorage.getItem(CHAVE_CARRINHO_B2B);
    if (!raw) return 0;
    const items = (JSON.parse(raw) as { state?: { items?: { quantity?: unknown }[] } }).state?.items;
    if (!Array.isArray(items)) return 0;
    return items.reduce((n, it) => n + (Number(it?.quantity) > 0 ? Number(it.quantity) : 0), 0);
  } catch {
    return 0;
  }
}
