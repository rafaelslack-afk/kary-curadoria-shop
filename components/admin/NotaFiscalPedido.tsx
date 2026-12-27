"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FileText, Loader2, Trash2, Upload, AlertTriangle, Printer } from "lucide-react";
import { formatCurrency } from "@/lib/utils";

// Bloco "Nota Fiscal (NF-e)" da tela do pedido, acima do Melhor Envio.
// Anexa o XML da NF-e (ou só a chave de 44 dígitos) para a etiqueta sair com
// nota fiscal em vez de declaração de conteúdo. A leitura e as validações são
// feitas no servidor (/api/admin/orders/[id]/invoice).

export interface NotaResumo {
  chave: string;
  numero: string | null;
  serie: string | null;
  emitidaEm: string | null;
  valor: number | null;
  temXml: boolean;
  temIe: boolean;
}

const XML_MAX = 1024 * 1024;

function formatarChave(c: string) {
  return c.replace(/(\d{4})(?=\d)/g, "$1 ");
}

export function NotaFiscalPedido({
  orderId,
  onChange,
}: {
  orderId: string;
  /** Avisa a página para mostrar "Com nota fiscal nº X" junto do botão. */
  onChange?: (nota: NotaResumo | null) => void;
}) {
  const [carregando, setCarregando] = useState(true);
  const [nota, setNota] = useState<NotaResumo | null>(null);
  const [travada, setTravada] = useState(false);
  const [ieConfigurada, setIeConfigurada] = useState(false);
  const [chave, setChave] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, setPendente] = useState<{ corpo: { xml?: string; chave?: string }; avisos: string[] } | null>(null);
  const inputArquivo = useRef<HTMLInputElement>(null);

  const aplicar = useCallback(
    (n: NotaResumo | null, t: boolean) => {
      setNota(n);
      setTravada(t);
      onChange?.(n);
    },
    [onChange]
  );

  useEffect(() => {
    let cancelado = false;
    fetch(`/api/admin/orders/${orderId}/invoice`, { cache: "no-store" })
      .then((r) => r.json().then((d) => ({ ok: r.ok, d })))
      .then(({ ok, d }) => {
        if (cancelado) return;
        if (!ok) setErro(d.error ?? "Não foi possível carregar a nota fiscal.");
        else {
          aplicar(d.nota ?? null, !!d.travada);
          setIeConfigurada(!!d.ieConfigurada);
        }
      })
      .catch(() => !cancelado && setErro("Erro de rede ao carregar a nota fiscal."))
      .finally(() => !cancelado && setCarregando(false));
    return () => {
      cancelado = true;
    };
  }, [orderId, aplicar]);

  async function enviar(corpo: { xml?: string; chave?: string }, confirmar = false) {
    setEnviando(true);
    setErro(null);
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/invoice`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...corpo, confirmar }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErro(d.error ?? "Não foi possível anexar a nota fiscal.");
        return;
      }
      if (d.precisaConfirmar) {
        setPendente({ corpo, avisos: d.avisos ?? [] });
        return;
      }
      setPendente(null);
      setChave("");
      aplicar(d.nota ?? null, !!d.travada);
    } catch {
      setErro("Erro de rede. Tente novamente.");
    } finally {
      setEnviando(false);
      if (inputArquivo.current) inputArquivo.current.value = "";
    }
  }

  async function aoEscolherArquivo(e: React.ChangeEvent<HTMLInputElement>) {
    const arquivo = e.target.files?.[0];
    if (!arquivo) return;
    if (arquivo.size > XML_MAX) {
      setErro("O arquivo passa de 1 MB. Envie só o XML da NF-e.");
      e.target.value = "";
      return;
    }
    const xml = await arquivo.text();
    await enviar({ xml });
  }

  async function remover() {
    if (!confirm("Remover a nota fiscal deste pedido? A etiqueta passará a usar declaração de conteúdo.")) return;
    setEnviando(true);
    setErro(null);
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/invoice`, { method: "DELETE" });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) setErro(d.error ?? "Não foi possível remover a nota fiscal.");
      else aplicar(null, false);
    } catch {
      setErro("Erro de rede. Tente novamente.");
    } finally {
      setEnviando(false);
    }
  }

  if (carregando) {
    return <p className="text-xs text-gray-400 flex items-center gap-2"><Loader2 size={12} className="animate-spin" /> Carregando nota fiscal…</p>;
  }

  return (
    <div className="space-y-3">
      {nota ? (
        <div className="rounded border border-gray-200 bg-gray-50 p-3 text-sm space-y-1.5">
          <p className="flex items-center gap-1.5 font-medium text-kc-dark">
            <FileText size={14} /> NF-e nº {nota.numero ?? "—"} · série {nota.serie ?? "—"}
          </p>
          {nota.emitidaEm && (
            <p className="text-xs text-gray-600">Emitida em {new Date(nota.emitidaEm).toLocaleDateString("pt-BR")}</p>
          )}
          {nota.valor != null && <p className="text-xs text-gray-600">Valor da nota: {formatCurrency(nota.valor)}</p>}
          <p className="text-[11px] text-gray-500 font-mono break-all">{formatarChave(nota.chave)}</p>
          {!nota.temXml && <p className="text-[11px] text-gray-500">Anexada pela chave (sem XML): sem DANFE simplificado aqui.</p>}
          {nota.temXml && (
            <a
              href={`/admin/danfe/${orderId}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 min-h-[44px] text-xs text-[#A0622A] hover:underline"
            >
              <Printer size={13} /> Imprimir DANFE simplificado
            </a>
          )}
          {travada ? (
            <p className="text-[11px] text-gray-500 pt-1">Etiqueta já paga ou gerada: a nota não pode ser trocada nem removida.</p>
          ) : (
            <button
              type="button"
              onClick={remover}
              disabled={enviando}
              className="mt-1 inline-flex items-center gap-1.5 min-h-[44px] text-xs text-red-600 hover:underline disabled:opacity-50"
            >
              <Trash2 size={13} /> Remover nota
            </button>
          )}
        </div>
      ) : (
        <>
          <input
            ref={inputArquivo}
            type="file"
            accept=".xml,text/xml,application/xml"
            onChange={aoEscolherArquivo}
            className="sr-only"
            id={`xml-nfe-${orderId}`}
            disabled={enviando}
          />
          <label
            htmlFor={`xml-nfe-${orderId}`}
            className={`flex items-center justify-center gap-2 w-full min-h-[44px] rounded border border-dashed border-[#A0622A] text-[#A0622A] text-sm cursor-pointer hover:bg-[#A0622A]/5 ${enviando ? "opacity-50 pointer-events-none" : ""}`}
          >
            {enviando ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
            Anexar XML da NF-e
          </label>

          <div className="flex items-center gap-2 text-[11px] text-gray-400">
            <span className="h-px flex-1 bg-gray-200" /> ou digite a chave <span className="h-px flex-1 bg-gray-200" />
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              inputMode="numeric"
              value={chave}
              onChange={(e) => setChave(e.target.value.replace(/[^\d\s]/g, ""))}
              placeholder="Chave (44 dígitos)"
              className="flex-1 min-w-0 border border-gray-200 rounded px-3 py-2 text-sm font-mono focus:outline-none focus:border-kc"
            />
            <button
              type="button"
              onClick={() => enviar({ chave })}
              disabled={enviando || chave.replace(/\D/g, "").length !== 44}
              className="shrink-0 min-h-[44px] px-3 rounded bg-kc-dark text-white text-xs disabled:opacity-40"
            >
              Usar chave
            </button>
          </div>
          {!ieConfigurada && (
            <p className="text-[11px] text-gray-500">
              Pela chave, sem o XML, a inscrição estadual da loja precisa estar configurada (MELHORENVIO_IE).
            </p>
          )}
        </>
      )}

      {pendente && (
        <div className="rounded border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 space-y-2" role="alert">
          <p className="flex items-center gap-1.5 font-medium"><AlertTriangle size={14} /> Confira antes de anexar:</p>
          <ul className="list-disc pl-4 space-y-1">
            {pendente.avisos.map((a) => <li key={a}>{a}</li>)}
          </ul>
          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={() => enviar(pendente.corpo, true)}
              disabled={enviando}
              className="min-h-[44px] px-3 rounded bg-amber-700 text-white disabled:opacity-50"
            >
              Anexar mesmo assim
            </button>
            <button type="button" onClick={() => setPendente(null)} className="min-h-[44px] px-3 rounded border border-amber-300">
              Cancelar
            </button>
          </div>
        </div>
      )}

      {erro && <p className="text-xs text-red-600 leading-snug" role="alert">{erro}</p>}
    </div>
  );
}
