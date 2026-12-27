// Leitura e validação de NF-e (modelo 55) para a etiqueta do Melhor Envio.
//
// Sem banco e sem rede: recebe o XML (ou a chave) e devolve os dados da nota,
// os BLOQUEIOS (impedem anexar) e os AVISOS (pedem confirmação). Usado pelas
// rotas /api/admin/orders/[id]/invoice.
//
// Segurança: o XML vem de upload do admin. Documentos com <!DOCTYPE> ou
// <!ENTITY> são recusados antes do parser, e o parser roda sem processar
// entidades (sem DTD, sem entidades externas). Nada daqui vai para o log.

import { XMLParser } from "fast-xml-parser";

export const NFE_XML_MAX_BYTES = 1024 * 1024; // 1 MB

export interface PartesChave {
  cUF: string;
  aamm: string;
  cnpj: string;
  modelo: string;
  serie: string;
  numero: string;
}

const so = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v) : "").replace(/\D/g, "");

/** Dígito verificador da chave (módulo 11, pesos 2 a 9 da direita para a esquerda). */
export function digitoChave(chave43: string): number {
  let soma = 0;
  let peso = 2;
  for (let i = chave43.length - 1; i >= 0; i--) {
    soma += Number(chave43[i]) * peso;
    peso = peso === 9 ? 2 : peso + 1;
  }
  const resto = soma % 11;
  return resto < 2 ? 0 : 11 - resto;
}

/** Confere formato (44 dígitos), modelo 55 e dígito verificador. */
export function validarChave(entrada: string): { ok: true; chave: string; partes: PartesChave } | { ok: false; erro: string } {
  const chave = so(entrada);
  if (chave.length !== 44) return { ok: false, erro: "A chave de acesso precisa ter 44 dígitos." };
  if (digitoChave(chave.slice(0, 43)) !== Number(chave[43])) {
    return { ok: false, erro: "Chave de acesso inválida: o dígito verificador não confere. Confira se foi digitada corretamente." };
  }
  const partes: PartesChave = {
    cUF: chave.slice(0, 2),
    aamm: chave.slice(2, 6),
    cnpj: chave.slice(6, 20),
    modelo: chave.slice(20, 22),
    serie: chave.slice(22, 25),
    numero: chave.slice(25, 34),
  };
  if (partes.modelo !== "55") {
    return { ok: false, erro: `Esta chave é de um documento modelo ${partes.modelo}. Só é aceita NF-e modelo 55.` };
  }
  return { ok: true, chave, partes };
}

export interface DadosNFe {
  chave: string;
  numero: string;
  serie: string;
  emitidaEm: string | null; // ISO
  valorNota: number | null; // vNF
  valorProdutos: number | null; // vProd
  cnpjEmitente: string;
  ieEmitente: string | null;
  docDestinatario: string | null; // CPF/CNPJ de <entrega>, senão de <dest>
  cepDestino: string | null;
  ufDestino: string | null;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type No = any;

const num = (v: unknown): number | null => {
  const n = Number(typeof v === "string" ? v.replace(",", ".") : v);
  return Number.isFinite(n) ? n : null;
};
const txt = (v: unknown): string | null => {
  if (v == null) return null;
  const s = typeof v === "object" ? String((v as Record<string, unknown>)["#text"] ?? "") : String(v);
  return s.trim() || null;
};

/** Lê o XML de uma NF-e autorizada (nfeProc com protNFe). */
export function lerXmlNFe(xml: string): { ok: true; dados: DadosNFe } | { ok: false; erro: string } {
  if (typeof xml !== "string" || !xml.trim()) return { ok: false, erro: "Arquivo vazio." };
  if (Buffer.byteLength(xml, "utf8") > NFE_XML_MAX_BYTES) return { ok: false, erro: "O arquivo passa de 1 MB. Envie só o XML da NF-e." };
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) return { ok: false, erro: "XML recusado: contém declaração DOCTYPE/ENTITY, que uma NF-e não usa." };

  let doc: No;
  try {
    doc = new XMLParser({
      ignoreAttributes: false,
      attributeNamePrefix: "@_",
      removeNSPrefix: true,
      processEntities: false,
      htmlEntities: false,
      parseTagValue: false,
      parseAttributeValue: false,
      ignoreDeclaration: true,
      ignorePiTags: true,
      trimValues: true,
    }).parse(xml);
  } catch {
    return { ok: false, erro: "Não foi possível ler o arquivo: não parece um XML válido." };
  }

  const proc: No = doc?.nfeProc;
  const nfe: No = proc?.NFe ?? doc?.NFe;
  const inf: No = nfe?.infNFe;
  if (!inf) return { ok: false, erro: "Este arquivo não é o XML de uma NF-e." };

