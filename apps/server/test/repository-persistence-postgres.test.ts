import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loadDefaultCybersecurityPack } from "@sim/career-packs";
import { createInitialWorldState } from "@sim/core";
import type { EvidenceSignal, Reflection } from "@sim/schemas";
import { poolerCompatibleOptions } from "../src/db/connection.js";
import { PostgresRepository } from "../src/db/repository.js";
import { SessionConflictError } from "../src/domain/errors.js";
import type { StoredSession } from "../src/domain/session.js";
import { createAppRouter } from "../src/trpc/router.js";

const databaseUrl = process.env.TEST_DATABASE_URL;

const pack = loadDefaultCybersecurityPack();
const newState = () => createInitialWorldState(randomUUID(), 24, {}, pack);

function addAction(session: StoredSession) {
  const sequence = session.actionLog.length + 1;
  session.actionLog.push({
    sequence,
    interaction: {
      type: "workplace_interaction",
      interaction: { type: "open_artifact", artifactId: `artifact-${String(sequence)}` },
    },
  });
}

function addEvidence(session: StoredSession) {
  const signal: EvidenceSignal = {
    id: randomUUID(),
    sessionId: session.state.sessionId,
    actionId: "document_ticket",
    eventId: "suspicious-login-1",
    rhythm: "routine_monitoring",
    pacingMode: "standard",
    category: "behavioral",
    dimension: "communication",
    observation: `Observation ${String(session.evidence.length + 1)}: 'quoted' "text" \\ é`,
    occurredAt: new Date().toISOString(),
  };
  session.evidence.push(signal);
}

const reflectionFor = (sessionId: string): Reflection => ({
  id: randomUUID(),
  sessionId,
  eventId: "shift",
  enjoyment: "energizing",
  confidence: "comfortable",
  createdAt: new Date().toISOString(),
});

