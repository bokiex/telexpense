import { NextRequest, NextResponse } from "next/server";
import { apiErrorResponse, authenticateRequest } from "@/lib/auth";
import { deleteTransfer, updateTransferFields } from "@/lib/repository";
import { isValidDate } from "@/lib/validation";

export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ transferGroupId: string }>;
};

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    const { userId } = authenticateRequest(request);
    const { transferGroupId } = await context.params;
    const body = await request.json();
    const fromAccountId = Number(body.fromAccountId);
    const toAccountId = Number(body.toAccountId);
    const description = String(body.description || "").trim();
    const amountCents = Number(body.amountCents);
    const occurredOn = String(body.occurredOn || "").trim();
    const savingsAllocation = body.savingsAllocation === true;

    if (!isValidTransferGroupId(transferGroupId)) return NextResponse.json({ error: "Transfer group is not valid." }, { status: 400 });
    if (!Number.isFinite(fromAccountId)) return NextResponse.json({ error: "From account is required." }, { status: 400 });
    if (!Number.isFinite(toAccountId)) return NextResponse.json({ error: "To account is required." }, { status: 400 });
    if (fromAccountId === toAccountId) return NextResponse.json({ error: "From and to accounts must be different." }, { status: 400 });
    if (!description) return NextResponse.json({ error: "Description is required." }, { status: 400 });
    if (!Number.isSafeInteger(amountCents) || amountCents <= 0) return NextResponse.json({ error: "Amount must be a positive integer number of cents." }, { status: 400 });
    if (!isValidDate(occurredOn)) return NextResponse.json({ error: "Date must be a valid YYYY-MM-DD date." }, { status: 400 });

    await updateTransferFields(userId, transferGroupId, {
      fromAccountId, toAccountId, description,
      amountCents, occurredOn, savingsAllocation
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  try {
    const { userId } = authenticateRequest(request);
    const { transferGroupId } = await context.params;
    if (!isValidTransferGroupId(transferGroupId)) {
      return NextResponse.json({ error: "Transfer group is not valid." }, { status: 400 });
    }
    await deleteTransfer(userId, transferGroupId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

function isValidTransferGroupId(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
