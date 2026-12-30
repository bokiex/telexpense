import { expect, test } from "@playwright/test";
import { apiHeaders } from "./auth";

test("portfolio gains exclude contributions between skipped valuation months", async ({ request }) => {
  const headers = apiHeaders();
  const post = async (path: string, data: object) => {
    const response = await request.post(path, { headers, data });
    expect(response.status(), path).toBe(200);
    return response.json();
  };
  const { id: bank } = await post("/api/accounts", { name: "Portfolio fixture bank", accountKey: "portfolio-fixture-bank", accountType: "bank", openingBalanceCents: 100000 });
  const { id: accountId } = await post("/api/accounts", { name: "Portfolio fixture broker", accountKey: "portfolio-fixture-broker", accountType: "investment", openingBalanceCents: 20000 });
  await post("/api/portfolio-snapshots", { accountId, month: "2024-01", portfolioValueCents: 20000 });
  await post("/api/transfers", { fromAccountId: bank, toAccountId: accountId, amountCents: 5000, description: "February contribution", occurredOn: "2024-02-01" });
  await post("/api/portfolio-snapshots", { accountId, month: "2024-03", portfolioValueCents: 25000 });
  const response = await request.get("/api/summary?month=2024-03", { headers });
  expect(response.status()).toBe(200);
  expect((await response.json()).portfolioSnapshots).toEqual(expect.arrayContaining([
    expect.objectContaining({ accountId, contributionCents: 25000, monthlyContributionCents: 0, marketGainLossCents: 0 })
  ]));
});
