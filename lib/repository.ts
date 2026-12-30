import { query } from "@/lib/db";
import type { ParsedTransaction } from "@/lib/parser";
import { randomUUID } from "crypto";
import { normalizeIdentity, resolveIdentity } from "@/lib/identity";
import { loanMetrics, normalizeOpeningBalance } from "@/lib/finance";
import { groupedTransactionEditError } from "@/lib/transactionCategory";
import { isThemeBudgetCategory } from "@/lib/budgetThemes";
import { budgetAmountError, isValidMonth } from "@/lib/validation";

export type CategorySpend = {
  category: string;
  spentCents: number;
};

export type SubcategorySpend = {
  category: string;
  subcategoryId: number;
  spentCents: number;
};

export type Budget = {
  category: string;
  subcategoryId: number | null;
  budgetCents: number;
};

export type DailyPoint = {
  date: string;
  spentCents: number;
};

export type IncomeAllocation = {
  incomeCents: number;
  spentCents: number;
  savedCents: number;
  unallocatedCents: number;
};

export type TrendPoint = {
  periodStart: string;
  spentCents: number;
};

export type RecentTransaction = {
  id: number;
  kind: string;
  category: string | null;
  subcategoryId: number | null;
  accountId: number | null;
  transferGroupId: string | null;
  savingsAllocation: boolean;
  transferFromAccountId: number | null;
  transferToAccountId: number | null;
  recurringRuleId: number | null;
  description: string;
  amountCents: number;
  occurredOn: string;
};

export type BudgetHealth = {
  /** Backward-compatible alias for ordinary spending only. */
  spentCents: number;
  /** Non-transfer expense activity outside Savings categories. */
  ordinarySpentCents: number;
  /** Investment transactions and Savings-category expenses. */
  savingsAllocatedCents: number;
  /** Combined ordinary spend and savings allocation used for budget progress. */
  progressCents: number;
  /** Budget progress split by Needs, Wants, and Savings. */
  progressByGroup: Record<BudgetGroup, number>;
  budgetCents: number;
  remainingCents: number;
  budgetUsed: number;
  daysLeft: number;
  dailySafeCents: number;
  projectedSpendCents: number;
};

export type BudgetGroup = "Needs" | "Wants" | "Savings";
export type AccountType = "cash" | "bank" | "card" | "investment" | "loan" | "other";
export type RecurringRuleType = "subscription" | "account_transfer" | "investment_transfer" | "loan_payment";

export type StoredAccount = {
  id: number | null;
  accountKey: string;
  name: string;
  institution: string | null;
  accountType: AccountType;
  openingBalanceCents: number;
  balanceCents: number;
  color: string;
  icon: string;
  active: boolean;
};

export type PortfolioSnapshot = {
  accountId: number;
  month: string;
  portfolioValueCents: number;
  contributionCents: number;
  monthlyContributionCents: number;
  marketGainLossCents: number;
};

export type RecurringRule = {
  id: number;
  name: string;
  ruleType: RecurringRuleType;
  amountCents: number;
  category: string;
  categoryId: number | null;
  subcategoryId: number | null;
  fromAccountId: number;
  toAccountId: number | null;
  dayOfMonth: number;
  active: boolean;
};

export type LoanProgress = {
  accountId: number;
  name: string;
  openingBalanceCents: number;
  balanceCents: number;
  repaidCents: number;
  repaymentThisMonthCents: number;
  payoffProgress: number;
};

export type StoredSubcategory = {
  id: number;
  name: string;
};

export type StoredCategory = {
  id: number;
  sourceKey: string;
  sourceName: string;
  name: string;
  group: BudgetGroup;
  color: string;
  icon: string;
  active: boolean;
  subcategories: StoredSubcategory[];
};

export type ResolvedTransactionIdentity = {
  categoryId: number;
  category: string;
  subcategoryId: number | null;
  accountId: number;
  account: string;
};

export type PendingTransactionCapture = {
  token: string;
  kind: Extract<ParsedTransaction["kind"], "expense" | "income" | "investment">;
  description: string;
  amountCents: number;
  accountId: number | null;
  categoryId: number | null;
  subcategoryId: number | null;
  version: number;
};

type TransactionRow = {
  id: string | number;
  kind: string;
  category: string | null;
  subcategory_id: string | number | null;
  account_id: string | number | null;
  transfer_group_id: string | null;
  savings_allocation: boolean;
  recurring_rule_id: string | number | null;
  description: string;
  amount_cents: number;
  occurred_on: string;
};

function toNullableNumber(value: string | number | null | undefined): number | null {
  return value === null || value === undefined ? null : Number(value);
}

