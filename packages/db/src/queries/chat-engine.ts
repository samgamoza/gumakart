import { eq, inArray } from "drizzle-orm";
import { getDb } from "../client";
import { chatEngineSettings } from "../schema/index";

/** GumaChat engine slice 3: which backend answers a shop's chats (docs/GUMACHAT-ENGINE-SPEC.md). */
export type ChatEngine = "admin" | "engine";

/**
 * The backend for each shop. A shop with no row is on admin. If the table is missing (migration
 * 0063 not applied yet) or the read fails, every shop is on admin: the engine then forwards
 * everything, as in slice 2.
 */
export async function getChatEngines(tenantIds: string[]): Promise<Map<string, ChatEngine>> {
  const out = new Map<string, ChatEngine>(tenantIds.map((id) => [id, "admin"]));
  const ids = [...new Set(tenantIds)];
  if (!ids.length) return out;
  try {
    const rows = await getDb()
      .select({ tenantId: chatEngineSettings.tenantId, engine: chatEngineSettings.engine })
      .from(chatEngineSettings)
      .where(inArray(chatEngineSettings.tenantId, ids));
    for (const r of rows) if (r.engine === "engine") out.set(r.tenantId, "engine");
  } catch (error) {
    console.error("[chat-engine] could not read chat_engine_settings; treating every shop as admin", error instanceof Error ? error.message : error);
  }
  return out;
}

export async function getChatEngine(tenantId: string): Promise<ChatEngine> {
  return (await getChatEngines([tenantId])).get(tenantId) ?? "admin";
}

/** Switch a shop's chats between admin and the engine. Rollback is setting it back to admin. */
export async function setChatEngine(tenantId: string, engine: ChatEngine): Promise<void> {
  await getDb()
    .insert(chatEngineSettings)
    .values({ tenantId, engine, updatedAt: new Date() })
    .onConflictDoUpdate({ target: chatEngineSettings.tenantId, set: { engine, updatedAt: new Date() } });
}

export async function clearChatEngine(tenantId: string): Promise<void> {
  await getDb().delete(chatEngineSettings).where(eq(chatEngineSettings.tenantId, tenantId));
}
