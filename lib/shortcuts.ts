import { normalizeIdentity, resolveIdentity } from "@/lib/identity";
import {
  isConciseTransactionMessage,
  parseConciseCommandMessage,
  parseConciseTransactionMessage,
  parseTransactionMessage
} from "@/lib/parser";
import { isValidDate } from "@/lib/validation";
import type { StoredAccount, StoredCategory } from "@/lib/repository";

export type ShortcutKind = "expense" | "income" | "investment";

export type ShortcutTransactionRequest = {
  text?: string;
  kind?: string;
  amount?: number | string;
  amountCents?: number;
  description?: string;
  merchant?: string;
  account?: string;
  accountKey?: string;
  card?: string;
  category?: string;
  subcategory?: string;
  occurredOn?: string;
  notify?: boolean;
};

export type NormalizedShortcutInput = {
  kind: ShortcutKind;
  amountCents: number;
  description: string;
  accountHint: string | null;
  accountKey: string | null;
  categoryHint: string | null;
  subcategoryHint: string | null;
  occurredOn: string;
  notify: boolean;
};

export type ShortcutResolution = {
  account: Omit<StoredAccount, "balanceCents">;
  category: StoredCategory | null;
  subcategoryId: number | null;
  subcategoryName: string | null;
  usedUncategorisedFallback: boolean;
};

const VALID_KINDS = new Set<ShortcutKind>(["expense", "income", "investment"]);

export function todayInSingapore(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Singapore",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(now);
}

export function parseShortcutAmountCents(rawAmount: unknown, rawAmountCents: unknown, kind: ShortcutKind): number {
  let cents: number;
  if (rawAmountCents !== undefined && rawAmountCents !== null && rawAmountCents !== "") {
    const parsed = typeof rawAmountCents === "number" ||
      (typeof rawAmountCents === "string" && /^[+-]?\d+$/.test(rawAmountCents.trim()))
      ? Number(rawAmountCents) : NaN;
    if (!Number.isSafeInteger(parsed) || parsed === 0) {
      throw new Error("amountCents must be a non-zero integer.");
    }
    cents = Math.abs(parsed);
  } else if (typeof rawAmount === "number") {
    if (!Number.isFinite(rawAmount) || rawAmount === 0) {
      throw new Error("amount must be a non-zero number.");
    }
    cents = Math.round(Math.abs(rawAmount) * 100);
  } else if (typeof rawAmount === "string" && rawAmount.trim()) {
    const cleaned = rawAmount
      .trim()
      .replace(/^(?:SGD|S\$|\$)\s*/i, "")
      .trim();
    if (!/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(cleaned)) {
      throw new Error("Could not parse amount. Expected a number like 4.20.");
    }
    const parsed = Number(cleaned.replaceAll(",", ""));
    if (!Number.isFinite(parsed) || parsed === 0) {
      throw new Error("amount must be a non-zero number.");
    }
    cents = Math.round(Math.abs(parsed) * 100);
  } else {
    throw new Error("amount or amountCents is required.");
  }

  if (cents <= 0) throw new Error("Amount must be greater than zero.");
  if (!Number.isSafeInteger(cents) || cents > 2_147_483_647) {
    throw new Error("Amount is too large.");
  }
  return kind === "income" ? cents : -cents;
}

export function parseShortcutPayload(body: ShortcutTransactionRequest, now = new Date()): NormalizedShortcutInput {
  const notify = body.notify !== false;
  const accountKey = body.accountKey === undefined
    ? null
    : typeof body.accountKey === "string" ? body.accountKey.trim().toLowerCase() : "";
  if (accountKey === "") throw new Error("accountKey must be a non-empty account key.");
  const rawDate = typeof body.occurredOn === "string" ? body.occurredOn.trim() : "";
  const occurredOn = rawDate ? (isValidDate(rawDate) ? rawDate : (() => { throw new Error("occurredOn must be a valid YYYY-MM-DD date."); })()) : todayInSingapore(now);

  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (text) {
    const concise =
      parseConciseCommandMessage(text) ||
      (isConciseTransactionMessage(text) ? parseConciseTransactionMessage(text) : null);
    if (concise) {
      return {
        kind: concise.kind,
        amountCents: parseShortcutAmountCents(undefined, concise.amountCents, concise.kind),
        description: concise.description,
        accountHint: concise.accountHint,
        accountKey,
        categoryHint: concise.description,
        subcategoryHint: concise.description,
        occurredOn,
        notify
      };
    }

    const parsed = parseTransactionMessage(text);
    if (parsed.kind === "transfer") {
      throw new Error("Transfers are not supported by the shortcut endpoint.");
    }
    return {
      kind: parsed.kind,
      amountCents: parseShortcutAmountCents(undefined, parsed.amountCents, parsed.kind),
      description: parsed.description,
      accountHint: parsed.account,
      accountKey,
      categoryHint: parsed.category,
      subcategoryHint: parsed.category,
      occurredOn,
      notify
    };
  }

  const rawKind = String(body.kind || "expense").trim().toLowerCase() as ShortcutKind;
  if (!VALID_KINDS.has(rawKind)) {
    throw new Error("kind must be expense, income, or investment.");
  }
  const amountCents = parseShortcutAmountCents(body.amount, body.amountCents, rawKind);
  const description = String(body.description || body.merchant || "").trim() || "Apple Pay";
  const accountHint = String(body.account || body.card || "").trim() || null;
  const categoryHint = String(body.category || "").trim() || null;
  const subcategoryHint = String(body.subcategory || "").trim() || null;

  return {
    kind: rawKind,
    amountCents,
    description,
    accountHint,
    accountKey,
    categoryHint,
    subcategoryHint,
    occurredOn,
    notify
  };
}

