"use client";

// Galeria de fotos da página do produto.
//
// Celular: carrossel com deslize horizontal (scroll-snap nativo, sem
// biblioteca), uma foto por vez, contador "2/4" e pontinhos. Um toque abre a
// tela cheia na mesma foto. Não há mais zoom por toque em área da foto.
//
// Desktop: layout de sempre (miniaturas verticais + foto principal com zoom ao
// passar o mouse); clique na foto abre a mesma tela cheia.
//
// Tela cheia (yet-another-react-lightbox): carregada sob demanda com
// next/dynamic na primeira abertura — não entra no carregamento da página.
// Mostra o mesmo conjunto de fotos do carrossel (inclusive o da cor escolhida).

import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Image from "next/image";
import { ZoomIn } from "lucide-react";

const HISTORY_KEY = "kvoGaleria";

const GalleryLightbox = dynamic(() => import("@/components/loja/gallery-lightbox"), { ssr: false });

// ── Foto principal do desktop: zoom ao passar o mouse, clique abre tela cheia ──

function ZoomableImage({
  src,
  alt,
  objectFit = "cover",
  onOpen,
}: {
  src: string;
  alt: string;
  objectFit?: "cover" | "contain";
  onOpen: () => void;
}) {
  const [transform, setTransform] = useState("scale(1)");
  const [isZoomed, setIsZoomed] = useState(false);
  const [transition, setTransition] = useState("transform 0.3s ease-out");

  const handleMouseEnter = useCallback(() => {
    setTransition("transform 0.15s ease-out");
    setIsZoomed(true);
  }, []);

  const handleMouseMove = useCallback((e: React.MouseEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    const tx = (50 - x) * 0.7;
    const ty = (50 - y) * 0.7;
    setTransform(`scale(2.2) translate(${tx}%, ${ty}%)`);
  }, []);

  const handleMouseLeave = useCallback(() => {
    setTransition("transform 0.35s ease-out");
    setTransform("scale(1)");
    setIsZoomed(false);
  }, []);

  return (
    <button
      type="button"
      aria-label="Ampliar foto em tela cheia"
      className="relative block w-full h-full overflow-hidden"
      style={{ cursor: "zoom-in" }}
      onMouseEnter={handleMouseEnter}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      onClick={onOpen}
    >
      <Image
        src={src}
        alt={alt}
        fill
        sizes="(max-width: 768px) 100vw, 50vw"
        className={`${objectFit === "contain" ? "object-contain" : "object-cover"} will-change-transform`}
        style={{ transform, transition }}
        priority
      />
      {!isZoomed && (
        <span className="absolute bottom-3 right-3 flex items-center gap-1.5 bg-black/40 text-white text-[10px] tracking-wide px-2.5 py-1.5 rounded-full pointer-events-none select-none backdrop-blur-sm">
          <ZoomIn size={11} />
          Clique para ampliar
        </span>
      )}
    </button>
  );
}

interface Props {
  images: string[];
  alt: string;
  /** Foto selecionada (compartilhada com as miniaturas do desktop). */
  selectedIndex: number;
  onSelect: (index: number) => void;
  /** Selos sobre a foto (Novo, % OFF...), renderizados pela página. */
  badges?: React.ReactNode;
  /** Exibido quando o produto não tem fotos. */
  placeholder: React.ReactNode;
}

