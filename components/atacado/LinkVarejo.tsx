"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { trackEvent } from "@/lib/analytics";
import { hrefCatalogo, salvarCatalogo } from "@/lib/atacado/navegacao";
import { marcarOrigem } from "@/lib/navegacao-origem";

// Link do atacado para a loja de varejo (mesma aba). Ao clicar:
// - guarda a rolagem do catálogo, se a lojista está nele;
// - grava a marca "veio do atacado" com a última URL do catálogo (categoria e
//   busca), que a faixa de retorno do varejo usa para trazê-la de volta;
// - registra no GA4 "atacado_para_varejo" com o local do clique.
// Sem parâmetros utm: são links internos, e utm distorce a origem no GA4.
// Os carrinhos de atacado e de varejo não são tocados.
export function LinkVarejo({
  href,
  local,
  className,
  children,
  ...rest
}: {
  href: string;
  local: "seletor" | "produto" | "carrinho";
  className?: string;
  children: React.ReactNode;
} & Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, "href" | "onClick">) {
  const pathname = usePathname();

  return (
    <Link
      href={href}
      prefetch={false}
      className={className}
      onClick={() => {
        if (pathname === "/atacado") salvarCatalogo({ scrollY: window.scrollY });
        marcarOrigem(hrefCatalogo());
        trackEvent("atacado_para_varejo", { local });
      }}
      {...rest}
    >
      {children}
    </Link>
  );
}
