// Versão em alta resolução das fotos do produto, usada SÓ na visualização em
// tela cheia da galeria (components/loja/gallery-lightbox.tsx), para o zoom
// ter nitidez. O carrossel e as miniaturas continuam com o next/image.
//
// /storage/v1/object/public/products/x.png
//   → /storage/v1/render/image/public/products/x.png?width=2000&quality=80&format=webp
//
// Mesma técnica de lib/storage-image.ts (Image Transformations do Supabase,
// format=webp explícito). URLs fora do Storage público voltam intactas.
//
// NÃO importar nada de @/lib/supabase aqui — arquivo isomórfico.

export const LIGHTBOX_IMAGE_WIDTH = 2000;

const OBJECT_PATH = "/storage/v1/object/public/";
const RENDER_PATH = "/storage/v1/render/image/public/";

export function lightboxImageUrl(url: string): string {
  if (!url.includes(OBJECT_PATH)) return url;
  const [base] = url.split("?");
  return (
    base.replace(OBJECT_PATH, RENDER_PATH) +
    `?width=${LIGHTBOX_IMAGE_WIDTH}&quality=80&format=webp`
  );
}
