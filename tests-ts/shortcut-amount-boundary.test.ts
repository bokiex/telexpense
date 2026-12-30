import assert from "node:assert/strict";
import test from "node:test";
import { parseShortcutAmountCents, parseShortcutPayload } from "../lib/shortcuts";

test("Shortcut currency input rejects malformed thousands separators and coerced values", () => {
  assert.equal(parseShortcutAmountCents("S$1,234.50", undefined, "expense"), -123450);
  for (const amount of ["S$1,2", "1,,000", "12,34.00"]) {
    assert.throws(() => parseShortcutAmountCents(amount, undefined, "expense"), /Could not parse amount/);
  }
  for (const cents of [true, [10], "1e2", "0xff"]) {
    assert.throws(() => parseShortcutAmountCents(undefined, cents, "expense"), /non-zero integer/);
  }
});

test("Shortcut text inputs enforce the same storage range and nonzero amount as structured input", () => {
  for (const text of ["0 lunch", "21474836.48 lunch", "food, cash, lunch, 0", "food, cash, lunch, 21474836.48"]) {
    assert.throws(() => parseShortcutPayload({ text }), /non-zero|too large/);
  }
});
