import { expect, test } from "@playwright/test";
import { launchAuthenticated } from "./auth";

test("a rejected modal save announces the error and keeps the draft", async ({ page }) => {
  await launchAuthenticated(page);
  await page.getByRole("navigation", { name: "App sections" }).getByRole("button", { name: "Accounts" }).click();
  await page.getByRole("button", { name: "Add Account" }).click();
  const dialog = page.getByRole("dialog", { name: "Add Account" });
  const name = dialog.getByLabel("Name", { exact: true });
  await name.fill("Draft wallet");
  await page.route("**/api/accounts", (route) => route.fulfill({
    status: 422, json: { error: "Account could not be saved." }
  }));
  const save = dialog.getByRole("button", { name: "Add Account" });
  await save.click();
  await expect(dialog.getByRole("alert")).toHaveText("Account could not be saved.");
  await expect(name).toHaveValue("Draft wallet");
  await expect(save).toBeEnabled();
});
