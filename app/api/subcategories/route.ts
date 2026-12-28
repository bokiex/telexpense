import { NextRequest, NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth";
import { query } from "@/lib/db";

export const runtime = "nodejs";

export async function DELETE(request: NextRequest) {
  let userId: number;
  try {
    ({ userId } = authenticateRequest(request));
  } catch {
    return NextResponse.json({ error: "Authentication failed." }, { status: 401 });
  }
  const raw = request.nextUrl.searchParams.get("id") || "";
  const id = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(id) || id <= 0) {
    return NextResponse.json({ error: "Invalid subcategory." }, { status: 400 });
  }
  try {
    const { rows } = await query<{ status: string | null }>(
      `select public.delete_unused_subcategory($1, $2) as status`,
      [userId, id]
    );
    const data = rows[0]?.status;
    if (data === "not_found") return NextResponse.json({ error: "Subcategory not found." }, { status: 404 });
    if (data === "in_use") {
      return NextResponse.json(
        { error: "This subcategory is in use by transactions, recurring rules, budgets, or pending selections. Remove those references first." },
        { status: 409 }
      );
    }
    if (data !== "deleted") return NextResponse.json({ error: "Could not delete subcategory." }, { status: 500 });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Could not delete subcategory." }, { status: 500 });
  }
}