describe.skipIf(!databaseUrl)("Postgres persistence statements", () => {
  const statements: string[] = [];
  let sql: ReturnType<typeof postgres>;
  let repository: PostgresRepository;
  let owner: string;
  const owners: string[] = [];

  beforeAll(async () => {
    sql = postgres(databaseUrl ?? "", {
      ...poolerCompatibleOptions,
      max: 4,
      debug: (_connection, query) => {
        statements.push(query.trim().replace(/\s+/g, " "));
      },
    });
    // Settles driver type discovery before statements are counted.
    await sql`SELECT ${[1]}::int[]`;
  });
  beforeEach(async () => {
    owner = randomUUID();
    owners.push(owner);
    await sql`INSERT INTO auth.users (id) VALUES (${owner}::uuid)`;
    repository = new PostgresRepository(sql);
  });
  afterAll(async () => {
    await sql`DELETE FROM auth.users WHERE id = ANY(${owners}::uuid[])`;
    await sql.end();
  });

  async function count<T>(run: () => Promise<T>) {
    statements.length = 0;
    const result = await run();
    return { result, statements: [...statements] };
  }

  it("creates in one transaction and returns exactly what a read returns", async () => {
    const state = newState();
    const requestId = randomUUID();
    const created = await count(() =>
      repository.createSession(owner, state, requestId),
    );
    // BEGIN, lock, existence check, budget, insert, COMMIT.
    expect(created.statements).toHaveLength(6);
    // Serialized, because key order decides the order of client-view lists.
    expect(JSON.stringify(created.result)).toBe(
      JSON.stringify(await repository.getSession(owner, state.sessionId)),
    );
    const retry = await repository.createSession(owner, newState(), requestId);
    expect(JSON.stringify(retry)).toBe(JSON.stringify(created.result));
  });

  it("appends only new rows, with a constant statement count", async () => {
    const { sessionId } = (await repository.createSession(owner, newState())).state;
    for (let turn = 0; turn < 12; turn++) {
      const session = await repository.getSession(owner, sessionId);
      addAction(session);
      addEvidence(session);
      const saved = await count(() => repository.saveSession(session));
      // BEGIN, revision update, action insert, evidence insert, COMMIT.
      expect(saved.statements).toHaveLength(5);
      expect(saved.statements.some((query) => query.startsWith("DELETE"))).toBe(false);
      expect(await repository.getSession(owner, sessionId)).toEqual(session);
    }
  });

  it("saves the same loaded object repeatedly", async () => {
    const session = await repository.createSession(owner, newState());
    for (let turn = 0; turn < 3; turn++) {
      addAction(session);
      addEvidence(session);
      await repository.saveSession(session);
    }
    expect(session.revision).toBe(3);
    expect(await repository.getSession(owner, session.state.sessionId)).toEqual(session);
  });

  it("persists edits, removals and unknown session objects by replacing rows in order", async () => {
    const session = await repository.createSession(owner, newState());
    const { sessionId } = session.state;
    for (let index = 0; index < 5; index++) {
      addAction(session);
      addEvidence(session);
    }
    session.reflections.push({ ...reflectionFor(sessionId), note: "kept" });
    await repository.saveSession(session);

    const edited = await repository.getSession(owner, sessionId);
    const second = edited.evidence[1];
    if (!second) throw new Error("missing evidence");
    second.annotation = "my note";
    await repository.saveSession(edited);
    expect(await repository.getSession(owner, sessionId)).toEqual(edited);

    // A clone has no known stored rows, as in the complete_shift path.
    const clone = structuredClone(await repository.getSession(owner, sessionId));
    addAction(clone);
    const replaced = await count(() => repository.saveSession(clone));
    // BEGIN, update, three deletes, three bulk inserts, COMMIT.
    expect(replaced.statements).toHaveLength(9);
    expect(await repository.getSession(owner, sessionId)).toEqual(clone);

    const cleared = await repository.getSession(owner, sessionId);
    cleared.evidence = [];
    cleared.reflections = [];
    await repository.saveSession(cleared);
    expect(await repository.getSession(owner, sessionId)).toEqual(cleared);
    expect(cleared.actionLog).toHaveLength(6);
  });

  it("rejects stale and foreign saves without touching stored rows", async () => {
    const created = await repository.createSession(owner, newState());
    const { sessionId } = created.state;
    const stale = await repository.getSession(owner, sessionId);
    addAction(created);
    await repository.saveSession(created);
    await repository.submitReflection(owner, reflectionFor(sessionId));
    const expected = await repository.getSession(owner, sessionId);

    addAction(stale);
    addEvidence(stale);
    await expect(repository.saveSession(stale)).rejects.toBeInstanceOf(SessionConflictError);
    await expect(repository.saveSession(created)).rejects.toBeInstanceOf(SessionConflictError);
    const foreign = structuredClone(expected);
    foreign.ownerId = randomUUID();
    await expect(repository.saveSession(foreign)).rejects.toBeInstanceOf(SessionConflictError);
    expect(stale.revision).toBe(0);
    expect(await repository.getSession(owner, sessionId)).toEqual(expected);
  });

  it("rolls back the revision when a child insert fails, and the object stays retryable", async () => {
    const session = await repository.createSession(owner, newState());
    addAction(session);
    await repository.saveSession(session);
    const before = await repository.getSession(owner, session.state.sessionId);

    addAction(session);
    const duplicate = session.actionLog[0];
    if (!duplicate) throw new Error("missing action");
    session.actionLog.push(duplicate);
    await expect(repository.saveSession(session)).rejects.toMatchObject({ code: "23505" });
    expect(session.revision).toBe(1);
    expect(await repository.getSession(owner, session.state.sessionId)).toEqual(before);

    session.actionLog.pop();
    await repository.saveSession(session);
    expect(await repository.getSession(owner, session.state.sessionId)).toEqual(session);
  });

  it("lists every session from one snapshot without crossing child rows", async () => {
    const other = randomUUID();
    owners.push(other);
    await sql`INSERT INTO auth.users (id) VALUES (${other}::uuid)`;
    const foreign = await repository.createSession(other, newState());
    addAction(foreign);
    await repository.saveSession(foreign);

    const saved: StoredSession[] = [];
    for (let index = 0; index < 4; index++) {
      const session = await repository.createSession(owner, newState());
      for (let row = 0; row < index; row++) {
        addAction(session);
        addEvidence(session);
      }
      await repository.saveSession(session);
      saved.push(session);
    }
    const listed = await count(() => repository.listSessions(owner));
    // BEGIN, sessions, three child reads, COMMIT.
    expect(listed.statements).toHaveLength(6);
    expect(listed.result).toEqual(saved);
    expect(await repository.listSessions(randomUUID())).toEqual([]);

    // Listed sessions are saveable, as annotate and reset do.
    const last = listed.result.at(-1);
    if (!last) throw new Error("missing session");
    addAction(last);
    const append = await count(() => repository.saveSession(last));
    expect(append.statements).toHaveLength(4);
    expect(await repository.getSession(owner, last.state.sessionId)).toEqual(last);
  });

  it("records decisions in one statement and keeps the first choice", async () => {
    const { sessionId } = (await repository.createSession(owner, newState())).state;
    const row = (decisionId: string, choiceId: string) => ({
      sessionId,
      careerId: pack.career.id,
      careerVersion: "test-batch",
      decisionId,
      choiceId,
    });
    const batch = await count(() =>
      repository.saveCompletedDecisions([
        row("one", "first"),
        { ...row("two", "first"), optionSetKey: "[]" },
        row("one", "duplicate"),
      ]),
    );
    expect(batch.statements).toHaveLength(1);
    await repository.saveCompletedDecisions([row("two", "later"), row("three", "first")]);
    expect(
      await sql`SELECT decision_id, choice_id, option_set_key FROM decision_reviews
        WHERE session_id = ${sessionId}::uuid ORDER BY decision_id`,
    ).toEqual([
      { decision_id: "one", choice_id: "first", option_set_key: "" },
      { decision_id: "three", choice_id: "first", option_set_key: "" },
      { decision_id: "two", choice_id: "first", option_set_key: "[]" },
    ]);
    expect((await count(() => repository.saveCompletedDecisions([]))).statements).toHaveLength(0);
  });

  it("lists sharing grants through the router's ISO datetime contract", async () => {
    const recipient = randomUUID();
    owners.push(recipient);
    await sql`INSERT INTO auth.users (id) VALUES (${recipient}::uuid)`;
    const caller = createAppRouter(repository).createCaller({ userId: owner });
    const grant = await caller.sharing.grant({
      recipientId: recipient,
      categories: ["debrief"],
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });
    expect(await caller.sharing.list()).toEqual([grant]);
  });
});
