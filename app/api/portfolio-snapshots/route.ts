import { NextRequest, NextResponse } from "next/server";
import { apiErrorResponse, authenticateRequest } from "@/lib/auth";
import { upsertPortfolioSnapshot } from "@/lib/repository";
import { isValidMonth } from "@/lib/validation";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const { userId } = authenticateRequest(request);
    const body = await request.json();
    const accountId = Number(body.accountId);
    const month = String(body.month || "").trim();
    const portfolioValueCents = Number(body.portfolioValueCents);

    if (!Number.isSafeInteger(accountId) || accountId <= 0) return NextResponse.json({ error: "Account id is required." }, { status: 400 });
    if (!isValidMonth(month)) return NextResponse.json({ error: "Month must be YYYY-MM." }, { status: 400 });
    if (!Number.isSafeInteger(portfolioValueCents) || portfolioValueCents < 0) {
      return NextResponse.json({ error: "Portfolio value is not valid." }, { status: 400 });
    }

    await upsertPortfolioSnapshot(userId, {
      accountId,
      month,
      portfolioValueCents
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
