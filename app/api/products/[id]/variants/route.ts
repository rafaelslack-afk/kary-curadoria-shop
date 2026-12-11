import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import type { ProductVariantInsert, ProductVariantUpdate } from "@/types/database";
import { STOCK_BUFFER } from "@/lib/constants";

// GET /api/products/[id]/variants — List variants for a product
export const runtime = "nodejs";

export async function GET(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const supabase = createAdminClient();

  const { data, error } = await supabase
    .from("product_variants")
    .select("*")
    .eq("product_id", params.id)
    .order("sku", { ascending: true });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  // ?raw=1 → retorna valores brutos do banco (uso exclusivo do admin).
  // Sem o parâmetro, aplica o buffer de segurança (uso da loja pública).
  const raw = request.nextUrl.searchParams.get("raw") === "1";
  if (raw) {
    return NextResponse.json(data ?? []);
  }

  // Aplica buffer: cliente vê stock_qty - STOCK_BUFFER (mín. 0)
  type VariantType = { stock_qty: number; [key: string]: unknown };
  const buffered = (data ?? [] as VariantType[]).map((v) => ({
    ...v,
    stock_qty: Math.max(0, (v as VariantType).stock_qty - STOCK_BUFFER),
  }));

  return NextResponse.json(buffered);
}

// POST /api/products/[id]/variants — Add a variant to a product
export async function POST(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const unauthorized = await requireAdmin();
  if (unauthorized) return unauthorized;

  const supabase = createAdminClient();

  try {
    const body: Omit<ProductVariantInsert, "product_id"> = await request.json();

    if (!body.size || !body.sku) {
      return NextResponse.json(
        { error: "Tamanho e SKU sao obrigatorios." },
        { status: 400 }
      );
    }

    const { data, error } = await supabase
      .from("product_variants")
      .insert({
        product_id: params.id,
        size: body.size,
        color: (body as { color?: string | null }).color ?? null,
        sku: body.sku,
        stock_qty: body.stock_qty ?? 0,
        stock_min: body.stock_min ?? 3,
        active: body.active ?? true,
      })
      .select()
      .single();

    if (error) {
      if (error.code === "23505") {
        const isColorSize = error.message.includes("color") && error.message.includes("size");
        const msg = isColorSize
          ? `Já existe uma variante com a cor "${body.color ?? ""}" no tamanho "${body.size}".`
          : `Já existe uma variante com o SKU ${body.sku}.`;
        return NextResponse.json({ error: msg }, { status: 409 });
      }
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json(data, { status: 201 });
  } catch {
    return NextResponse.json(
      { error: "Dados invalidos." },
      { status: 400 }
    );
  }
}

// PUT /api/products/[id]/variants — Update a variant (variant_id in body)
export async function PUT(request: NextRequest) {
  const unauthorized = await requireAdmin();
  if (unauthorized) return unauthorized;

  const supabase = createAdminClient();

  try {
    const body: ProductVariantUpdate & { variant_id: string } =
      await request.json();

    if (!body.variant_id) {
      return NextResponse.json(
        { error: "variant_id e obrigatorio." },
        { status: 400 }
      );
    }

    const { variant_id, ...updateData } = body;

    const { data, error } = await supabase
      .from("product_variants")
      .update(updateData)
      .eq("id", variant_id)
      .select()
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json(data);
  } catch {
    return NextResponse.json(
      { error: "Dados invalidos." },
      { status: 400 }
    );
  }
}

// DELETE /api/products/[id]/variants — Delete a variant (variant_id in body)
export async function DELETE(request: NextRequest) {
  const unauthorized = await requireAdmin();
  if (unauthorized) return unauthorized;

  const supabase = createAdminClient();

  try {
    const { variant_id } = await request.json();

    if (!variant_id) {
      return NextResponse.json(
        { error: "variant_id e obrigatorio." },
        { status: 400 }
      );
    }

    // Check if variant has orders
    const { count } = await supabase
      .from("order_items")
      .select("id", { count: "exact", head: true })
      .eq("variant_id", variant_id);

    if (count && count > 0) {
      return NextResponse.json(
        { error: "Esta variacao possui pedidos vinculados." },
        { status: 409 }
      );
    }

    const { error } = await supabase
      .from("product_variants")
      .delete()
      .eq("id", variant_id);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ message: "Variacao excluida com sucesso." });
  } catch {
    return NextResponse.json(
      { error: "Dados invalidos." },
      { status: 400 }
    );
  }
}
