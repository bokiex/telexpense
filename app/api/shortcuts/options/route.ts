import { NextRequest, NextResponse } from "next/server";
import { apiErrorResponse, authenticateRequest } from "@/lib/auth";
import { getStoredAccounts, getStoredCategories } from "@/lib/repository";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const { userId } = authenticateRequest(request);
    const [accounts, categories] = await Promise.all([
      getStoredAccounts(userId),
      getStoredCategories(userId)
    ]);

    return NextResponse.json({
      accounts: accounts
        .filter((account) => account.active && account.id !== null)
        .map((account) => ({
          id: Number(account.id),
          key: account.accountKey,
          name: account.name,
          accountType: account.accountType
        })),
      categories: categories
        .filter((category) => category.active)
        .map((category) => ({
          id: category.id,
          key: category.sourceKey,
          name: category.name,
          group: category.group,
          subcategories: category.subcategories.map((sub) => ({
            id: sub.id,
            name: sub.name
          }))
        }))
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
