"use client";

// Faixa fina no topo da loja de varejo: "← Voltar ao catálogo atacado".
//
// Só aparece para quem chegou aqui por um link do catálogo de atacado nesta
// aba (marca no sessionStorage, ver lib/navegacao-origem.ts). Quem entra
// direto no varejo não vê nada, e o HTML do servidor não cita o atacado: ele
// só leva uma reserva de altura vazia (ver SCRIPT_RESERVA_FAIXA).
//
// Sem salto de layout:
// - carregamento completo: o script inline do layout (SCRIPT_RESERVA_FAIXA,
//   logo depois da reserva) marca a reserva antes da primeira pintura e a reserva (mesma altura da faixa) já aparece; o React
//   depois preenche a faixa no mesmo espaço;
// - navegação dentro do site: useSyncExternalStore lê a marca já na primeira
//   renderização do cliente, então a faixa nasce no lugar.
//
// Não aparece em /checkout/** nem em /retomar/** (o /admin tem layout próprio).

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { trackEvent } from "@/lib/analytics";
import { marcarRestauracao } from "@/lib/atacado/navegacao";
import { lerOrigem, limparOrigem, pecasPedidoB2B } from "@/lib/navegacao-origem";

const ALTURA = "h-10"; // reserva e faixa com a mesma altura (40px)

function rotaExcluida(pathname: string | null): boolean {
  return !!pathname && /^\/(checkout|retomar)(\/|$)/.test(pathname);
}

const SSR = "ssr";

function lerSnapshot(): string {
  const url = lerOrigem();
  return url ? `${pecasPedidoB2B()}|${url}` : "";
}

function assinar(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener("pageshow", onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener("pageshow", onChange);
  };
}

export function FaixaRetorno() {
  const pathname = usePathname();
  const snap = useSyncExternalStore(assinar, lerSnapshot, () => SSR);

  if (rotaExcluida(pathname)) return null;

  if (snap === SSR) {
    // Reserva de altura: só aparece se o script inline logo depois dela marcar
    // o atributo (carga completa com a marca). suppressHydrationWarning: o
    // atributo é posto pelo script antes da hidratação, de propósito.
    return (
      <div
        aria-hidden
        data-reserva-faixa=""
        suppressHydrationWarning
        className={`hidden ${ALTURA} bg-kc-dark data-[kvo-retorno]:block`}
      />
    );
  }
  if (!snap) return null;

  const sep = snap.indexOf("|");
  const pecas = Number(snap.slice(0, sep)) || 0;
  const url = snap.slice(sep + 1);

  return (
    <div className={`${ALTURA} bg-kc-dark text-kc-cream`}>
      <Link
        href={url}
        prefetch={false}
        onClick={() => {
          trackEvent("varejo_para_atacado", {});
          marcarRestauracao(); // o catálogo reabre na mesma rolagem
          limparOrigem();
        }}
        className="flex h-full items-center justify-center gap-1.5 px-4 text-xs tracking-wide hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-kc-cream"
      >
        <span aria-hidden>←</span>
        <span>Voltar ao catálogo atacado</span>
        {pecas > 0 && (
          <span className="text-kc-cream/80">
            · seu pedido tem {pecas} {pecas === 1 ? "peça" : "peças"}
          </span>
        )}
      </Link>
    </div>
  );
}
