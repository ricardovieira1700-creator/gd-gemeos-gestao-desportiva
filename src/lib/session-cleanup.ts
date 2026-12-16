import type { SupabaseClient } from "@supabase/supabase-js";
import { clearLocalCache } from "./offline-cache";
import { clearQueuedMatchEvents, readQueuedMatchEvents } from "./offline-events";

export async function clearOfflineData(): Promise<boolean> {
  let queueCleared = true;
  try {
    await clearQueuedMatchEvents();
  } catch {
    queueCleared = false;
  }
  return clearLocalCache() && queueCleared;
}

export async function signOutAndClearOfflineData(client: SupabaseClient<any>): Promise<void> {
  const pendingEvents = await readQueuedMatchEvents().catch(() => null);
  if (pendingEvents === null) {
    if (!window.confirm("Não foi possível verificar as alterações offline. Terminar sessão tentará apagá-las deste dispositivo. Queres continuar?")) return;
  } else if (pendingEvents.length > 0) {
    const eventLabel = pendingEvents.length === 1 ? "alteração de jogo" : "alterações de jogo";
    const quantity = pendingEvents.length === 1 ? "Existe 1" : `Existem ${pendingEvents.length}`;
    if (!window.confirm(`${quantity} ${eventLabel} por sincronizar. Terminar sessão apaga essas alterações e os dados offline deste dispositivo. Sincroniza antes ou confirma para apagar e terminar sessão.`)) return;
  }

  const queueCleared = await clearOfflineData();
  const { error } = await client.auth.signOut();
  if (error) {
    window.alert("Não foi possível terminar sessão. Os dados offline já foram removidos; tenta novamente.");
    return;
  }
  if (!queueCleared) {
    window.alert("A sessão foi terminada, mas o navegador não conseguiu apagar todos os dados offline. Fecha o navegador antes de partilhar este dispositivo.");
  }
}
