import { NextRequest, NextResponse } from "next/server";
import { apiErrorResponse, authenticateRequest } from "@/lib/auth";
import { budgetWarningText } from "@/lib/budget";
import { optionalEnv } from "@/lib/env";
import {
  addTransaction,
  currentMonth,
  ensureUncategorisedCategory,
  getBudgetStatus,
  getLastUsedAccountId,
  getStoredAccounts,
  getStoredCategories
} from "@/lib/repository";
import {
  formatShortcutSummary,
  parseShortcutPayload,
  resolveShortcutAccount,
  resolveShortcutCategory,
  type ShortcutTransactionRequest
} from "@/lib/shortcuts";
import { sendTelegramMessage, transactionKeyboard } from "@/lib/telegram";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const { userId } = authenticateRequest(request);
    const body = (await request.json()) as ShortcutTransactionRequest;
    const input = parseShortcutPayload(body);

    const [categories, accounts, lastUsedAccountId] = await Promise.all([
      getStoredCategories(userId),
      getStoredAccounts(userId),
      input.accountKey === null ? getLastUsedAccountId(userId) : null
    ]);

    const account = resolveShortcutAccount(input.accountHint, accounts, lastUsedAccountId, input.accountKey);
    const resolvedCategory = resolveShortcutCategory(input.categoryHint, input.subcategoryHint, categories);

    const usedUncategorisedFallback = !resolvedCategory.category;
    const category = resolvedCategory.category || (await ensureUncategorisedCategory(userId));
    const subcategoryId = resolvedCategory.category ? resolvedCategory.subcategoryId : null;
    const subcategoryName = resolvedCategory.category ? resolvedCategory.subcategoryName : null;

    const id = await addTransaction(
      userId,
      {
        kind: input.kind,
        category: category.sourceName,
        account: account.name,
        description: input.description,
        amountCents: input.amountCents
      },
      {
        categoryId: category.id,
        category: category.sourceName,
        subcategoryId,
        accountId: Number(account.id),
        account: account.name
      },
      input.occurredOn
    );

    const summary = formatShortcutSummary({
      amountCents: input.amountCents,
      description: input.description,
      categoryName: category.name,
      subcategoryName,
      accountName: account.name
    });

    if (input.notify && process.env.TELEGRAM_BOT_TOKEN) {
      try {
        const status = await getBudgetStatus(userId, currentMonth(), category.sourceName);
        const warning = budgetWarningText(status, Number(optionalEnv("BUDGET_WARNING_RATIO", "0.8")));
        const note = usedUncategorisedFallback ? "Categorise this later in the dashboard." : "";
        const message = [summary, note, warning].filter(Boolean).join("\n");
        await sendTelegramMessage(userId, message, transactionKeyboard(id));
      } catch (notifyError) {
        console.error("Shortcut Telegram notification failed", notifyError);
      }
    }

    return NextResponse.json({
      ok: true,
      id,
      kind: input.kind,
      amountCents: input.amountCents,
      description: input.description,
      category: category.sourceName,
      categoryName: category.name,
      subcategoryId,
      subcategoryName,
      accountId: Number(account.id),
      accountName: account.name,
      occurredOn: input.occurredOn,
      uncategorised: usedUncategorisedFallback,
      summary
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