export async function createPendingTransactionCapture(
  telegramUserId: number,
  values: Omit<PendingTransactionCapture, "token" | "version">
) {
  const token = randomUUID().replaceAll("-", "").slice(0, 16);
  await query(
    `insert into public.pending_transaction_captures
       (token, telegram_user_id, kind, description, amount_cents, account_id, category_id, subcategory_id, expires_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      token,
      telegramUserId,
      values.kind,
      values.description,
      values.amountCents,
      values.accountId,
      values.categoryId,
      values.subcategoryId,
      new Date(Date.now() + 15 * 60_000).toISOString()
    ]
  );
  return token;
}

export async function getPendingTransactionCapture(telegramUserId: number, token: string) {
  const { rows } = await query<{
    token: string;
    kind: string;
    description: string;
    amount_cents: number;
    account_id: string | number | null;
    category_id: string | number | null;
    subcategory_id: string | number | null;
    version: number;
  }>(
    `select token, kind, description, amount_cents, account_id, category_id, subcategory_id, version
       from public.pending_transaction_captures
      where telegram_user_id = $1 and token = $2 and expires_at > now()`,
    [telegramUserId, token]
  );
  const data = rows[0];
  if (!data) return null;
  return {
    token: data.token,
    kind: data.kind as PendingTransactionCapture["kind"],
    description: data.description,
    amountCents: Number(data.amount_cents),
    accountId: toNullableNumber(data.account_id),
    categoryId: toNullableNumber(data.category_id),
    subcategoryId: toNullableNumber(data.subcategory_id),
    version: Number(data.version)
  } satisfies PendingTransactionCapture;
}

export async function updatePendingTransactionCapture(
  telegramUserId: number,
  token: string,
  version: number,
  values: { accountId: number | null; categoryId: number; subcategoryId: number | null }
) {
  const { rows } = await query<{ token: string }>(
    `update public.pending_transaction_captures
        set account_id = $4,
            category_id = $5,
            subcategory_id = $6,
            version = $3 + 1
      where telegram_user_id = $1
        and token = $2
        and version = $3
        and expires_at > now()
      returning token`,
    [telegramUserId, token, version, values.accountId, values.categoryId, values.subcategoryId]
  );
  return rows.length > 0;
}

export async function consumePendingTransactionCapture(
  telegramUserId: number,
  token: string,
  accountId: number,
  expectedCategoryId: number,
  expectedSubcategoryId: number | null,
  expectedVersion: number
) {
  const { rows } = await query<{ id: string | number | null }>(
    `select public.consume_pending_transaction_capture($1, $2, $3, $4, $5, $6) as id`,
    [telegramUserId, token, accountId, expectedCategoryId, expectedSubcategoryId, expectedVersion]
  );
  const value = rows[0]?.id;
  return value === null || value === undefined ? null : Number(value);
}

export async function upsertTelegramUser(user: { id: number; first_name?: string; username?: string }) {
  await query(
    `insert into public.users (telegram_user_id, first_name, username)
     values ($1, $2, $3)
     on conflict (telegram_user_id)
     do update set
       first_name = coalesce(excluded.first_name, public.users.first_name),
       username = coalesce(excluded.username, public.users.username)`,
    [user.id, user.first_name || null, user.username || null]
  );
}

export async function ensureOwnerUser(telegramUserId: number) {
  await query(
    `insert into public.users (telegram_user_id)
     values ($1)
     on conflict (telegram_user_id) do nothing`,
    [telegramUserId]
  );
}

export async function ensureUncategorisedCategory(telegramUserId: number): Promise<StoredCategory> {
  await ensureOwnerUser(telegramUserId);
  const categories = await getStoredCategories(telegramUserId);
  const existing = categories.find(
    (item) =>
      normalizeIdentity(item.sourceKey) === "uncategorised" ||
      normalizeIdentity(item.sourceName) === "uncategorised" ||
      normalizeIdentity(item.sourceKey) === "uncategorized" ||
      normalizeIdentity(item.sourceName) === "uncategorized"
  );
  if (existing && existing.active) return existing;

  await upsertCategory(telegramUserId, {
    sourceKey: existing?.sourceKey || "uncategorised",
    sourceName: existing?.sourceName || "uncategorised",
    name: existing?.name || "Uncategorised",
    group: existing?.group || "Needs",
    color: existing?.color || "#94a3b8",
    icon: existing?.icon || "Tag"
  });

  const refreshed = await getStoredCategories(telegramUserId);
  const created = refreshed.find(
    (item) =>
      normalizeIdentity(item.sourceKey) === (existing?.sourceKey || "uncategorised") ||
      normalizeIdentity(item.sourceName) === (existing?.sourceName || "uncategorised")
  );
  if (!created) throw new Error("Could not initialize uncategorised category.");
  return created;
}

export async function addTransaction(
  telegramUserId: number,
  transaction: ParsedTransaction,
  resolved: ResolvedTransactionIdentity,
  occurredOn?: string
) {
  const { rows } = await query<{ id: string | number }>(
    `insert into public.transactions
       (telegram_user_id, kind, category, category_id, subcategory_id, account_id, description, amount_cents, occurred_on)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     returning id`,
    [
      telegramUserId,
      transaction.kind,
      resolved.category,
      resolved.categoryId,
      resolved.subcategoryId,
      resolved.accountId,
      transaction.description,
      transaction.amountCents,
      occurredOn || new Date().toISOString().slice(0, 10)
    ]
  );
  return Number(rows[0].id);
}

export async function addTransactionFields(
  telegramUserId: number,
  values: {
    kind: ParsedTransaction["kind"];
    category: string | null;
    accountId: number;
    subcategoryId?: number | null;
    description: string;
    amountCents: number;
    occurredOn: string;
  }
): Promise<RecentTransaction> {
  if (values.kind === "transfer") throw new Error("Transfers must use grouped transfer persistence.");
  if (!values.category) throw new Error("Category is required.");
  const category = await resolveCategoryIdentity(telegramUserId, values.category);
  const subcategoryId = values.subcategoryId ?? null;
  await assertOwnedAccount(telegramUserId, values.accountId);
  if (category.categoryId !== null) {
    await assertOwnedSubcategory(telegramUserId, subcategoryId, category.categoryId);
  }
  const { rows } = await query<TransactionRow>(
    `insert into public.transactions
       (telegram_user_id, kind, category, category_id, subcategory_id, account_id, description, amount_cents, occurred_on)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     returning id, kind, category, subcategory_id, account_id, transfer_group_id,
               savings_allocation, recurring_rule_id, description, amount_cents, occurred_on`,
    [
      telegramUserId,
      values.kind,
      category.category,
      category.categoryId,
      subcategoryId,
      values.accountId,
      values.description,
      values.amountCents,
      values.occurredOn
    ]
  );
  const row = rows[0];
  return {
    id: Number(row.id),
    kind: row.kind,
    category: row.category ?? null,
    subcategoryId: toNullableNumber(row.subcategory_id),
    accountId: toNullableNumber(row.account_id),
    transferGroupId: row.transfer_group_id ?? null,
    savingsAllocation: row.savings_allocation === true,
    transferFromAccountId: null,
    transferToAccountId: null,
    recurringRuleId: toNullableNumber(row.recurring_rule_id),
    description: row.description,
    amountCents: Number(row.amount_cents),
    occurredOn: row.occurred_on
  };
}

export async function addTransferFields(
  telegramUserId: number,
  values: {
    fromAccountId: number;
    toAccountId: number;
    description: string;
    amountCents: number;
    occurredOn: string;
    savingsAllocation: boolean;
  }
) {
  await Promise.all([
    assertOwnedAccount(telegramUserId, values.fromAccountId),
    assertOwnedAccount(telegramUserId, values.toAccountId)
  ]);
  const transferGroupId = randomUUID();
  const amount = Math.abs(values.amountCents);
  const destinationKind = await transferDestinationKind(telegramUserId, values.toAccountId);

  await query(
    `insert into public.transactions
       (telegram_user_id, kind, category, category_id, account_id, transfer_group_id, savings_allocation, description, amount_cents, occurred_on)
     values
       ($1, 'expense', null, null, $2, $4, $5, $6, $7, $9),
       ($1, $10, null, null, $3, $4, $5, $6, $8, $9)`,
    [
      telegramUserId,
      values.fromAccountId,
      values.toAccountId,
      transferGroupId,
      values.savingsAllocation,
      values.description,
      -amount,
      amount,
      values.occurredOn,
      destinationKind
    ]
  );
}

export async function updateTransferFields(
  telegramUserId: number,
  transferGroupId: string,
  values: {
    fromAccountId: number;
    toAccountId: number;
    description: string;
    amountCents: number;
    occurredOn: string;
    savingsAllocation: boolean;
  }
) {
  await Promise.all([
    assertOwnedAccount(telegramUserId, values.fromAccountId),
    assertOwnedAccount(telegramUserId, values.toAccountId)
  ]);
  await query(
    `select public.update_transfer_group($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      telegramUserId,
      transferGroupId,
      values.fromAccountId,
      values.toAccountId,
      values.description,
      Math.abs(values.amountCents),
      values.occurredOn,
      values.savingsAllocation
    ]
  );
}

export async function updateTransaction(
  telegramUserId: number,
  transactionId: number,
  transaction: ParsedTransaction,
  resolved: ResolvedTransactionIdentity
) {
  const { rowCount } = await query(
    `update public.transactions
        set kind = $3,
            category = $4,
            category_id = $5,
            subcategory_id = $6,
            account_id = $7,
            description = $8,
            amount_cents = $9
      where telegram_user_id = $1 and id = $2
        and transfer_group_id is null`,
    [
      telegramUserId,
      transactionId,
      transaction.kind,
      resolved.category,
      resolved.categoryId,
      resolved.subcategoryId,
      resolved.accountId,
      transaction.description,
      transaction.amountCents
    ]
  );
  if (rowCount !== 1) throw new Error("Transaction is not available to edit.");
}

export async function updateTransactionFields(
  telegramUserId: number,
  transactionId: number,
  values: {
    kind: ParsedTransaction["kind"];
    category: string | null;
    accountId: number;
    subcategoryId?: number | null;
    description: string;
    amountCents: number;
    occurredOn: string;
  }
) {
  if (values.kind === "transfer") throw new Error("Transfers must use grouped transfer persistence.");
  await assertTransactionIsNotGrouped(telegramUserId, transactionId);
  if (!values.category) throw new Error("Category is required.");
  const category = await resolveCategoryIdentity(telegramUserId, values.category);
  const subcategoryId = values.subcategoryId ?? null;
  await assertOwnedAccount(telegramUserId, values.accountId);
  if (category.categoryId !== null) {
    await assertOwnedSubcategory(telegramUserId, subcategoryId, category.categoryId);
  }
  await query(
    `update public.transactions
        set kind = $3,
            category = $4,
            category_id = $5,
            subcategory_id = $6,
            account_id = $7,
            description = $8,
            amount_cents = $9,
            occurred_on = $10
      where telegram_user_id = $1 and id = $2`,
    [
      telegramUserId,
      transactionId,
      values.kind,
      category.category,
      category.categoryId,
      subcategoryId,
      values.accountId,
      values.description,
      values.amountCents,
      values.occurredOn
    ]
  );
}

async function assertTransactionIsNotGrouped(telegramUserId: number, transactionId: number) {
  const { rows } = await query<{ transfer_group_id: string | null }>(
    `select transfer_group_id
       from public.transactions
      where telegram_user_id = $1 and id = $2`,
    [telegramUserId, transactionId]
  );
  if (!rows.length) throw new Error("Transaction is not available.");
  const editError = groupedTransactionEditError(rows[0].transfer_group_id ?? null);
  if (editError) throw new Error(editError);
}

