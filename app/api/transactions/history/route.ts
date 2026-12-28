import { NextRequest, NextResponse } from "next/server";
import { apiErrorResponse, authenticateRequest } from "@/lib/auth";
import { listTransactions } from "@/lib/repository";
import { isValidDate, isValidMonth } from "@/lib/validation";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const { userId } = authenticateRequest(request);
    const requestedLimit = Number(request.nextUrl.searchParams.get("limit") || 50);
    const limit = Number.isFinite(requestedLimit)
      ? Math.min(100, Math.max(1, Math.trunc(requestedLimit)))
      : 50;
    const month = request.nextUrl.searchParams.get("month") || "";
    const beforeDate = request.nextUrl.searchParams.get("beforeDate");
    const beforeId = Number(request.nextUrl.searchParams.get("beforeId"));
    if (
      !isValidMonth(month)
      || Boolean(beforeDate) !== request.nextUrl.searchParams.has("beforeId")
      || (beforeDate && !isValidDate(beforeDate))
      || (request.nextUrl.searchParams.has("beforeId") && (!Number.isSafeInteger(beforeId) || beforeId <= 0))
    ) {
      return NextResponse.json({ error: "Invalid history query." }, { status: 400 });
    }
    const result = await listTransactions(userId, {
      month,
      limit,
      beforeDate: beforeDate || null,
      beforeId: beforeDate ? beforeId : null
    });
    return NextResponse.json(result);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
