import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL?.trim();
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();

// Capture the invitation before the auth client can change the address bar.
const callbackUrl = new URL(window.location.href);
const callbackHash = new URLSearchParams(callbackUrl.hash.slice(1));
const callbackType = callbackUrl.searchParams.get("type") ?? callbackHash.get("type");
const isPasswordCallback = ["invite", "recovery", "signup"].includes(callbackType ?? "");
const hasCallbackError = callbackUrl.searchParams.has("error") || callbackHash.has("error");

export const supabase: SupabaseClient<any> | null =
  url && anonKey ? createClient<any>(url, anonKey, { auth: { persistSession: true, detectSessionInUrl: false } }) : null;

type CallbackResult = "none" | "confirm" | "password" | "expired";
let callbackResult: Promise<CallbackResult> | undefined;
let confirmedCallback: Promise<CallbackResult> | undefined;

export function finishAuthCallback(client: SupabaseClient<any>): Promise<CallbackResult> {
  return callbackResult ??= processAuthCallback(client);
}

// Email scanners can open a link before its recipient. Verify a token hash only
// after the recipient explicitly chooses to continue.
export function confirmPasswordCallback(client: SupabaseClient<any>): Promise<CallbackResult> {
  return confirmedCallback ??= processAuthCallback(client, true);
}

async function processAuthCallback(client: SupabaseClient<any>, confirmed = false): Promise<CallbackResult> {
  const code = callbackUrl.searchParams.get("code");
  const tokenHash = callbackUrl.searchParams.get("token_hash");
  const accessToken = callbackHash.get("access_token");
  const refreshToken = callbackHash.get("refresh_token");
  if (!isPasswordCallback && !hasCallbackError && !code && !accessToken) return "none";
  if (tokenHash && isPasswordCallback && !hasCallbackError && !confirmed) return "confirm";
  try {
    if (hasCallbackError) return "expired";
    let result;
    if (tokenHash && isPasswordCallback) {
      result = await client.auth.verifyOtp({ token_hash: tokenHash, type: callbackType as "invite" | "recovery" | "signup" });
    } else if (code) {
      result = await client.auth.exchangeCodeForSession(code);
    } else if (accessToken && refreshToken) {
      result = await client.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
    } else {
      return "expired";
    }
    if (result.error || !result.data.session) return "expired";
    return isPasswordCallback || code || callbackUrl.searchParams.has("portal_invite") ? "password" : "none";
  } catch {
    return "expired";
  } finally {
    for (const key of ["code", "token_hash", "type", "error", "error_code", "error_description"]) callbackUrl.searchParams.delete(key);
    callbackUrl.hash = "";
    window.history.replaceState(null, "", `${callbackUrl.pathname}${callbackUrl.search}`);
  }
}