export async function deleteTransaction(telegramUserId: number, transactionId: number) {
  await assertTransactionIsNotGrouped(telegramUserId, transactionId);
  await query(
    `delete from public.transactions where telegram_user_id = $1 and id = $2`,
    [telegramUserId, transactionId]
  );
}

export async function deleteTransfer(telegramUserId: number, transferGroupId: string) {
  await query(`select public.delete_transfer_group($1, $2)`, [telegramUserId, transferGroupId]);
}

export async function listTransactions(
  telegramUserId: number,
  cursor: { month: string; limit: number; beforeDate: string | null; beforeId: number | null }
) {
  const monthStart = `${cursor.month}-01`;
  const monthEnd = nextMonthStart(cursor.month);
  const params: unknown[] = [telegramUserId, monthStart, monthEnd];
  let cursorSql = "";
  if (cursor.beforeDate && cursor.beforeId) {
    params.push(cursor.beforeDate, cursor.beforeId);
    cursorSql = `and (occurred_on < $4 or (occurred_on = $4 and id < $5))`;
  }
  params.push(cursor.limit + 1);
  const limitParam = `$${params.length}`;

  const { rows } = await query<TransactionRow>(
    `select id, kind, category, subcategory_id, account_id, transfer_group_id,
            savings_allocation, recurring_rule_id, description, amount_cents, occurred_on
       from public.transactions
      where telegram_user_id = $1
        and occurred_on >= $2
        and occurred_on < $3
        ${cursorSql}
      order by occurred_on desc, id desc
      limit ${limitParam}`,
    params
  );

  const hasMore = rows.length > cursor.limit;
  const items = rows.slice(0, cursor.limit);
  const transferAccounts = await getTransferAccountPairs(
    telegramUserId,
    items.map((tx) => tx.transfer_group_id).filter((value): value is string => Boolean(value))
  );
  const last = items.at(-1);
  return {
    items: items.map((tx) => ({
      id: Number(tx.id),
      kind: tx.kind,
      category: tx.category,
      subcategoryId: toNullableNumber(tx.subcategory_id),
      accountId: toNullableNumber(tx.account_id),
      transferGroupId: tx.transfer_group_id,
      savingsAllocation: tx.savings_allocation === true,
      recurringRuleId: toNullableNumber(tx.recurring_rule_id),
      transferFromAccountId: tx.transfer_group_id ? transferAccounts.get(tx.transfer_group_id)?.fromAccountId ?? null : null,
      transferToAccountId: tx.transfer_group_id ? transferAccounts.get(tx.transfer_group_id)?.toAccountId ?? null : null,
      description: tx.description,
      amountCents: Number(tx.amount_cents),
      occurredOn: tx.occurred_on
    })),
    nextCursor: hasMore && last ? { beforeDate: last.occurred_on, beforeId: Number(last.id) } : null
  };
}

export async function setBudget(
  telegramUserId: number,
  category: string,
  month: string,
  amountCents: number,
  subcategoryId?: number | null
) {
  if (!isValidMonth(month)) throw new Error("Month must be YYYY-MM.");
  const amountError = budgetAmountError(amountCents);
  if (amountError) throw new Error(amountError);
  const normalizedCategory = normalizeIdentity(category);
  if (!normalizedCategory) throw new Error("Category is required.");
  const normalizedSubcategoryId = await assertBudgetSubcategory(telegramUserId, normalizedCategory, subcategoryId ?? null);
  await query(
    `select public.set_budget($1, $2, $3, $4, $5)`,
    [telegramUserId, normalizedCategory, month, amountCents, normalizedSubcategoryId]
  );
}

export async function deleteBudget(
  telegramUserId: number,
  category: string,
  month: string,
  subcategoryId?: number | null
) {
  const normalizedCategory = normalizeIdentity(category);
  const normalizedSubcategoryId = await assertBudgetSubcategory(telegramUserId, normalizedCategory, subcategoryId ?? null);
  if (normalizedSubcategoryId === null) {
    await query(
      `delete from public.budgets
        where telegram_user_id = $1 and category = $2 and month = $3 and subcategory_id is null`,
      [telegramUserId, normalizedCategory, month]
    );
  } else {
    await query(
      `delete from public.budgets
        where telegram_user_id = $1 and category = $2 and month = $3 and subcategory_id = $4`,
      [telegramUserId, normalizedCategory, month, normalizedSubcategoryId]
    );
  }
}

export async function deleteCategoryBudgets(telegramUserId: number, category: string, month: string) {
  const normalizedCategory = normalizeIdentity(category);
  await query(
    `delete from public.budgets where telegram_user_id = $1 and category = $2 and month = $3`,
    [telegramUserId, normalizedCategory, month]
  );
}

async function assertBudgetSubcategory(telegramUserId: number, category: string, subcategoryId: number | null) {
  if (subcategoryId === null) return null;
  const categories = await getStoredCategories(telegramUserId);
  const parent = categories.find(
    (item) => normalizeIdentity(item.sourceName) === category || normalizeIdentity(item.sourceKey) === category
  );
  if (!parent || !parent.subcategories.some((item) => item.id === subcategoryId)) {
    throw new Error("Subcategory does not belong to the selected category.");
  }
  return subcategoryId;
}

async function selectBudgetsForMonth(telegramUserId: number, month: string) {
  const { rows } = await query<{ category: string; subcategory_id: string | number | null; amount_cents: number }>(
    `select category, subcategory_id, amount_cents
       from public.budgets
      where telegram_user_id = $1 and month = $2
      order by category`,
    [telegramUserId, month]
  );
  return rows;
}

export async function upsertAccount(
  telegramUserId: number,
  values: {
    accountKey: string;
    name: string;
    institution?: string | null;
    accountType: AccountType;
    openingBalanceCents: number;
    color: string;
    icon: string;
    active?: boolean;
  }
) {
  const { rows } = await query<{ id: string | number }>(
    `insert into public.accounts
       (telegram_user_id, account_key, name, institution, account_type, opening_balance_cents, color, icon, active, updated_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, now())
     on conflict (telegram_user_id, account_key)
     do update set
       name = excluded.name,
       institution = excluded.institution,
       account_type = excluded.account_type,
       opening_balance_cents = excluded.opening_balance_cents,
       color = excluded.color,
       icon = excluded.icon,
       active = excluded.active,
       updated_at = now()
     returning id`,
    [
      telegramUserId,
      normalizeIdentity(values.accountKey),
      values.name,
      values.institution || null,
      values.accountType,
      normalizeOpeningBalance(values.accountType, values.openingBalanceCents),
      values.color,
      values.icon,
      values.active ?? true
    ]
  );
  return Number(rows[0].id);
}

export async function getStoredAccounts(telegramUserId: number): Promise<Omit<StoredAccount, "balanceCents">[]> {
  const { rows } = await query<{
    id: string | number;
    account_key: string;
    name: string;
    institution: string | null;
    account_type: string;
    opening_balance_cents: number;
    color: string;
    icon: string;
    active: boolean;
  }>(
    `select id, account_key, name, institution, account_type, opening_balance_cents, color, icon, active
       from public.accounts
      where telegram_user_id = $1
      order by name`,
    [telegramUserId]
  );
  return rows.map((row) => ({
    id: Number(row.id),
    accountKey: row.account_key,
    name: row.name,
    institution: row.institution,
    accountType: row.account_type as AccountType,
    openingBalanceCents: Number(row.opening_balance_cents),
    color: row.color,
    icon: row.icon,
    active: Boolean(row.active)
  }));
}

export async function getLastUsedAccountId(telegramUserId: number) {
  const { rows } = await query<{ account_id: string | number | null }>(
    `select account_id
       from public.transactions
      where telegram_user_id = $1 and account_id is not null
      order by created_at desc
      limit 1`,
    [telegramUserId]
  );
  return toNullableNumber(rows[0]?.account_id);
}