export function ProductGallery({ images, alt, selectedIndex, onSelect, badges, placeholder }: Props) {
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState(0);
  const [lightboxLoaded, setLightboxLoaded] = useState(false);
  const [interacted, setInteracted] = useState(false);
  const trackRef = useRef<HTMLDivElement>(null);
  const savedScrollRestoration = useRef<ScrollRestoration | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const openerInTrackRef = useRef(false);
  const selectedRef = useRef(selectedIndex);
  selectedRef.current = selectedIndex;
  const total = images.length;
  const current = Math.min(selectedIndex, Math.max(0, total - 1));

  // Leva o carrossel do celular até a foto i (sem mexer na rolagem vertical).
  const scrollTrackTo = useCallback((i: number, smooth: boolean) => {
    const el = trackRef.current;
    if (!el || el.clientWidth === 0) return;
    el.scrollTo({ left: i * el.clientWidth, behavior: smooth ? "smooth" : "auto" });
  }, []);

  // Botão voltar do celular/navegador: abrir empilha UMA entrada no histórico
  // (mesma URL, no próprio toque — não em efeito, que o React pode repetir).
  // O "voltar" dispara popstate e só fecha a tela cheia: a cliente continua na
  // página do produto, na mesma posição. Fechar pelo X/Esc/deslize desfaz a
  // entrada, para o "voltar" seguinte sair da página normalmente.
  const openLightbox = useCallback((i: number) => {
    // Foco: tira o foco do botão que abriu, para a biblioteca não devolvê-lo
    // sem preventScroll ao fechar (isso rolava o carrossel de volta para a
    // foto tocada). A devolução é feita em restoreAfterClose().
    const opener = document.activeElement as HTMLElement | null;
    openerInTrackRef.current = !!(opener && trackRef.current?.contains(opener));
    openerRef.current = opener;
    opener?.blur?.();
    setInteracted(true);
    setLightboxIndex(i);
    setLightboxLoaded(true);
    setLightboxOpen(true);
    if (!window.history.state?.[HISTORY_KEY]) {
      // Sem isso, ao "voltar" o navegador restaura a rolagem do momento da
      // abertura — inclusive a do carrossel, que voltaria para a foto antiga.
      // A página não navega, então a posição vertical se mantém sozinha.
      if (savedScrollRestoration.current === null) {
        savedScrollRestoration.current = window.history.scrollRestoration;
      }
      window.history.scrollRestoration = "manual";
      window.history.pushState({ ...(window.history.state ?? {}), [HISTORY_KEY]: true }, "");
    }
  }, []);

  // Depois da animação de saída: carrossel na foto vista por último e foco
  // devolvido (no celular, ao botão dessa foto), sem rolar a página.
  const restoreAfterClose = useCallback(() => {
    setTimeout(() => {
      const i = selectedRef.current;
      scrollTrackTo(i, false);
      const target = openerInTrackRef.current
        ? trackRef.current?.querySelectorAll<HTMLElement>("button")[i]
        : openerRef.current;
      target?.focus?.({ preventScroll: true });
      openerRef.current = null;
    }, 320);
  }, [scrollTrackTo]);

  const closeLightbox = useCallback(() => {
    setLightboxOpen(false);
    restoreAfterClose();
    if (window.history.state?.[HISTORY_KEY]) window.history.back();
  }, [restoreAfterClose]);

  useEffect(() => {
    const onPop = () => {
      if (window.history.state?.[HISTORY_KEY]) return;
      setLightboxOpen((wasOpen) => {
        if (wasOpen) restoreAfterClose();
        return false;
      });
      // Devolve a restauração de rolagem ao padrão depois do "voltar".
      const prev = savedScrollRestoration.current;
      savedScrollRestoration.current = null;
      if (prev) setTimeout(() => { window.history.scrollRestoration = prev; }, 0);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [restoreAfterClose]);

  // Troca de cor (novo conjunto de fotos): volta o carrossel para a primeira.
  // Depende do CONTEÚDO da lista, não da referência do array, para não
  // rebobinar o carrossel quando o pai recria a mesma lista ao renderizar.
  const imagesKey = images.join("|");
  useEffect(() => {
    scrollTrackTo(0, false);
  }, [imagesKey, scrollTrackTo]);

  // Foto vista por último na tela cheia: o carrossel acompanha.
  const handleLightboxIndex = useCallback(
    (i: number) => {
      setLightboxIndex(i);
      if (i !== selectedIndex) {
        onSelect(i);
        scrollTrackTo(i, false);
      }
    },
    [onSelect, scrollTrackTo, selectedIndex]
  );

  const handleTrackScroll = useCallback(() => {
    const el = trackRef.current;
    if (!el || el.clientWidth === 0) return;
    const i = Math.round(el.scrollLeft / el.clientWidth);
    if (i !== selectedIndex && i >= 0 && i < total) {
      setInteracted(true);
      onSelect(i);
    }
  }, [onSelect, selectedIndex, total]);

  return (
    <>
      {/* ── Celular: carrossel com deslize ── */}
      <div className="md:hidden">
        <div className="relative w-full aspect-[3/4] bg-kc-cream overflow-hidden">
          {total > 0 ? (
            <div
              ref={trackRef}
              onScroll={handleTrackScroll}
              className="flex h-full w-full overflow-x-auto snap-x snap-mandatory overscroll-x-contain [&::-webkit-scrollbar]:hidden"
              style={{ scrollbarWidth: "none" }}
              aria-roledescription="carrossel"
              aria-label="Fotos do produto"
            >
              {images.map((src, i) => (
                <button
                  key={`${src}-${i}`}
                  type="button"
                  onClick={() => openLightbox(i)}
                  aria-label={`Ampliar foto ${i + 1} de ${total}`}
                  className="relative h-full w-full shrink-0 snap-center snap-always"
                >
                  <Image
                    src={src}
                    alt={`${alt} — foto ${i + 1}`}
                    fill
                    sizes="100vw"
                    className="object-cover"
                    priority={i === 0}
                    loading={i === 0 ? undefined : "lazy"}
                    draggable={false}
                  />
                </button>
              ))}
            </div>
          ) : (
            placeholder
          )}
          {badges}

          {total > 1 && (
            <span
              className="absolute top-3 right-3 bg-black/45 text-white text-[11px] tracking-wide px-2.5 py-1 rounded-full pointer-events-none select-none backdrop-blur-sm"
              aria-live="polite"
            >
              {current + 1}/{total}
            </span>
          )}

          {total > 0 && !interacted && current === 0 && (
            <span className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-1.5 bg-black/40 text-white text-[11px] tracking-wide px-3 py-1.5 rounded-full pointer-events-none select-none backdrop-blur-sm whitespace-nowrap">
              <ZoomIn size={12} />
              Toque para ampliar
            </span>
          )}
        </div>

        {total > 1 && (
          <div className="flex justify-center gap-1 pt-2" aria-label="Escolher foto">
            {images.map((_, i) => (
              <button
                key={i}
                type="button"
                onClick={() => {
                  setInteracted(true);
                  onSelect(i);
                  scrollTrackTo(i, true);
                }}
                aria-label={`Ver foto ${i + 1} de ${total}`}
                aria-current={i === current ? "true" : undefined}
                className="flex h-6 w-6 items-center justify-center"
              >
                <span
                  className={`block rounded-full transition-all ${
                    i === current ? "h-2 w-2 bg-kc" : "h-1.5 w-1.5 bg-kc-line"
                  }`}
                />
              </button>
            ))}
          </div>
        )}
      </div>

      {/* ── Desktop: miniaturas verticais à esquerda + foto principal ── */}
      <div
        className="hidden md:flex gap-2 lg:gap-3"
        style={{ height: "calc(100vh - 160px)", maxHeight: "calc(100vh - 160px)" }}
      >
        {total > 1 && (
          <div
            className="flex flex-col gap-2 overflow-y-auto shrink-0 [&::-webkit-scrollbar]:hidden"
            style={{ scrollbarWidth: "none" }}
          >
            {images.map((src, i) => (
              <button
                key={i}
                type="button"
                onClick={() => onSelect(i)}
                aria-label={`Ver foto ${i + 1} de ${total}`}
                className={`relative shrink-0 w-14 h-[70px] lg:w-16 lg:h-20 bg-kc-cream overflow-hidden border transition-colors ${
                  current === i ? "border-kc" : "border-kc-line hover:border-kc-muted"
                }`}
              >
                <Image src={src} alt={`${alt} ${i + 1}`} fill sizes="64px" className="object-cover" />
              </button>
            ))}
          </div>
        )}

        <div className="relative flex-1 bg-kc-cream overflow-hidden">
          {total > 0 ? (
            <ZoomableImage
              src={images[current]}
              alt={alt}
              objectFit="contain"
              onOpen={() => openLightbox(current)}
            />
          ) : (
            placeholder
          )}
          {badges}
        </div>
      </div>

      {lightboxLoaded && total > 0 && (
        <GalleryLightbox
          open={lightboxOpen}
          images={images}
          alt={alt}
          index={lightboxIndex}
          onClose={closeLightbox}
          onIndexChange={handleLightboxIndex}
        />
      )}
    </>
  );
}
