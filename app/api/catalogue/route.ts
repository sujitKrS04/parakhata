/** Real catalogue (Phase 2A): products for the session shop only. */
import { NextResponse, type NextRequest } from "next/server";
import { query } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { getSessionShop } from "@/lib/session";
import type { CatalogueResponse, Product } from "@/lib/types";

interface ProductRow {
  id: string;
  name: string;
  pack_size: string;
  price_paise: number;
}

export async function GET(request: NextRequest) {
  const shopId = getSessionShop(request);
  if (shopId instanceof NextResponse) return shopId;

  try {
    const rows = await query<ProductRow>(
      "SELECT id, name, pack_size, price_paise FROM products WHERE shop_id = ? ORDER BY id",
      [shopId],
    );
    const body: CatalogueResponse = {
      products: rows.map((r) => ({
        id: r.id,
        name: r.name,
        packSize: r.pack_size,
        pricePaise: Number(r.price_paise),
      })) satisfies Product[],
    };
    return NextResponse.json(body);
  } catch (err) {
    console.error(
      `[catalogue] failed shop=${shopId}: ${err instanceof Error ? err.message : String(err)}`,
    );
    return errorResponse("server_error", "Could not load the catalogue", 500);
  }
}