export async function upsertPortfolioSnapshot(
  telegramUserId: number,
  values: {
    accountId: number;
    month: string;
    portfolioValueCents: number;
  }
) {
  await assertOwnedAccount(telegramUserId, values.accountId);
  await query(
    `insert into public.portfolio_snapshots
       (telegram_user_id, account_id, month, portfolio_value_cents, updated_at)
     values ($1, $2, $3, $4, now())
     on conflict (telegram_user_id, account_id, month)
     do update set
       portfolio_value_cents = excluded.portfolio_value_cents,
       updated_at = now()`,
    [telegramUserId, values.accountId, values.month, values.portfolioValueCents]
  );
}

export async function upsertRecurringRule(
  telegramUserId: number,
  values: {
    id?: number | null;
    name: string;
    ruleType: RecurringRuleType;
    amountCents: number;
    category: string;
    categoryId?: number | null;
    subcategoryId?: number | null;
    fromAccountId: number;
    toAccountId?: number | null;
    dayOfMonth: number;
    active: boolean;
  }
) {
  await assertOwnedAccount(telegramUserId, values.fromAccountId);
  if (values.toAccountId !== null && values.toAccountId !== undefined) {
    await assertOwnedAccount(telegramUserId, values.toAccountId);
  }
  if (values.ruleType !== "subscription" && values.toAccountId === values.fromAccountId) {
    throw new Error("From and to accounts must be different.");
  }
  if (values.ruleType !== "account_transfer") {
    if (!values.categoryId) throw new Error("Category is required.");
    const categories = await getStoredCategories(telegramUserId);
    const category = categories.find((item) => item.id === values.categoryId && item.active);
    if (!category) throw new Error("Category is not available.");
    if (
      values.subcategoryId !== null &&
      values.subcategoryId !== undefined &&
      !category.subcategories.some((item) => item.id === values.subcategoryId)
    ) {
      throw new Error("Subcategory is not available for this category.");
    }
    values = { ...values, category: category.sourceName };
  }

  const category = values.ruleType === "account_transfer" ? null : values.category.toLowerCase();
  const categoryId = values.ruleType === "account_transfer" ? null : values.categoryId ?? null;
  const subcategoryId = values.ruleType === "account_transfer" ? null : values.subcategoryId || null;
  const toAccountId = values.toAccountId || null;

  if (values.id) {
    const { rows } = await query<{ id: string | number }>(
      `update public.recurring_rules
          set name = $3,
              rule_type = $4,
              amount_cents = $5,
              category = $6,
              category_id = $7,
              subcategory_id = $8,
              from_account_id = $9,
              to_account_id = $10,
              day_of_month = $11,
              active = $12,
              updated_at = now()
        where telegram_user_id = $1 and id = $2
        returning id`,
      [
        telegramUserId,
        values.id,
        values.name,
        values.ruleType,
        values.amountCents,
        category,
        categoryId,
        subcategoryId,
        values.fromAccountId,
        toAccountId,
        values.dayOfMonth,
        values.active
      ]
    );
    if (!rows.length) throw new Error("Recurring rule is not available.");
    return values.id;
  }

  const { rows } = await query<{ id: string | number }>(
    `insert into public.recurring_rules
       (telegram_user_id, name, rule_type, amount_cents, category, category_id, subcategory_id, from_account_id, to_account_id, day_of_month, active, updated_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, now())
     returning id`,
    [
      telegramUserId,
      values.name,
      values.ruleType,
      values.amountCents,
      category,
      categoryId,
      subcategoryId,
      values.fromAccountId,
      toAccountId,
      values.dayOfMonth,
      values.active
    ]
  );
  return Number(rows[0].id);
}

export async function triggerDueRecurringTransactions(telegramUserId: number, month = currentMonth()) {
  if (month !== currentMonth()) return { triggered: false };
  try {
    let triggered = false;
    while (await hasDueRecurringRule(telegramUserId, month)) {
      triggered = true;
      const result = await materializeRecurringTransactions(month, 500, 500, telegramUserId);
      if (!result.rulesMaterialized) break;
    }
    return { triggered };
  } catch {
    return { triggered: false };
  }
}

export function isRecurringRuleDue(dayOfMonth: number, daysInMonth: number, todayDay: number, alreadyRun: boolean) {
  return !alreadyRun && Math.min(dayOfMonth, daysInMonth) <= todayDay;
}

async function hasDueRecurringRule(telegramUserId: number, month: string) {
  const { rows: rules } = await query<{ id: string | number; day_of_month: number }>(
    `select id, day_of_month from public.recurring_rules where telegram_user_id = $1 and active = true`,
    [telegramUserId]
  );
  if (!rules.length) return false;

  const { rows: runs } = await query<{ recurring_rule_id: string | number }>(
    `select recurring_rule_id from public.recurring_rule_runs where telegram_user_id = $1 and month = $2`,
    [telegramUserId, month]
  );
  const completed = new Set(runs.map((run) => Number(run.recurring_rule_id)));
  const today = new Date();
  const todayDay = today.getUTCDate();
  const daysInCurrMonth = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 0)).getUTCDate();
  return rules.some((rule) => {
    return isRecurringRuleDue(Number(rule.day_of_month), daysInCurrMonth, todayDay, completed.has(Number(rule.id)));
  });
}

export async function deleteRecurringRule(telegramUserId: number, ruleId: number) {
  const { rows } = await query<{ id: string | number }>(
    `update public.recurring_rules
        set active = false, updated_at = now()
      where telegram_user_id = $1 and id = $2
      returning id`,
    [telegramUserId, ruleId]
  );
  if (!rows.length) throw new Error("Recurring rule is not available.");
}

export class CategoryIdentityConflict extends Error {
  constructor() {
    super("Category source key is already used by a different category identity. Choose a different category name.");
  }
}

// Never update identity columns on a key conflict. Apart from preserving historical
// text-based financial references, the conditional update protects older schemas
// and concurrent writers that do not yet have the immutable-identity trigger.
async function saveCategoryMetadata(
  telegramUserId: number,
  sourceKey: string,
  sourceName: string,
  metadata: { name?: string; budget_group?: BudgetGroup; color?: string; icon?: string; active: boolean }
) {
  sourceKey = normalizeIdentity(sourceKey);
  sourceName = normalizeIdentity(sourceName);
  for (let attempt = 0; attempt < 3; attempt++) {
    const { rows: existing } = await query<{ id: string | number; source_name: string }>(
      `select id, source_name from public.categories where telegram_user_id = $1 and source_key = $2`,
      [telegramUserId, sourceKey]
    );
    const row = existing[0];
    if (row) {
      if (normalizeIdentity(row.source_name) !== sourceName) throw new CategoryIdentityConflict();
      const { rows } = await query<{ id: string | number }>(
        `update public.categories
            set name = coalesce($5, name),
                budget_group = coalesce($6, budget_group),
                color = coalesce($7, color),
                icon = coalesce($8, icon),
                active = $9,
                updated_at = now()
          where telegram_user_id = $1
            and id = $2
            and source_key = $3
            and source_name = $4
          returning id`,
        [
          telegramUserId,
          Number(row.id),
          sourceKey,
          row.source_name,
          metadata.name,
          metadata.budget_group,
          metadata.color,
          metadata.icon,
          metadata.active
        ]
      );
      if (rows.length) return Number(rows[0].id);
      continue;
    }
    try {
      const { rows } = await query<{ id: string | number }>(
        `insert into public.categories
           (telegram_user_id, source_key, source_name, name, budget_group, color, icon, active, updated_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, now())
         returning id`,
        [
          telegramUserId,
          sourceKey,
          sourceName,
          metadata.name ?? titleCase(sourceName),
          metadata.budget_group ?? "Needs",
          metadata.color ?? "#4ade80",
          metadata.icon ?? "Wallet",
          metadata.active
        ]
      );
      if (rows.length) return Number(rows[0].id);
    } catch (error) {
      if (!isUniqueViolation(error as { code?: string })) throw error;
      if (attempt === 2) throw error;
    }
  }
  throw new CategoryIdentityConflict();
}

