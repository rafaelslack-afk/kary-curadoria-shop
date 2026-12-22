import { Navbar } from "@/components/loja/navbar";
import { Footer } from "@/components/loja/footer";
import { WhatsAppFloat } from "@/components/loja/whatsapp-float";
import { FloatingCoupon } from "@/components/loja/floating-coupon";
import { ChatWidget } from "@/components/loja/ChatWidget";
import { FaixaRetorno } from "@/components/loja/faixa-retorno";
import { SCRIPT_RESERVA_FAIXA } from "@/lib/navegacao-origem";
import { PrelaunchHome } from "@/components/loja/prelaunch-home";
import { formatLaunchDatePtBr, isStorePrelaunchActive } from "@/lib/store-launch";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

interface NavLink {
  id: string;
  label: string;
  href: string;
}

const FALLBACK_LINKS: NavLink[] = [
  { id: "1", label: "Coleções", href: "/produtos" },
  { id: "2", label: "Linho", href: "/produtos?categoria=conjuntos-de-linho" },
  { id: "3", label: "Alfaiataria", href: "/produtos?categoria=alfaiataria-casual" },
  { id: "4", label: "Nossa Loja", href: "/#nossa-loja" },
];

async function getNavLinks(): Promise<NavLink[]> {
  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("nav_links")
      .select("id, label, href")
      .eq("active", true)
      .order("order_index", { ascending: true });

    if (error || !data || data.length === 0) return FALLBACK_LINKS;
    return data;
  } catch {
    return FALLBACK_LINKS;
  }
}

export default async function LojaLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Pré-lançamento: toda página da loja mostra a tela de lançamento (antes o
  // middleware redirecionava para "/"; ele agora só roda no /admin).
  if (isStorePrelaunchActive()) {
    return (
      <div className="min-h-screen">
        <PrelaunchHome launchLabel={formatLaunchDatePtBr()} />
      </div>
    );
  }

  const navLinks = await getNavLinks();

  return (
    <div className="flex flex-col min-h-screen">
      {/* Faixa de retorno (só para quem veio por link do outro catálogo nesta
          aba). O script, logo depois dela, reserva a altura antes da primeira
          pintura — precisa ficar imediatamente após <FaixaRetorno />. */}
      <FaixaRetorno />
      <script dangerouslySetInnerHTML={{ __html: SCRIPT_RESERVA_FAIXA }} />
      <Navbar navLinks={navLinks} />
      <main className="flex-1">{children}</main>
      <Footer />
      <WhatsAppFloat />
      <FloatingCoupon />
      <ChatWidget />
    </div>
  );
}
