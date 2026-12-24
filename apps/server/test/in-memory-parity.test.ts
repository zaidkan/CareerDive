import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import { loadDefaultCybersecurityPack } from "@sim/career-packs";
import { createInitialWorldState } from "@sim/core";
import { SessionConflictError } from "../src/domain/errors.js";
import { InMemoryRepository } from "../src/repository/in-memory.js";

it("refuses to recreate a deleted session or save over another owner's", async () => {
  const repository = new InMemoryRepository();
  const state = createInitialWorldState(
    randomUUID(),
    24,
    {},
    loadDefaultCybersecurityPack(),
  );
  const session = await repository.createSession("owner", state);
  await expect(
    repository.saveSession({ ...session, ownerId: "other" }),
  ).rejects.toBeInstanceOf(SessionConflictError);
  await repository.saveSession(session);
  await repository.deleteSession("owner", state.sessionId);
  await expect(repository.saveSession(session)).rejects.toBeInstanceOf(
    SessionConflictError,
  );
  expect(await repository.listSessions("owner")).toEqual([]);
});

it("stops listing a sharing grant once it expires", async () => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(0);
  try {
    const repository = new InMemoryRepository();
    await repository.createGrant("owner", {
      recipientId: "recipient",
      categories: ["debrief"],
      expiresAt: new Date(1_000).toISOString(),
    });
    expect(await repository.listGrants("owner")).toHaveLength(1);
    clock.mockReturnValue(1_000);
    expect(await repository.listGrants("owner")).toHaveLength(0);
  } finally {
    clock.mockRestore();
  }
});