export async function upsertCategory(
  telegramUserId: number,
  values: {
    sourceKey: string;
    sourceName: string;
    name: string;
    group: BudgetGroup;
    color: string;
    icon: string;
  }
) {
  return saveCategoryMetadata(telegramUserId, values.sourceKey, values.sourceName, {
    name: values.name,
    budget_group: values.group,
    color: values.color,
    icon: values.icon,
    active: true
  });
}

export async function addSubcategory(
  telegramUserId: number,
  values: {
    sourceKey: string;
    sourceName: string;
    categoryName: string;
    group: BudgetGroup;
    color: string;
    icon: string;
    name: string;
  }
) {
  const categoryId = await upsertCategory(telegramUserId, {
    sourceKey: values.sourceKey,
    sourceName: values.sourceName,
    name: values.categoryName,
    group: values.group,
    color: values.color,
    icon: values.icon
  });
  const displayName = subcategoryDisplayName(values.name);
  const existing = await findSubcategoryByNormalizedName(telegramUserId, categoryId, displayName);
  if (existing !== null) return existing;
  try {
    const { rows } = await query<{ id: string | number }>(
      `insert into public.subcategories (telegram_user_id, category_id, name)
       values ($1, $2, $3)
       returning id`,
      [telegramUserId, categoryId, displayName]
    );
    return Number(rows[0].id);
  } catch (error) {
    if (isUniqueViolation(error as { code?: string })) {
      const raced = await findSubcategoryByNormalizedName(telegramUserId, categoryId, displayName);
      if (raced !== null) return raced;
    }
    throw error;
  }
}

export function subcategoryDisplayName(value: string) {
  return value.trim();
}

async function findSubcategoryByNormalizedName(telegramUserId: number, categoryId: number, name: string) {
  const { rows } = await query<{ id: string | number; name: string }>(
    `select id, name from public.subcategories where telegram_user_id = $1 and category_id = $2`,
    [telegramUserId, categoryId]
  );
  const normalized = normalizeIdentity(name);
  const match = rows.find((item) => normalizeIdentity(item.name) === normalized);
  return match ? Number(match.id) : null;
}

function isUniqueViolation(error: { code?: string }) {
  return error?.code === "23505";
}

export async function deleteCategoryMetadata(telegramUserId: number, sourceKey: string, sourceName: string) {
  await saveCategoryMetadata(telegramUserId, sourceKey, sourceName, { active: false });
}

export async function getStoredCategories(telegramUserId: number): Promise<StoredCategory[]> {
  const [categoriesRes, subcategoriesRes] = await Promise.all([
    query<{
      id: string | number;
      source_key: string;
      source_name: string;
      name: string;
      budget_group: string;
      color: string;
      icon: string;
      active: boolean;
    }>(
      `select id, source_key, source_name, name, budget_group, color, icon, active
         from public.categories
        where telegram_user_id = $1
        order by name`,
      [telegramUserId]
    ),
    query<{ id: string | number; category_id: string | number; name: string }>(
      `select id, category_id, name
         from public.subcategories
        where telegram_user_id = $1
        order by name`,
      [telegramUserId]
    )
  ]);

  const subcategories = new Map<number, StoredSubcategory[]>();
  for (const row of subcategoriesRes.rows) {
    const categoryId = Number(row.category_id);
    subcategories.set(categoryId, [...(subcategories.get(categoryId) || []), { id: Number(row.id), name: row.name }]);
  }

  return categoriesRes.rows.map((row) => ({
    id: Number(row.id),
    sourceKey: row.source_key,
    sourceName: row.source_name,
    name: row.name,
    group: row.budget_group as BudgetGroup,
    color: row.color,
    icon: row.icon,
    active: Boolean(row.active),
    subcategories: subcategories.get(Number(row.id)) || []
  }));
}

export async function getSummary(telegramUserId: number, month: string) {
  const start = `${month}-01`;
  const end = nextMonthStart(month);
  const trendStart = addMonths(month, -5);

  const [transactions, trendTransactions, budgetRows, storedCategories, storedAccounts, accountBalances, recurringRules, userRes] =
    await Promise.all([
      getSummaryTransactions(telegramUserId, start, end),
      getTrendTransactions(telegramUserId, `${trendStart}-01`, end),
      selectBudgetsForMonth(telegramUserId, month),
      getStoredCategories(telegramUserId),
      getStoredAccounts(telegramUserId),
      getAccountBalances(telegramUserId),
      getRecurringRules(telegramUserId),
      query<{ first_name: string | null; username: string | null }>(
        `select first_name, username from public.users where telegram_user_id = $1`,
        [telegramUserId]
      )
    ]);

  const budgets = budgetRows.map((row) => ({
    category: row.category,
    subcategoryId: toNullableNumber(row.subcategory_id),
    budgetCents: Number(row.amount_cents)
  }));

  const categories = new Map<string, CategorySpend>();
  const subcategories = new Map<number, SubcategorySpend>();
  const daily = new Map<string, number>();
  const activity = budgetActivityTotals(transactions, storedCategories);
  const incomeAllocation = incomeAllocationTotals(transactions, storedCategories);

  for (const tx of transactions) {
    if (tx.transfer_group_id) continue;
    const savingsAllocation = tx.kind === "investment";
    const ordinaryExpense = tx.kind === "expense" && tx.amount_cents < 0;
    if (!savingsAllocation && !ordinaryExpense) continue;
    if (!tx.category) continue;
    const spent = Math.abs(tx.amount_cents);
    const category = categories.get(tx.category) || { category: tx.category, spentCents: 0 };
    category.spentCents += spent;
    categories.set(tx.category, category);
    if (tx.subcategory_id !== null && tx.subcategory_id !== undefined) {
      const subcategoryId = Number(tx.subcategory_id);
      const subcategory = subcategories.get(subcategoryId) || { category: tx.category, subcategoryId, spentCents: 0 };
      subcategory.spentCents += spent;
      subcategories.set(subcategoryId, subcategory);
    }
    if (ordinaryExpense) daily.set(tx.occurred_on, (daily.get(tx.occurred_on) || 0) + spent);
  }

  const categoryList = Array.from(categories.values()).sort((a, b) => b.spentCents - a.spentCents);
  const budgetCents = effectiveBudgetCents(budgets);
  const daysElapsed = daysElapsedInMonth(month);
  const daysLeft = daysLeftInMonth(month);
  const accounts = buildAccountsFromBalances(storedAccounts, accountBalances);
  const portfolioSnapshots = await getPortfolioSnapshots(telegramUserId, month, storedAccounts);
  const loanProgress = buildLoanProgress(accounts, transactions);
  const userRow = userRes.rows[0];

  return {
    user: {
      firstName: userRow?.first_name || null,
      username: userRow?.username || null
    },
    month,
    categories: categoryList,
    subcategories: Array.from(subcategories.values()).sort((a, b) => b.spentCents - a.spentCents),
    budgets,
    health: {
      spentCents: activity.ordinarySpentCents,
      ordinarySpentCents: activity.ordinarySpentCents,
      savingsAllocatedCents: activity.savingsAllocatedCents,
      progressCents: activity.progressCents,
      progressByGroup: activity.progressByGroup,
      budgetCents,
      remainingCents: budgetCents - activity.progressCents,
      budgetUsed: budgetCents ? Math.round((activity.progressCents / budgetCents) * 100) : 0,
      daysLeft,
      dailySafeCents: daysLeft > 0 ? Math.floor(Math.max(0, budgetCents - activity.progressCents) / daysLeft) : 0,
      projectedSpendCents:
        daysElapsed > 0 ? Math.round((activity.ordinarySpentCents / daysElapsed) * daysInMonth(month)) : activity.ordinarySpentCents
    },
    incomeAllocation,
    spendingTrend: spendingTrend(trendTransactions, storedCategories, month),
    daily: Array.from(daily.entries())
      .map(([date, spentCents]) => ({ date, spentCents }))
      .sort((a, b) => a.date.localeCompare(b.date)),
    storedCategories,
    accounts,
    portfolioSnapshots,
    recurringRules,
    loanProgress,
    recent: transactions.slice(0, 20).map((tx) => ({
      id: Number(tx.id),
      kind: tx.kind,
      category: tx.category,
      subcategoryId: toNullableNumber(tx.subcategory_id),
      accountId: toNullableNumber(tx.account_id),
      transferGroupId: tx.transfer_group_id,
      savingsAllocation: tx.savings_allocation === true,
      transferFromAccountId: tx.transfer_group_id
        ? toNullableNumber(transactions.find((leg) => leg.transfer_group_id === tx.transfer_group_id && leg.amount_cents < 0)?.account_id)
        : null,
      transferToAccountId: tx.transfer_group_id
        ? toNullableNumber(transactions.find((leg) => leg.transfer_group_id === tx.transfer_group_id && leg.amount_cents > 0)?.account_id)
        : null,
      recurringRuleId: toNullableNumber(tx.recurring_rule_id),
      description: tx.description,
      amountCents: Number(tx.amount_cents),
      occurredOn: tx.occurred_on
    }))
  };
}

