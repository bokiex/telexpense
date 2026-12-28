import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireEnv } from "@/lib/env";

export class AuthError extends Error {
  readonly status = 401;

  constructor(message = "Invalid or missing API key") {
    super(message);
    this.name = "AuthError";
  }
}

export function validateApiKey(providedKey: string, expectedKey: string): boolean {
  const provided = Buffer.from(providedKey.trim(), "utf8");
  const expected = Buffer.from(expectedKey.trim(), "utf8");
  if (!expected.length || provided.length !== expected.length) return false;
  return crypto.timingSafeEqual(provided, expected);
}

export function parseOwnerUserId(raw: string): number {
  const parsed = Number(raw.trim());
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error("OWNER_USER_ID must be a positive integer");
  }
  return parsed;
}

export function getOwnerUserId(): number {
  return parseOwnerUserId(requireEnv("OWNER_USER_ID"));
}

export function authenticateRequest(request: Request): { userId: number } {
  const expectedKey = requireEnv("API_KEY");
  const providedKey = request.headers.get("x-api-key") || "";
  if (!validateApiKey(providedKey, expectedKey)) {
    throw new AuthError("Invalid or missing API key");
  }
  return { userId: getOwnerUserId() };
}

export function apiErrorResponse(error: unknown) {
  const message =
    error instanceof Error
      ? error.message
      : error && typeof error === "object" && "message" in error
        ? String((error as { message?: unknown }).message || "Unknown error")
        : "Unknown error";
  const status = error instanceof AuthError ? 401 : 400;
  return NextResponse.json({ error: message }, { status });
}
