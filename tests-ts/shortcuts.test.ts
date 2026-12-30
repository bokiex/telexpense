import assert from "node:assert/strict";
import test from "node:test";
import {
  formatShortcutSummary,
  parseShortcutAmountCents,
  parseShortcutPayload,
  resolveShortcutAccount,
  resolveShortcutCategory
} from "../lib/shortcuts";
import type { StoredAccount, StoredCategory } from "../lib/repository";

const sampleAccounts: Omit<StoredAccount, "balanceCents">[] = [
  {
    id: 1,
    accountKey: "dbs",
    name: "DBS",
    institution: "DBS Bank",
    accountType: "bank",
    openingBalanceCents: 0,
    color: "#60a5fa",
    icon: "Wallet",
    active: true
  },
  {
    id: 2,
    accountKey: "uob-one",
    name: "UOB One",
    institution: "UOB",
    accountType: "card",
    openingBalanceCents: 0,
    color: "#fb923c",
    icon: "Wallet",
    active: true
  }
];

const sampleCategories: StoredCategory[] = [
  {
    id: 10,
    sourceKey: "food",
    sourceName: "food",
    name: "Food",
    group: "Needs",
    color: "#fb923c",
    icon: "ShoppingCart",
    active: true,
    subcategories: [
      { id: 101, name: "Eat Out" },
      { id: 102, name: "Groceries" }
    ]
  },
  {
    id: 11,
    sourceKey: "salary",
    sourceName: "salary",
    name: "Salary",
    group: "Savings",
    color: "#4ade80",
    icon: "Briefcase",
    active: true,
    subcategories: []
  }
];

test("parseShortcutAmountCents handles numeric and Apple Pay currency strings", () => {
  assert.equal(parseShortcutAmountCents(4.2, undefined, "expense"), -420);
  assert.equal(parseShortcutAmountCents("S$12.50", undefined, "expense"), -1250);
  assert.equal(parseShortcutAmountCents("SGD 1,234.56", undefined, "income"), 123456);
  assert.equal(parseShortcutAmountCents("$8", undefined, "investment"), -800);
  assert.equal(parseShortcutAmountCents(undefined, 990, "expense"), -990);
  assert.throws(() => parseShortcutAmountCents("free", undefined, "expense"), /Could not parse amount/);
  assert.throws(() => parseShortcutAmountCents(0, undefined, "expense"), /non-zero/);
  assert.throws(() => parseShortcutAmountCents("21474836.48", undefined, "expense"), /too large/);
});

test("parseShortcutPayload supports quick text and structured Apple Pay payloads", () => {
  const fixedNow = new Date("2026-12-28T03:00:00Z");

  const quick = parseShortcutPayload({ text: "4.20 eat out @dbs" }, fixedNow);
  assert.equal(quick.kind, "expense");
  assert.equal(quick.amountCents, -420);
  assert.equal(quick.description, "eat out");
  assert.equal(quick.accountHint, "dbs");
  assert.equal(quick.accountKey, null);
  assert.equal(quick.occurredOn, "2026-12-28");

  const incomeQuick = parseShortcutPayload({ text: "/income 5000 salary @dbs" }, fixedNow);
  assert.equal(incomeQuick.kind, "income");
  assert.equal(incomeQuick.amountCents, 500000);

  const applePay = parseShortcutPayload(
    {
      amount: "S$6.80",
      merchant: "YA KUN KAYA TOAST",
      card: "DBS Live Fresh"
    },
    fixedNow
  );
  assert.equal(applePay.kind, "expense");
  assert.equal(applePay.amountCents, -680);
  assert.equal(applePay.description, "YA KUN KAYA TOAST");
  assert.equal(applePay.accountHint, "DBS Live Fresh");
  assert.equal(applePay.categoryHint, null);
});

test("resolveShortcutAccount matches card substrings and falls back to last-used account", () => {
  const byCard = resolveShortcutAccount("DBS Live Fresh", sampleAccounts, 2);
  assert.equal(byCard.id, 1);

  const fallback = resolveShortcutAccount("Unknown Card", sampleAccounts, 2);
  assert.equal(fallback.id, 2);

  const firstActive = resolveShortcutAccount(null, sampleAccounts, null);
  assert.equal(firstActive.id, 1);
});

test("resolveShortcutCategory matches category/subcategory and returns null for unknown merchants", () => {
  const sub = resolveShortcutCategory("eat out", "eat out", sampleCategories);
  assert.equal(sub.category?.id, 10);
  assert.equal(sub.subcategoryId, 101);

  const unknown = resolveShortcutCategory(null, null, sampleCategories);
  assert.equal(unknown.category, null);
  assert.equal(unknown.subcategoryId, null);

  const unrecognized = resolveShortcutCategory("YA KUN KAYA TOAST", "YA KUN KAYA TOAST", sampleCategories);
  assert.equal(unrecognized.category, null);
});

test("formatShortcutSummary builds notification text", () => {
  assert.equal(
    formatShortcutSummary({
      amountCents: -420,
      description: "Ya Kun",
      categoryName: "Uncategorised",
      subcategoryName: null,
      accountName: "DBS"
    }),
    "Logged -$4.20 (Ya Kun) · Uncategorised · DBS"
  );
});