async function getTransferAccountPairs(telegramUserId: number, transferGroupIds: string[]) {
  const pairs = new Map<string, { fromAccountId: number | null; toAccountId: number | null }>();
  const uniqueIds = Array.from(new Set(transferGroupIds));
  if (!uniqueIds.length) return pairs;
  const { rows } = await query<{ transfer_group_id: string; account_id: string | number | null; amount_cents: number }>(
    `select transfer_group_id, account_id, amount_cents
       from public.transactions
      where telegram_user_id = $1 and transfer_group_id = any($2::uuid[])`,
    [telegramUserId, uniqueIds]
  );
  for (const row of rows) {
    const pair = pairs.get(row.transfer_group_id) || { fromAccountId: null, toAccountId: null };
    if (row.amount_cents < 0) pair.fromAccountId = toNullableNumber(row.account_id);
    if (row.amount_cents > 0) pair.toAccountId = toNullableNumber(row.account_id);
    pairs.set(row.transfer_group_id, pair);
  }
  return pairs;
}

export async function getBudgetStatus(telegramUserId: number, month: string, category: string) {
  const normalized = normalizeIdentity(category);
  const start = `${month}-01`;
  const end = nextMonthStart(month);
  const [budgetRes, transactionsRes] = await Promise.all([
    query<{ category: string; amount_cents: number }>(
      `select category, amount_cents
         from public.budgets
        where telegram_user_id = $1 and month = $2 and category = $3 and subcategory_id is null`,
      [telegramUserId, month, normalized]
    ),
    query<{ amount_cents: number; transfer_group_id: string | null }>(
      `select amount_cents, transfer_group_id
         from public.transactions
        where telegram_user_id = $1
          and category = $2
          and kind = 'expense'
          and amount_cents < 0
          and occurred_on >= $3
          and occurred_on < $4`,
      [telegramUserId, normalized, start, end]
    )
  ]);
  const budgetRow = budgetRes.rows[0];
  if (!budgetRow) return null;
  const spent = budgetStatusSpentCents(transactionsRes.rows);
  const budgetCents = Number(budgetRow.amount_cents);
  return {
    category: normalized,
    spentCents: spent,
    budgetCents,
    ratio: budgetCents ? spent / budgetCents : 0
  };
}

async function getPortfolioSnapshots(
  telegramUserId: number,
  month: string,
  storedAccounts: Omit<StoredAccount, "balanceCents">[]
): Promise<PortfolioSnapshot[]> {
  const { rows } = await query<{ account_id: string | number; month: string; portfolio_value_cents: number }>(
    `select account_id, month, portfolio_value_cents
       from public.portfolio_snapshots
      where telegram_user_id = $1 and month <= $2
      order by month desc`,
    [telegramUserId, month]
  );

  const latest = new Map<number, (typeof rows)[number]>();
  const previous = new Map<number, (typeof rows)[number]>();
  for (const row of rows) {
    const accountId = Number(row.account_id);
    if (!latest.has(accountId)) latest.set(accountId, row);
    else if (!previous.has(accountId)) previous.set(accountId, row);
  }
  const cutoffs = (snapshots: typeof latest) => new Map(Array.from(snapshots, ([id, row]) => [id, row.month]));
  const [contributions, previousContributions] = await Promise.all([
    getInvestmentContributionTotals(telegramUserId, cutoffs(latest)),
    getInvestmentContributionTotals(telegramUserId, cutoffs(previous))
  ]);

  return Array.from(latest, ([accountId, row]) => {
    const prior = previous.get(accountId);
    const account = storedAccounts.find((item) => item.id === accountId);
    const openingContributionCents = Math.max(0, account?.openingBalanceCents || 0);
    const contribution = contributions.get(accountId) || { totalCents: 0, monthCents: 0 };
    const totalContributionCents = openingContributionCents + contribution.totalCents;
    const previousValueCents = prior ? Number(prior.portfolio_value_cents) : openingContributionCents;
    const contributionsSincePrevious = contribution.totalCents - (previousContributions.get(accountId)?.totalCents ?? 0);
    return {
      accountId,
      month: row.month,
      portfolioValueCents: Number(row.portfolio_value_cents),
      contributionCents: totalContributionCents,
      monthlyContributionCents: contribution.monthCents,
      marketGainLossCents: Number(row.portfolio_value_cents) - previousValueCents - contributionsSincePrevious
    };
  });
}

async function getInvestmentContributionTotals(telegramUserId: number, cutoffs: Map<number, string>) {
  const totals = new Map<number, { totalCents: number; monthCents: number }>();
  if (!cutoffs.size) return totals;

  const accountCutoffs = Object.fromEntries(Array.from(cutoffs, ([accountId, month]) => [String(accountId), month]));
  const { rows } = await query<{ account_id: string | number; total_cents: string | number; month_cents: string | number }>(
    `select account_id, total_cents, month_cents
       from public.investment_contribution_totals($1, $2::jsonb)`,
    [telegramUserId, JSON.stringify(accountCutoffs)]
  );
  for (const row of rows) {
    totals.set(Number(row.account_id), {
      totalCents: Number(row.total_cents),
      monthCents: Number(row.month_cents)
    });
  }
  return totals;
}

async function getRecurringRules(telegramUserId: number): Promise<RecurringRule[]> {
  const { rows } = await query<{
    id: string | number;
    name: string;
    rule_type: string;
    amount_cents: number;
    category: string;
    category_id: string | number | null;
    subcategory_id: string | number | null;
    from_account_id: string | number;
    to_account_id: string | number | null;
    day_of_month: number;
    active: boolean;
  }>(
    `select id, name, rule_type, amount_cents, category, category_id, subcategory_id,
            from_account_id, to_account_id, day_of_month, active
       from public.recurring_rules
      where telegram_user_id = $1
      order by name`,
    [telegramUserId]
  );

  return rows.map((row) => ({
    id: Number(row.id),
    name: row.name,
    ruleType: row.rule_type as RecurringRuleType,
    amountCents: Number(row.amount_cents),
    category: row.category,
    categoryId: toNullableNumber(row.category_id),
    subcategoryId: toNullableNumber(row.subcategory_id),
    fromAccountId: Number(row.from_account_id),
    toAccountId: toNullableNumber(row.to_account_id),
    dayOfMonth: Number(row.day_of_month),
    active: Boolean(row.active)
  }));
}

