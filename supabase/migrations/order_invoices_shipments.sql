-- =============================================================================
-- Migration: NF-e do pedido + controle da etiqueta do Melhor Envio
-- =============================================================================
-- order_invoices   NF-e anexada ao pedido (XML ou só a chave), usada para gerar
--                  a etiqueta com nota fiscal em vez de declaração de conteúdo.
-- order_shipments  item do carrinho do Melhor Envio criado para o pedido. Guarda
--                  o id para que uma nova tentativa reaproveite o MESMO item e
--                  nunca pague duas etiquetas. Fica fora de `orders` de propósito:
--                  qualquer coluna nova lá mexeria em orders.updated_at (usado
--                  como data de confirmação do pagamento).
--
-- Só o servidor (service role) acessa: RLS ligado, sem policies, e acesso
-- revogado de anon e authenticated.
-- =============================================================================

CREATE TABLE IF NOT EXISTS order_invoices (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id     uuid NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
  access_key   char(44) NOT NULL UNIQUE,
  number       text,
  series       text,
  issued_at    timestamptz,
  total        numeric(12,2),
  issuer_cnpj  text,
  issuer_ie    text,
  xml          text,            -- NULL quando só a chave foi digitada
  created_at   timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE order_invoices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON order_invoices FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS order_shipments (
  order_id      uuid PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  me_order_id   text,           -- id do item no carrinho do Melhor Envio
  invoice_key   char(44),       -- chave da NF-e usada no item (NULL = declaração de conteúdo)
  paid_at       timestamptz,
  generated_at  timestamptz,
  lock_until    timestamptz,    -- trava curta contra dois cliques simultâneos
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE order_shipments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON order_shipments FROM anon, authenticated;
