import { NextRequest, NextResponse } from "next/server";
import { apiErrorResponse, authenticateRequest } from "@/lib/auth";
import { getSummary, currentMonth, triggerDueRecurringTransactions } from "@/lib/repository";
import { isValidMonth } from "@/lib/validation";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const started = performance.now();
  try {
    const { userId } = authenticateRequest(request);
    const month = request.nextUrl.searchParams.get("month") || currentMonth();
    if (!isValidMonth(month)) return NextResponse.json({ error: "Month must be YYYY-MM." }, { status: 400 });
    await triggerDueRecurringTransactions(userId, month);
    const summary = await getSummary(userId, month);
    const response = NextResponse.json(summary);
    response.headers.set("Server-Timing", `summary;dur=${(performance.now() - started).toFixed(1)}`);
    return response;
  } catch (error) {
    return apiErrorResponse(error);
  }
}
