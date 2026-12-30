import { NextRequest, NextResponse } from "next/server";
import { apiErrorResponse, authenticateRequest } from "@/lib/auth";
import { deleteBudget, setBudget } from "@/lib/repository";
import { budgetAmountError, isValidMonth } from "@/lib/validation";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const { userId } = authenticateRequest(request);
    const body = await request.json();
    const category = String(body.category || "").trim().toLowerCase();
    const month = String(body.month || "").trim();
    const amountCents = Number(body.amountCents);
    const subcategoryId = body.subcategoryId === null || body.subcategoryId === undefined || body.subcategoryId === ""
      ? null
      : Number(body.subcategoryId);

    if (!category) return NextResponse.json({ error: "Category is required." }, { status: 400 });
    if (!isValidMonth(month)) return NextResponse.json({ error: "Month must be YYYY-MM." }, { status: 400 });
    const amountError = budgetAmountError(amountCents);
    if (amountError) return NextResponse.json({ error: amountError }, { status: 400 });
    if (subcategoryId !== null && (!Number.isSafeInteger(subcategoryId) || subcategoryId <= 0)) {
      return NextResponse.json({ error: "Subcategory is not valid." }, { status: 400 });
    }

    await setBudget(userId, category, month, amountCents, subcategoryId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const { userId } = authenticateRequest(request);
    const category = String(request.nextUrl.searchParams.get("category") || "").trim().toLowerCase();
    const month = String(request.nextUrl.searchParams.get("month") || "").trim();
    const subcategoryParam = request.nextUrl.searchParams.get("subcategoryId");
    const subcategoryId = subcategoryParam === null || subcategoryParam === "" ? null : Number(subcategoryParam);

    if (!category) return NextResponse.json({ error: "Category is required." }, { status: 400 });
    if (!isValidMonth(month)) return NextResponse.json({ error: "Month must be YYYY-MM." }, { status: 400 });
    if (subcategoryId !== null && (!Number.isSafeInteger(subcategoryId) || subcategoryId <= 0)) {
      return NextResponse.json({ error: "Subcategory is not valid." }, { status: 400 });
    }

    await deleteBudget(userId, category, month, subcategoryId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
