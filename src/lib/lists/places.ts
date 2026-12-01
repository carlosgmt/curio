import { and, asc, eq, isNull } from "drizzle-orm";
import { db, globalEntities, smartLists, userSaves } from "@/db";
import { matchesAutoRules } from "@/lib/lists/service";
import { ensureInstagramTopicSubBoards } from "@/lib/sync/instagramTopics";

export async function ensurePlacesBoardHierarchy(userId: string): Promise<{
  created: boolean;
  reparentedGranada: boolean;
  placesBoardId: string | null;
}> {
  const userBoards = await db
    .select()
    .from(smartLists)
    .where(eq(smartLists.userId, userId))
    .orderBy(asc(smartLists.positionIndex));

  let placesBoard = userBoards.find((b) => b.slug === "places") || null;
  const granadaBoard = userBoards.find((b) => b.slug === "granada") || null;
  let created = false;

  if (!placesBoard) {
    const rows = await db
      .select({ save: userSaves, entity: globalEntities })
      .from(userSaves)
      .leftJoin(globalEntities, eq(userSaves.entityId, globalEntities.id))
      .where(and(eq(userSaves.userId, userId), eq(userSaves.isPrivateMemo, false)));

    const hasPlaceSaves = rows.some((row) =>
      matchesAutoRules({ coreType: "PLACE" }, row, "places")
    );

    if (!hasPlaceSaves && !granadaBoard) {
      return { created: false, reparentedGranada: false, placesBoardId: null };
    }

    const rootBoards = userBoards.filter((b) => b.parentId === null);
    const nextPos =
      rootBoards.length > 0
        ? Math.max(...rootBoards.map((b) => b.positionIndex ?? 0)) + 1
        : 0;

    const [inserted] = await db
      .insert(smartLists)
      .values({
        userId,
        parentId: null,
        positionIndex: granadaBoard?.parentId === null ? granadaBoard.positionIndex : nextPos,
        title: "Places",
        slug: "places",
        description: "Saved restaurants, hotels, neighborhoods, and stops.",
        autoRules: { coreType: "PLACE" },
        visibility: "PRIVATE",
      })
      .returning();

    placesBoard = inserted;
    created = true;
  }

  let reparentedGranada = false;
  if (
    placesBoard &&
    granadaBoard &&
    granadaBoard.id !== placesBoard.id &&
    granadaBoard.parentId === null
  ) {
    await db
      .update(smartLists)
      .set({ parentId: placesBoard.id })
      .where(and(eq(smartLists.id, granadaBoard.id), isNull(smartLists.parentId)));
    reparentedGranada = true;
  }

  return {
    created,
    reparentedGranada,
    placesBoardId: placesBoard?.id || null,
  };
}

/**
 * Idempotently ensures default domain structure (Places root board + Granada sub-board,
 * plus Instagram Saves topic sub-boards).
 */
export async function ensureDefaultDomainBoards(userId: string): Promise<void> {
  try {
    await ensurePlacesBoardHierarchy(userId);
  } catch {
    // Non-fatal
  }
  try {
    await ensureInstagramTopicSubBoards(userId);
  } catch {
    // Non-fatal
  }
}
