"use client";

// Visualização em tela cheia da galeria do produto (yet-another-react-lightbox
// + plugins Zoom e Counter). Este arquivo é carregado SÓ quando a cliente abre
// a tela cheia (next/dynamic em product-gallery.tsx), para não pesar a página.
//
// - Pinça e toque duplo ampliam; novo toque duplo volta ao normal.
// - Com zoom, arrastar move a imagem; sem zoom, deslizar troca de foto.
// - Fecha pelo X, deslizando para baixo, Esc, toque no fundo e botão voltar.
// - Botão voltar: tratado em product-gallery.tsx (histórico do navegador).
// - Foco preso dentro da tela cheia: a biblioteca marca o resto da página como
//   "inert". A devolução do foco ao fechar é feita em product-gallery.tsx.

import { useEffect, useMemo, useState } from "react";
import Lightbox from "yet-another-react-lightbox";
import Zoom from "yet-another-react-lightbox/plugins/zoom";
import Counter from "yet-another-react-lightbox/plugins/counter";
import "yet-another-react-lightbox/styles.css";
import "yet-another-react-lightbox/plugins/counter.css";
import { lightboxImageUrl } from "@/lib/gallery-image";

const LABELS = {
  Close: "Fechar",
  Next: "Próxima foto",
  Previous: "Foto anterior",
  "Zoom in": "Ampliar",
  "Zoom out": "Reduzir",
  Lightbox: "Fotos do produto em tela cheia",
  "Photo gallery": "Galeria de fotos",
  Carousel: "carrossel",
  Slide: "foto",
  "{index} of {total}": "{index} de {total}",
};

interface Props {
  open: boolean;
  images: string[];
  alt: string;
  index: number;
  onClose: () => void;
  /** Foto exibida mudou dentro da tela cheia (para sincronizar o carrossel). */
  onIndexChange: (index: number) => void;
}

export default function GalleryLightbox({ open, images, alt, index, onClose, onIndexChange }: Props) {
  // Em telas de toque as setas laterais ficam sobre a foto e "roubam" o início
  // da pinça perto das bordas; lá a troca de foto é pelo deslize. No desktop
  // (mouse) as setas continuam, junto com as setas do teclado.
  const [touchOnly, setTouchOnly] = useState(false);
  useEffect(() => {
    setTouchOnly(window.matchMedia("(hover: none) and (pointer: coarse)").matches);
  }, []);
  const hideArrows = images.length <= 1 || touchOnly;

  // Foco preso: a biblioteca já torna o resto da página "inert", mas o Tab
  // ainda passava pelo <body> entre o último e o primeiro botão. Aqui ele
  // circula só entre os botões da tela cheia.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const portal = document.querySelector<HTMLElement>(".yarl__portal");
      if (!portal) return;
      const focusables = Array.from(portal.querySelectorAll<HTMLElement>("button:not([disabled])"));
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement as HTMLElement | null;
      const inside = !!active && portal.contains(active) && active !== portal.firstElementChild;
      if (e.shiftKey && (!inside || active === first)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (!inside || active === last)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [open]);

  const slides = useMemo(
    () => images.map((src, i) => ({ src: lightboxImageUrl(src), alt: `${alt} — foto ${i + 1}` })),
    [images, alt]
  );

  return (
    <Lightbox
      open={open}
      close={onClose}
      index={index}
      slides={slides}
      plugins={[Zoom, Counter]}
      labels={LABELS}
      carousel={{ finite: images.length <= 1, preload: 1, padding: 0 }}
      controller={{ closeOnPullDown: true, closeOnBackdropClick: true }}
      zoom={{
        // Toque/clique duplo: vai direto ao zoom máximo no ponto tocado; o
        // seguinte volta ao tamanho original.
        doubleClickMaxStops: 1,
        // Zoom máximo = largura da foto × fator ÷ largura exibida. Com a foto de
        // 2000px (lib/gallery-image.ts): ~4× num celular de 375px (fator 0,75)
        // e ~3× no desktop, onde a foto aparece maior (fator 1).
        maxZoomPixelRatio: touchOnly ? 0.75 : 1,
        // Pinça proporcional ao afastamento dos dedos (mais natural).
        pinchZoomV4: true,
        scrollToZoom: true,
      }}
      counter={{ separator: "/", container: { style: { top: 0, left: 0, bottom: "unset", right: "unset" } } }}
      render={{
        buttonPrev: hideArrows ? () => null : undefined,
        buttonNext: hideArrows ? () => null : undefined,
      }}
      on={{
        view: ({ index: i }) => onIndexChange(i),
      }}
      styles={{ container: { backgroundColor: "rgba(15, 10, 8, 0.96)" } }}
    />
  );
}