export async function materializeRecurringTransactions(
  month: string,
  batchSize = 100,
  maxRules = batchSize,
  telegramUserId?: number
) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error("Month must use YYYY-MM format.");
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 500) {
    throw new Error("Batch size must be between 1 and 500.");
  }
  if (!Number.isInteger(maxRules) || maxRules < batchSize || maxRules > 10_000) {
    throw new Error("Rule limit must be between the batch size and 10000.");
  }
  let usersProcessed = 0;
  let rulesMaterialized = 0;
  let batchesProcessed = 0;
  while (rulesMaterialized < maxRules) {
    const requested = Math.min(batchSize, maxRules - rulesMaterialized);
    const runBatch = () =>
      telegramUserId === undefined
        ? query<{ users_processed: string | number; rules_materialized: string | number }>(
            `select users_processed, rules_materialized from public.materialize_recurring_transactions($1, $2)`,
            [month, requested]
          )
        : query<{ users_processed: string | number; rules_materialized: string | number }>(
            `select users_processed, rules_materialized from public.materialize_recurring_transactions_for_user($1, $2, $3)`,
            [telegramUserId, month, requested]
          );
    let rows: { users_processed: string | number; rules_materialized: string | number }[] = [];
    let missingSchema = false;
    for (let retry = 0; ; retry++) {
      try {
        ({ rows } = await runBatch());
        break;
      } catch (error) {
        const code = (error as { code?: string })?.code;
        if (code === "42P01" || code === "42703") {
          missingSchema = true;
          break;
        }
        if (retry < 2 && (code === "40P01" || code === "40001")) {
          await new Promise((resolve) => setTimeout(resolve, 25 * 2 ** retry + Math.random() * 25));
          continue;
        }
        throw error;
      }
    }
    if (missingSchema) break;
    const result = rows[0];
    const batchRules = Number(result?.rules_materialized || 0);
    usersProcessed += Number(result?.users_processed || 0);
    rulesMaterialized += batchRules;
    batchesProcessed += 1;
    if (batchRules < requested) break;
  }
  return { usersProcessed, rulesMaterialized, batchesProcessed };
}

function buildLoanProgress(
  accounts: StoredAccount[],
  transactions: Awaited<ReturnType<typeof getSummaryTransactions>>
): LoanProgress[] {
  return accounts
    .filter((account) => account.accountType === "loan" && account.id)
    .map((account) => {
      const { repaidCents, payoffProgress } = loanMetrics(account.openingBalanceCents, account.balanceCents);
      const repaymentThisMonthCents = transactions
        .filter((tx) => toNullableNumber(tx.account_id) === account.id && tx.amount_cents > 0)
        .reduce((sum, tx) => sum + tx.amount_cents, 0);
      return {
        accountId: Number(account.id),
        name: account.name,
        openingBalanceCents: account.openingBalanceCents,
        balanceCents: account.balanceCents,
        repaidCents,
        repaymentThisMonthCents,
        payoffProgress
      };
    });
}

export function currentMonth() {
  return new Date().toISOString().slice(0, 7);
}

async function transferDestinationKind(telegramUserId: number, accountId: number): Promise<ParsedTransaction["kind"]> {
  const { rows } = await query<{ account_type: string }>(
    `select account_type from public.accounts where telegram_user_id = $1 and id = $2`,
    [telegramUserId, accountId]
  );
  if (!rows.length) throw new Error("Account is not available.");
  return rows[0].account_type === "investment" ? "investment" : "transfer";
}

export async function resolveTransactionIdentity(
  telegramUserId: number,
  categoryText: string,
  accountText: string
): Promise<ResolvedTransactionIdentity> {
  const [categories, accounts] = await Promise.all([getStoredCategories(telegramUserId), getStoredAccounts(telegramUserId)]);
  const categoryResolution = resolveIdentity(
    categoryText,
    categories
      .filter((item) => item.active)
      .map((item) => ({
        id: item.id,
        canonical: item.sourceName,
        aliases: [item.name, item.sourceKey, ...item.subcategories.map((sub) => sub.name)]
      }))
  );
  if (categoryResolution.status !== "matched") {
    const choices = categoryResolution.status === "ambiguous" ? categoryResolution.candidates : categoryResolution.suggestions;
    throw new Error(`Category "${categoryText}" is ${categoryResolution.status}. ${formatChoices(choices, "Available categories")}`);
  }
  const accountResolution = resolveIdentity(
    accountText,
    accounts
      .filter((item) => item.active && item.id)
      .map((item) => ({
        id: Number(item.id),
        canonical: item.name,
        aliases: [item.accountKey]
      }))
  );
  if (accountResolution.status !== "matched") {
    const choices = accountResolution.status === "ambiguous" ? accountResolution.candidates : accountResolution.suggestions;
    throw new Error(`Account "${accountText}" is ${accountResolution.status}. ${formatChoices(choices, "Available accounts")}`);
  }
  return {
    categoryId: categoryResolution.candidate.id,
    category: normalizeIdentity(categoryResolution.candidate.canonical),
    subcategoryId: resolveSubcategoryId(categoryText, categories, categoryResolution.candidate.id),
    accountId: accountResolution.candidate.id,
    account: normalizeIdentity(accountResolution.candidate.canonical)
  };
}

async function resolveCategoryIdentity(telegramUserId: number, categoryText: string) {
  const categories = await getStoredCategories(telegramUserId);
  const resolution = resolveIdentity(
    categoryText,
    categories
      .filter((item) => item.active)
      .map((item) => ({
        id: item.id,
        canonical: item.sourceName,
        aliases: [item.name, item.sourceKey, ...item.subcategories.map((sub) => sub.name)]
      }))
  );
  if (resolution.status !== "matched") {
    const choices = resolution.status === "ambiguous" ? resolution.candidates : resolution.suggestions;
    throw new Error(`Category "${categoryText}" is ${resolution.status}. ${formatChoices(choices, "Available categories")}`);
  }
  return { categoryId: resolution.candidate.id, category: normalizeIdentity(resolution.candidate.canonical) };
}

async function assertOwnedAccount(telegramUserId: number, accountId: number) {
  const { rows } = await query<{ id: string | number }>(
    `select id from public.accounts where telegram_user_id = $1 and id = $2`,
    [telegramUserId, accountId]
  );
  if (!rows.length) throw new Error("Account is not available.");
}

async function assertOwnedSubcategory(telegramUserId: number, subcategoryId: number | null, categoryId: number) {
  if (subcategoryId === null) return;
  const { rows } = await query<{ id: string | number }>(
    `select id from public.subcategories where telegram_user_id = $1 and category_id = $2 and id = $3`,
    [telegramUserId, categoryId, subcategoryId]
  );
  if (!rows.length) throw new Error("Subcategory is not available for this category.");
}

function resolveSubcategoryId(categoryText: string, categories: StoredCategory[], categoryId: number) {
  const normalized = normalizeIdentity(categoryText);
  const matches =
    categories
      .find((category) => category.id === categoryId)
      ?.subcategories.filter((subcategory) => normalizeIdentity(subcategory.name) === normalized) || [];
  return matches.length === 1 ? matches[0].id : null;
}

function formatChoices(choices: { canonical: string }[], label: string) {
  return choices.length ? `${label}: ${choices.map((item) => item.canonical).join(", ")}.` : `${label}: open the dashboard to add one.`;
}

async function getSummaryTransactions(telegramUserId: number, start: string, end: string) {
  const { rows } = await query<TransactionRow>(
    `select id, kind, category, subcategory_id, account_id, transfer_group_id,
            savings_allocation, recurring_rule_id, description, amount_cents, occurred_on
       from public.transactions
      where telegram_user_id = $1 and occurred_on >= $2 and occurred_on < $3
      order by occurred_on desc, id desc`,
    [telegramUserId, start, end]
  );
  return rows.map((row) => ({
    ...row,
    id: Number(row.id),
    subcategory_id: toNullableNumber(row.subcategory_id),
    account_id: toNullableNumber(row.account_id),
    recurring_rule_id: toNullableNumber(row.recurring_rule_id),
    amount_cents: Number(row.amount_cents)
  }));
}

async function getTrendTransactions(telegramUserId: number, start: string, end: string) {
  const { rows } = await query<{
    kind: string;
    category: string | null;
    transfer_group_id: string | null;
    savings_allocation: boolean;
    amount_cents: number;
    occurred_on: string;
  }>(
    `select kind, category, transfer_group_id, savings_allocation, amount_cents, occurred_on
       from public.transactions
      where telegram_user_id = $1 and occurred_on >= $2 and occurred_on < $3
      order by occurred_on asc`,
    [telegramUserId, start, end]
  );
  return rows.map((row) => ({
    ...row,
    amount_cents: Number(row.amount_cents)
  }));
}

