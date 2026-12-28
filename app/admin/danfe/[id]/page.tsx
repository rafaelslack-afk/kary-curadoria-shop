"use client";

// DANFE Simplificado (etiqueta 100 × 150 mm) do pedido, gerado a partir do XML
// da NF-e anexado no Admin — mesma abordagem do ERP. O Melhor Envio imprime só
// a etiqueta de envio; o DANFE acompanha o pacote e é impresso aqui.
// Fica fora do layout com sidebar para imprimir limpo; /admin/* continua
// protegido pelo middleware e a API exige requireAdmin().

import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import JsBarcode from "jsbarcode";
import type { DadosDanfe, ParteDanfe } from "@/lib/nfe";

const fmtDoc = (d: string | null) => {
  if (!d) return "—";
  if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
  if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");
  return d;
};
const fmtData = (iso: string | null, hora = false) =>
  iso
    ? new Date(iso).toLocaleString("pt-BR", {
        timeZone: "America/Sao_Paulo",
        day: "2-digit", month: "2-digit", year: "numeric",
        ...(hora ? { hour: "2-digit", minute: "2-digit", second: "2-digit" } : {}),
      })
    : "—";
const fmtValor = (n: number | null) => (n == null ? "—" : n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));
const fmtCep = (c: string | null) => (c && c.length === 8 ? `${c.slice(0, 5)}-${c.slice(5)}` : c ?? "");
const fmtChave = (c: string) => c.replace(/(\d{4})(?=\d)/g, "$1 ");

function Bloco({ titulo, p }: { titulo: string; p: ParteDanfe }) {
  return (
    <div className="danfe-box">
      <div className="danfe-label">{titulo}</div>
      <div className="danfe-forte">{p.nome ?? "—"}</div>
      <div>
        {p.documento && p.documento.length === 11 ? "CPF" : "CNPJ"}: {fmtDoc(p.documento)}
        {"  "}IE: {p.ie ?? "—"}{"  "}UF: {p.uf ?? "—"}
      </div>
      {(p.endereco || p.municipio) && (
        <div>
          {[p.endereco, p.municipio && `${p.municipio}${p.uf ? `/${p.uf}` : ""}`, fmtCep(p.cep)].filter(Boolean).join(" · ")}
        </div>
      )}
    </div>
  );
}