export function resolveShortcutAccount(
  accountHint: string | null,
  accounts: Omit<StoredAccount, "balanceCents">[],
  lastUsedAccountId: number | null,
  accountKey: string | null = null
): Omit<StoredAccount, "balanceCents"> {
  const active = accounts.filter((item) => item.active && item.id !== null);
  if (accountKey !== null) {
    const account = active.find((item) => item.accountKey === accountKey);
    if (!account) throw new Error("No active account matches accountKey.");
    return account;
  }

  if (!active.length) {
    throw new Error("No active accounts exist. Add an account in the dashboard first.");
  }

  if (accountHint) {
    const normalizedHint = normalizeIdentity(accountHint);
    const resolved = resolveIdentity(
      accountHint,
      active.map((item) => ({
        id: Number(item.id),
        canonical: item.name,
        aliases: [item.accountKey, item.institution || ""].filter(Boolean)
      }))
    );
    if (resolved.status === "matched") {
      const matched = active.find((item) => item.id === resolved.candidate.id);
      if (matched) return matched;
    }

    // Apple Pay often sends a full card name like "DBS Live Fresh" while the account may be named "DBS".
    const containsMatch = active.filter((item) => {
      const name = normalizeIdentity(item.name);
      const key = normalizeIdentity(item.accountKey);
      return (
        (name.length >= 2 && (normalizedHint.includes(name) || name.includes(normalizedHint))) ||
        (key.length >= 2 && (normalizedHint.includes(key) || key.includes(normalizedHint)))
      );
    });
    if (containsMatch.length === 1) return containsMatch[0];
  }

  if (lastUsedAccountId !== null) {
    const lastUsed = active.find((item) => item.id === lastUsedAccountId);
    if (lastUsed) return lastUsed;
  }

  return active[0];
}

export function resolveShortcutCategory(
  categoryHint: string | null,
  subcategoryHint: string | null,
  categories: StoredCategory[]
): { category: StoredCategory | null; subcategoryId: number | null; subcategoryName: string | null } {
  const active = categories.filter((item) => item.active);

  if (subcategoryHint) {
    const normalizedSub = normalizeIdentity(subcategoryHint);
    const subMatches: { category: StoredCategory; subcategory: { id: number; name: string } }[] = [];
    for (const category of active) {
      if (categoryHint) {
        const normalizedCat = normalizeIdentity(categoryHint);
        const matchesParent =
          normalizeIdentity(category.sourceName) === normalizedCat ||
          normalizeIdentity(category.sourceKey) === normalizedCat ||
          normalizeIdentity(category.name) === normalizedCat;
        if (!matchesParent && categoryHint !== subcategoryHint) continue;
      }
      for (const sub of category.subcategories) {
        if (normalizeIdentity(sub.name) === normalizedSub) {
          subMatches.push({ category, subcategory: sub });
        }
      }
    }
    if (subMatches.length === 1) {
      return {
        category: subMatches[0].category,
        subcategoryId: subMatches[0].subcategory.id,
        subcategoryName: subMatches[0].subcategory.name
      };
    }
  }

  if (categoryHint) {
    const resolved = resolveIdentity(
      categoryHint,
      active.map((item) => ({
        id: item.id,
        canonical: item.sourceName,
        aliases: [item.name, item.sourceKey, ...item.subcategories.map((sub) => sub.name)]
      }))
    );
    if (resolved.status === "matched") {
      const category = active.find((item) => item.id === resolved.candidate.id) || null;
      if (category) {
        const normalizedHint = normalizeIdentity(categoryHint);
        const sub = category.subcategories.find((item) => normalizeIdentity(item.name) === normalizedHint) || null;
        return {
          category,
          subcategoryId: sub ? sub.id : null,
          subcategoryName: sub ? sub.name : null
        };
      }
    }
  }

  return { category: null, subcategoryId: null, subcategoryName: null };
}

export function formatShortcutSummary(params: {
  amountCents: number;
  description: string;
  categoryName: string;
  subcategoryName: string | null;
  accountName: string;
}): string {
  const sign = params.amountCents < 0 ? "-" : "+";
  const dollars = (Math.abs(params.amountCents) / 100).toFixed(2);
  const label = params.subcategoryName
    ? `${params.categoryName} / ${params.subcategoryName}`
    : params.categoryName;
  return `Logged ${sign}$${dollars} (${params.description}) · ${label} · ${params.accountName}`;
}