  const ide: No = inf.ide ?? {};
  if (so(ide.mod) !== "55") return { ok: false, erro: `Documento modelo ${so(ide.mod) || "desconhecido"}: só é aceita NF-e modelo 55.` };
  if (so(ide.tpAmb) === "2") return { ok: false, erro: "Esta NF-e foi emitida em homologação (ambiente de testes) e não vale para envio." };

  const prot: No = proc?.protNFe?.infProt;
  if (!prot) return { ok: false, erro: "Este XML não tem o protocolo de autorização da SEFAZ (protNFe). Envie o XML da nota autorizada." };
  if (so(prot.tpAmb) === "2") return { ok: false, erro: "Esta NF-e foi autorizada em homologação (ambiente de testes) e não vale para envio." };
  if (so(prot.cStat) !== "100") {
    return { ok: false, erro: `Esta NF-e não está autorizada (situação ${so(prot.cStat) || "desconhecida"}${txt(prot.xMotivo) ? `: ${txt(prot.xMotivo)}` : ""}).` };
  }

  const chaveId = so(inf["@_Id"]);
  const chaveProt = so(prot.chNFe);
  const v = validarChave(chaveProt || chaveId);
  if (!v.ok) return v;
  if (chaveId && chaveId !== v.chave) return { ok: false, erro: "A chave do protocolo não corresponde à chave da nota." };

  const emit: No = inf.emit ?? {};
  const dest: No = inf.dest ?? {};
  const entrega: No = inf.entrega;
  const ender: No = entrega ?? dest.enderDest ?? {};
  const tot: No = inf.total?.ICMSTot ?? {};
  const dh = txt(ide.dhEmi) ?? txt(ide.dEmi);
  const emitidaEm = dh && !Number.isNaN(Date.parse(dh)) ? new Date(dh).toISOString() : null;

  return {
    ok: true,
    dados: {
      chave: v.chave,
      numero: String(Number(so(ide.nNF) || v.partes.numero)),
      serie: String(Number(so(ide.serie) || v.partes.serie)),
      emitidaEm,
      valorNota: num(tot.vNF),
      valorProdutos: num(tot.vProd),
      cnpjEmitente: so(emit.CNPJ) || v.partes.cnpj,
      ieEmitente: txt(emit.IE),
      docDestinatario: so(entrega?.CPF ?? entrega?.CNPJ ?? dest.CPF ?? dest.CNPJ) || null,
      cepDestino: so(ender.CEP) || null,
      ufDestino: txt(ender.UF)?.toUpperCase() ?? null,
    },
  };
}

export interface PedidoParaConferir {
  cpf: string | null;
  cep: string | null;
  uf: string | null;
  subtotal: number | null; // valor dos produtos (antes de desconto e frete)
}

/** Avisos (não bloqueiam): destinatário, CEP, UF e valor dos produtos. */
export function avisosNFe(d: DadosNFe, p: PedidoParaConferir): string[] {
  const avisos: string[] = [];
  const cpf = so(p.cpf);
  if (d.docDestinatario && cpf && d.docDestinatario !== cpf) {
    avisos.push("O CPF/CNPJ do destinatário na nota é diferente do CPF do pedido.");
  }
  const cep = so(p.cep);
  if (d.cepDestino && cep && d.cepDestino !== cep) {
    avisos.push(`O CEP de entrega na nota (${d.cepDestino}) é diferente do CEP do pedido (${cep}).`);
  }
  const uf = (p.uf ?? "").trim().toUpperCase();
  if (d.ufDestino && uf && d.ufDestino !== uf) {
    avisos.push(`A UF de entrega na nota (${d.ufDestino}) é diferente da UF do pedido (${uf}).`);
  }
  if (d.valorProdutos != null && p.subtotal != null && Math.abs(d.valorProdutos - p.subtotal) > 0.01) {
    const f = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
    avisos.push(`O valor dos produtos na nota (${f(d.valorProdutos)}) é diferente do pedido (${f(p.subtotal)}).`);
  }
  return avisos;
}

/** Bloqueio: o emitente da nota precisa ser o remetente da loja. */
export function erroEmitente(cnpjNota: string, cnpjLoja: string): string | null {
  const loja = so(cnpjLoja);
  if (!loja) return "O CNPJ da loja (remetente) não está configurado. Configure MELHORENVIO_CNPJ antes de anexar notas.";
  return so(cnpjNota) === loja ? null : "O CNPJ emitente da nota é diferente do CNPJ da loja (remetente da etiqueta).";
}