async function getAccountBalances(telegramUserId: number): Promise<{ account_id: number; balance_cents: number }[]> {
  const { rows } = await query<{ account_id: string | number; balance_cents: string | number }>(
    `select account_id, balance_cents from public.account_transaction_balances($1)`,
    [telegramUserId]
  );
  return rows.map((row) => ({
    account_id: Number(row.account_id),
    balance_cents: Number(row.balance_cents)
  }));
}

function buildAccountsFromBalances(
  storedAccounts: Omit<StoredAccount, "balanceCents">[],
  balances: { account_id: number; balance_cents: number }[]
) {
  const totals = new Map(balances.map((row) => [row.account_id, row.balance_cents]));
  return storedAccounts
    .map((account) => ({
      ...account,
      balanceCents: account.openingBalanceCents + (account.id ? totals.get(account.id) || 0 : 0)
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function effectiveBudgetCents(budgets: Budget[]) {
  const ordinaryBudgets = budgets.filter((item) => !isThemeBudgetCategory(item.category));
  const parentBudgetCategories = new Set(ordinaryBudgets.filter((item) => item.subcategoryId === null).map((item) => item.category));
  return ordinaryBudgets.reduce((sum, item) => {
    if (item.subcategoryId !== null && parentBudgetCategories.has(item.category)) return sum;
    return sum + item.budgetCents;
  }, 0);
}

type BudgetActivityTransaction = {
  kind: string;
  category: string | null;
  amount_cents: number;
  transfer_group_id?: string | null;
  savings_allocation?: boolean;
};

export function budgetActivityTotals(
  transactions: BudgetActivityTransaction[],
  storedCategories: Pick<StoredCategory, "sourceName" | "group">[]
) {
  const groupByCategory = new Map(storedCategories.map((category) => [normalizeIdentity(category.sourceName), category.group]));
  const progressByGroup: Record<BudgetGroup, number> = { Needs: 0, Wants: 0, Savings: 0 };
  let ordinarySpentCents = 0;
  let savingsAllocatedCents = 0;

  for (const tx of transactions) {
    const amount = Math.abs(tx.amount_cents);
    if (tx.transfer_group_id) {
      if (tx.savings_allocation && tx.amount_cents < 0) {
        savingsAllocatedCents += amount;
        progressByGroup.Savings += amount;
      }
      continue;
    }
    if (tx.kind === "investment") {
      savingsAllocatedCents += amount;
      progressByGroup.Savings += amount;
      continue;
    }
    if (tx.kind !== "expense" || tx.amount_cents >= 0) continue;

    const group = tx.category ? groupByCategory.get(normalizeIdentity(tx.category)) : undefined;
    if (group === "Savings") {
      savingsAllocatedCents += amount;
      progressByGroup.Savings += amount;
      continue;
    }
    ordinarySpentCents += amount;
    progressByGroup[group || "Needs"] += amount;
  }

  return {
    ordinarySpentCents,
    savingsAllocatedCents,
    progressCents: ordinarySpentCents + savingsAllocatedCents,
    progressByGroup
  };
}

export function incomeAllocationTotals(
  transactions: BudgetActivityTransaction[],
  storedCategories: Pick<StoredCategory, "sourceName" | "group">[]
): IncomeAllocation {
  const activity = budgetActivityTotals(transactions, storedCategories);
  const incomeCents = transactions.reduce(
    (sum, transaction) =>
      transaction.transfer_group_id || transaction.kind !== "income" || transaction.amount_cents <= 0
        ? sum
        : sum + transaction.amount_cents,
    0
  );
  return {
    incomeCents,
    spentCents: activity.ordinarySpentCents,
    savedCents: activity.savingsAllocatedCents,
    unallocatedCents: incomeCents - activity.ordinarySpentCents - activity.savingsAllocatedCents
  };
}

type TrendTransaction = BudgetActivityTransaction & { occurred_on: string };

export function spendingTrend(
  transactions: TrendTransaction[],
  storedCategories: Pick<StoredCategory, "sourceName" | "group">[],
  month: string
): { daily: TrendPoint[]; weekly: TrendPoint[]; monthly: TrendPoint[] } {
  const groupByCategory = new Map(storedCategories.map((category) => [normalizeIdentity(category.sourceName), category.group]));
  const spendByDate = new Map<string, number>();
  for (const transaction of transactions) {
    const isOrdinaryExpense =
      !transaction.transfer_group_id &&
      transaction.kind === "expense" &&
      transaction.amount_cents < 0 &&
      (!transaction.category || groupByCategory.get(normalizeIdentity(transaction.category)) !== "Savings");
    if (isOrdinaryExpense) {
      spendByDate.set(transaction.occurred_on, (spendByDate.get(transaction.occurred_on) || 0) + Math.abs(transaction.amount_cents));
    }
  }
  const daily = datesInMonth(month).map((date) => ({ periodStart: date, spentCents: spendByDate.get(date) || 0 }));
  const weekly = weekStartsEndingIn(month, 6).map((periodStart) => ({
    periodStart,
    spentCents: sumDates(spendByDate, periodStart, addDays(periodStart, 7))
  }));
  const monthly = monthsEndingIn(month, 6).map((periodStart) => ({
    periodStart,
    spentCents: sumDates(spendByDate, `${periodStart}-01`, nextMonthStart(periodStart))
  }));
  return { daily, weekly, monthly };
}

export function budgetStatusSpentCents(
  transactions: Pick<BudgetActivityTransaction, "amount_cents" | "transfer_group_id">[]
) {
  return transactions.reduce((sum, transaction) => (transaction.transfer_group_id ? sum : sum + Math.abs(transaction.amount_cents)), 0);
}

function titleCase(value: string) {
  return value.replace(/[-_]+/g, " ").replace(/\w\S*/g, (word) => word[0].toUpperCase() + word.slice(1).toLowerCase());
}

function nextMonthStart(month: string) {
  const [year, monthIndex] = month.split("-").map(Number);
  return new Date(Date.UTC(year, monthIndex, 1)).toISOString().slice(0, 10);
}

function addMonths(month: string, offset: number) {
  const [year, monthIndex] = month.split("-").map(Number);
  const date = new Date(Date.UTC(year, monthIndex - 1 + offset, 1));
  return date.toISOString().slice(0, 7);
}

function addDays(date: string, offset: number) {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + offset)).toISOString().slice(0, 10);
}

function datesInMonth(month: string) {
  return Array.from({ length: daysInMonth(month) }, (_, index) => `${month}-${String(index + 1).padStart(2, "0")}`);
}

function weekStartsEndingIn(month: string, count: number) {
  const lastDay = `${month}-${String(daysInMonth(month)).padStart(2, "0")}`;
  const lastWeekStart = startOfWeekMonday(lastDay);
  return Array.from({ length: count }, (_, index) => addDays(lastWeekStart, (index - count + 1) * 7));
}

function monthsEndingIn(month: string, count: number) {
  return Array.from({ length: count }, (_, index) => addMonths(month, index - count + 1));
}

function startOfWeekMonday(date: string) {
  const [year, month, day] = date.split("-").map(Number);
  const value = new Date(Date.UTC(year, month - 1, day));
  const weekday = value.getUTCDay();
  return addDays(date, weekday === 0 ? -6 : 1 - weekday);
}

function sumDates(values: Map<string, number>, start: string, end: string) {
  let sum = 0;
  for (const [date, value] of values) if (date >= start && date < end) sum += value;
  return sum;
}

function daysInMonth(month: string) {
  const [year, monthIndex] = month.split("-").map(Number);
  return new Date(Date.UTC(year, monthIndex, 0)).getUTCDate();
}

function daysElapsedInMonth(month: string) {
  const now = new Date();
  const current = now.toISOString().slice(0, 7);
  if (month < current) return daysInMonth(month);
  if (month > current) return 0;
  return now.getUTCDate();
}

function daysLeftInMonth(month: string) {
  const now = new Date();
  const current = now.toISOString().slice(0, 7);
  if (month < current) return 0;
  if (month > current) return daysInMonth(month);
  return Math.max(0, daysInMonth(month) - now.getUTCDate() + 1);
}
