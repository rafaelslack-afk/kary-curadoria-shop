// Campos internos de `products` que NUNCA vão para o navegador nem para a
// API pública: preço de custo e flags de integração (ERP e atacado).
//
// A loja de varejo lê os produtos com `select *` e passa o objeto a
// componentes client; tudo que chega a um componente client entra no HTML
// (payload RSC). Por isso as páginas públicas e as rotas GET de produto sem
// sessão de admin passam os dados por semCamposInternos().
//
// Isomórfico (sem Supabase): pode ser importado no servidor e no cliente.

export const CAMPOS_INTERNOS_PRODUTO = [
  "cost_price",
  "erp_sync_enabled",
  "notifica_erp_venda",
  "atacado_enabled",
] as const;

/**
 * Cópia do produto sem os campos internos. Mantém o tipo de entrada (os
 * resultados do Supabase aqui não são tipados, e um Omit sobre `any` apagaria
 * todos os campos); a remoção acontece em tempo de execução.
 */
export function semCamposInternos<T extends object>(produto: T): T {
  const copia = { ...produto } as Record<string, unknown>;
  for (const campo of CAMPOS_INTERNOS_PRODUTO) delete copia[campo];
  return copia as T;
}
