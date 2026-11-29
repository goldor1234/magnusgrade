import { createClient } from "@supabase/supabase-js";
import { newSeed } from "./fair";

export const sb = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  auth: { persistSession: false },
});

/** Реферал из start-параметра вида ref_12345 */
export const parseRef = (s?: string | null): number | null => {
  const m = /^ref_(\d{3,15})$/.exec(s || "");
  return m ? Number(m[1]) : null;
};

async function withSeeds(user: any) {
  if (user.server_seed && user.client_seed) return user;
  const patch = { server_seed: user.server_seed || newSeed(), client_seed: user.client_seed || newSeed().slice(0, 16) };
  const { data } = await sb.from("users").update(patch).eq("user_id", user.user_id).select().single();
  return data || { ...user, ...patch };
}

export async function ensureUser(id: number, username: string | null, ref?: number | null) {
  const found = await sb.from("users").select("*").eq("user_id", id).maybeSingle();
  if (found.error) throw new Error(`ensureUser.select: ${found.error.message}`);
  if (found.data) {
    if (username && found.data.username !== username) await sb.from("users").update({ username }).eq("user_id", id);
    return { user: await withSeeds(found.data), isNew: false };
  }
  let referred_by: number | null = null;
  if (ref && ref !== id) {
    const r = await sb.from("users").select("user_id").eq("user_id", ref).maybeSingle();
    if (r.data) referred_by = ref;
  }
  const ins = await sb.from("users")
    .insert({ user_id: id, username, referred_by, server_seed: newSeed(), client_seed: newSeed().slice(0, 16) })
    .select().single();
  if (ins.error) {
    const again = await sb.from("users").select("*").eq("user_id", id).maybeSingle();
    if (again.data) return { user: await withSeeds(again.data), isNew: false };
    throw new Error(`ensureUser: insert failed (${ins.error.message})`);
  }
  return { user: ins.data, isNew: true };
}

export async function changeBalance(uid: number, amount: number): Promise<number | null> {
  const { data, error } = await sb.rpc("change_balance", { p_user: uid, p_amount: amount });
  if (error) throw error;
  return data;
}

/** Сколько можно вывести: баланс минус бонус, заблокированный вейджером. */
export const withdrawable = (u: any) => Math.max(0, Number(u.balance) - Number(u.bonus_locked || 0));