export default function DanfeSimplificadoPage() {
  const { id } = useParams<{ id: string }>();
  const [dados, setDados] = useState<{ danfe: DadosDanfe; pedido: number | null; rastreio: string | null } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [comItens, setComItens] = useState(true);
  const barras = useRef<SVGSVGElement>(null);

  useEffect(() => {
    fetch(`/api/admin/orders/${id}/invoice/danfe`, { cache: "no-store" })
      .then((r) => r.json().then((d) => ({ ok: r.ok, d })))
      .then(({ ok, d }) => (ok ? setDados(d) : setErro(d.error ?? "Não foi possível carregar o DANFE.")))
      .catch(() => setErro("Erro de rede ao carregar o DANFE."));
  }, [id]);

  useEffect(() => {
    if (!dados || !barras.current) return;
    // Código de barras da chave de acesso: CODE-128C (44 dígitos), com margem
    // branca (zona de silêncio) dos lados para o leitor conseguir decodificar
    JsBarcode(barras.current, dados.danfe.chave, { format: "CODE128C", displayValue: false, margin: 12, marginTop: 0, marginBottom: 0, height: 50, width: 2, background: "#ffffff" });
    barras.current.removeAttribute("width");
    barras.current.removeAttribute("height");
  }, [dados]);

  if (erro) {
    return <main className="p-6 max-w-md mx-auto text-sm text-red-700">{erro}</main>;
  }
  if (!dados) {
    return <main className="p-6 text-sm text-gray-500">Carregando DANFE…</main>;
  }
  const d = dados.danfe;
  const destino = d.entrega ?? d.destinatario;

  return (
    <main className="danfe-tela">
      <style>{`
        /* Impressão alinhada no canto superior esquerdo: a folha (96 x 146 mm)
           fica em top:0 / left:0 e a página não tem margem. Sem "size" fixo
           de propósito: com size 100x150 e outro papel selecionado (A4, ou o
           tamanho da etiqueta da impressora térmica), o Chrome CENTRALIZA a
           página no papel. Sem size, a página é o próprio papel escolhido. */
        @page { margin: 0; }
        .danfe-tela { min-height: 100vh; background: #f3f4f6; padding: 16px; font-family: Arial, Helvetica, sans-serif; }
        .danfe-barra { width: 96mm; margin: 0 0 12px; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; font-size: 13px; }
        .danfe-folha { width: 96mm; min-height: 146mm; margin: 0; background: #fff; color: #000; padding: 0; font-size: 7.5pt; line-height: 1.25; box-shadow: 0 1px 4px rgba(0,0,0,.15); box-sizing: border-box; }
        .danfe-box { border: 0.3mm solid #000; padding: 1.2mm 1.6mm; margin-top: -0.3mm; }
        .danfe-folha > .danfe-box:first-child { margin-top: 0; }
        .danfe-label { font-size: 6pt; text-transform: uppercase; color: #000; letter-spacing: .02em; }
        .danfe-forte { font-weight: 700; font-size: 8pt; }
        .danfe-titulo { text-align: center; font-weight: 700; font-size: 10pt; }
        .danfe-grid { display: grid; grid-template-columns: repeat(4, 1fr); }
        .danfe-grid > div { border: 0.3mm solid #000; margin: -0.3mm 0 0 -0.3mm; padding: 1mm 1.4mm; }
        .danfe-itens { width: 100%; border-collapse: collapse; font-size: 6.5pt; }
        .danfe-itens th, .danfe-itens td { border-bottom: 0.2mm solid #999; padding: 0.6mm 0.4mm; text-align: left; vertical-align: top; }
        .danfe-itens td.num, .danfe-itens th.num { text-align: right; white-space: nowrap; }
        @media print {
          html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; }
          .danfe-tela { background: #fff; padding: 0; margin: 0; min-height: 0; }
          .danfe-barra { display: none; }
          .danfe-folha { position: absolute; top: 0; left: 0; margin: 0; min-height: 0; box-shadow: none; }
        }
      `}</style>

      <div className="danfe-barra">
        <button
          type="button"
          onClick={() => window.print()}
          className="min-h-[44px] px-4 rounded bg-[#A0622A] text-white font-medium"
        >
          Imprimir DANFE
        </button>
        <label className="flex items-center gap-2 min-h-[44px]">
          <input type="checkbox" checked={comItens} onChange={(e) => setComItens(e.target.checked)} />
          Listar itens
        </label>
        <span className="text-gray-500 text-xs w-full">Etiqueta 10 × 15 cm, alinhada no canto superior esquerdo. Na janela de impressão: tamanho 100 × 150 mm, margens &quot;Nenhuma&quot; e escala 100%. Pedido #{dados.pedido ?? "—"}</span>
      </div>

      <div className="danfe-folha">
        <div className="danfe-box">
          <div className="danfe-titulo">DANFE SIMPLIFICADO - ETIQUETA</div>
          <div style={{ textAlign: "center", fontSize: "6.5pt" }}>Documento Auxiliar da Nota Fiscal Eletrônica</div>
        </div>

        <div className="danfe-box" style={{ textAlign: "center" }}>
          <div className="danfe-label">Chave de acesso</div>
          <svg ref={barras} style={{ width: "100%", height: "13mm", display: "block", margin: "0.8mm 0" }} preserveAspectRatio="none" />
          <div className="danfe-forte" style={{ fontSize: "7.5pt", letterSpacing: ".02em" }}>{fmtChave(d.chave)}</div>
        </div>

        <div className="danfe-box">
          <div className="danfe-label">Protocolo de autorização de uso</div>
          <div className="danfe-forte">{d.protocolo ?? "—"} {d.autorizadaEm ? `· ${fmtData(d.autorizadaEm, true)}` : ""}</div>
        </div>

        <div className="danfe-grid">
          <div><div className="danfe-label">Tipo</div><div className="danfe-forte">{d.tipoOperacao}</div></div>
          <div><div className="danfe-label">Número</div><div className="danfe-forte">{d.numero}</div></div>
          <div><div className="danfe-label">Série</div><div className="danfe-forte">{d.serie}</div></div>
          <div><div className="danfe-label">Emissão</div><div className="danfe-forte">{fmtData(d.emitidaEm)}</div></div>
        </div>

        <Bloco titulo="Emitente" p={d.emitente} />
        <Bloco titulo="Destinatário" p={d.destinatario} />
        {d.entrega && <Bloco titulo="Local de entrega" p={destino} />}

        <div className="danfe-box" style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
          <span className="danfe-label">Valor total da nota</span>
          <span className="danfe-forte" style={{ fontSize: "10pt" }}>{fmtValor(d.valorTotal)}</span>
        </div>

        {comItens && d.itens.length > 0 && (
          <div className="danfe-box">
            <div className="danfe-label">Itens ({d.itens.length})</div>
            <table className="danfe-itens">
              <thead>
                <tr><th>Descrição</th><th className="num">Qtd</th><th className="num">Total</th></tr>
              </thead>
              <tbody>
                {d.itens.map((i, n) => (
                  <tr key={n}>
                    <td>{i.descricao}</td>
                    <td className="num">{i.quantidade ?? "—"} {i.unidade ?? ""}</td>
                    <td className="num">{fmtValor(i.valorTotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {(d.naturezaOperacao || dados.rastreio) && (
          <div className="danfe-box" style={{ fontSize: "6.5pt" }}>
            {d.naturezaOperacao && <div>Natureza da operação: {d.naturezaOperacao}</div>}
            {dados.rastreio && <div>Rastreio: {dados.rastreio}</div>}
          </div>
        )}
      </div>
    </main>
  );
}
