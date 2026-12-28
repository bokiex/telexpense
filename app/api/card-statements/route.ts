import { NextRequest, NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth";
import { reconcileStatementPayments, parseStatementSnapshot, type CardPayment, type PaymentBaseline } from "@/lib/card-statements";
import { query } from "@/lib/db";

export const runtime = "nodejs";

type StatementRow = {
  id: number;
  capture_order: number;
  account_id: number;
  closing_date: string;
  due_date: string;
  original_amount_cents: number;
  remaining_amount_cents: number;
  payment_baseline: PaymentBaseline[] | null;
};

type StatementInputs = {
  statements: StatementRow[];
  payments: CardPayment[];
};

// Snapshot status is deliberately independent of the dashboard's reporting month.
export async function GET(request: NextRequest) {
  let userId: number;
  try {
    ({ userId } = authenticateRequest(request));
  } catch {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }
  try {
    const { rows: resultRows } = await query<{ data: StatementInputs | null }>(
      `select public.read_card_statement_inputs($1) as data`,
      [userId]
    );
    const data = resultRows[0]?.data;
    if (!data) return NextResponse.json({ error: "Could not load statements." }, { status: 500 });
    const rows: StatementRow[] = data.statements;
    // Existing installations did not record this information; guessing would
    // silently treat edited or deleted historical payments as snapshot history.
    const legacy = rows.filter((row) => row.payment_baseline === null);
    const affected = new Set(legacy.map((row) => row.account_id));
    const usable = rows.filter((row) => !affected.has(row.account_id));
    const snapshots = usable.map((row) => ({
      id: row.id,
      captureOrder: row.capture_order,
      accountId: row.account_id,
      closingDate: row.closing_date,
      originalAmountCents: row.original_amount_cents,
      remainingAmountCents: row.remaining_amount_cents,
      baseline: row.payment_baseline ?? []
    }));
    const { remainingById } = reconcileStatementPayments(snapshots, data.payments as CardPayment[]);
    return NextResponse.json({
      statements: usable.map((row) => ({
        id: row.id,
        accountId: row.account_id,
        closingDate: row.closing_date,
        dueDate: row.due_date,
        originalAmountCents: row.original_amount_cents,
        remainingAmountCents: remainingById[row.id]
      })),
      ...(legacy.length
        ? {
            legacyAccounts: [...affected].map((accountId) => ({
              accountId,
              closingDates: legacy.filter((row) => row.account_id === accountId).map((row) => row.closing_date)
            }))
          }
        : {})
    });
  } catch {
    return NextResponse.json({ error: "Could not load statements." }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  let userId: number;
  try {
    ({ userId } = authenticateRequest(request));
  } catch {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const input = parseStatementSnapshot(body);
  if (!input) return NextResponse.json({ error: "Invalid statement snapshot." }, { status: 400 });
  const replaceLegacy = typeof body === "object" && body !== null && "replaceLegacy" in body && body.replaceLegacy === true;
  const fnName = replaceLegacy ? "rebaseline_legacy_card_statement" : "create_card_statement_snapshot";
  try {
    const { rows } = await query<{ id: string | number | null }>(
      `select public.${fnName}($1, $2, $3::date, $4::date, $5, $6) as id`,
      [userId, input.accountId, input.closingDate, input.dueDate, input.originalAmountCents, input.remainingAmountCents]
    );
    const id = rows[0]?.id;
    if (id === null || id === undefined) {
      return NextResponse.json({ error: replaceLegacy ? "Legacy statement not found." : "Card not found." }, { status: 404 });
    }
    return NextResponse.json({ ok: true, id: Number(id) }, { status: 201 });
  } catch (error) {
    if ((error as { code?: string })?.code === "23505") {
      return NextResponse.json({ error: "A statement already exists for this closing date." }, { status: 409 });
    }
    return NextResponse.json({ error: "Could not save statement." }, { status: 500 });
  }
}
