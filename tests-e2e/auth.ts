import { expect, type Page } from "@playwright/test";

function testApiKey() {
  const key = process.env.API_KEY;
  if (process.env.TELEXPENSE_E2E !== "1" || !key) throw new Error("Run this journey with npm run test:e2e.");
  return key;
}

export function apiHeaders() {
  return { "X-API-Key": testApiKey() };
}

export async function launchAuthenticated(page: Page) {
  await page.goto("/");
  await page.getByLabel("API Key", { exact: true }).fill(testApiKey());
  await page.getByRole("button", { name: "Unlock Dashboard" }).click();
  await expect(page.getByRole("heading", { name: "New transaction" })).toBeVisible();
}
