import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL?.trim();
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();

export const supabase: SupabaseClient<any> | null =
  url && anonKey ? createClient<any>(url, anonKey, { auth: { persistSession: true } }) : null;
