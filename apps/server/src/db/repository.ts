import postgres from "postgres";
import { poolerCompatibleOptions } from "./connection.js";
import {
  ActionLogEntrySchema,
  EvidenceSignalSchema,
  ReflectionSchema,
  WorldStateSchema,
} from "@sim/schemas";
import {
  GrantNotFoundError,
  SessionNotFoundError,
  SessionConflictError,
  WriteBudgetError,
} from "../domain/errors.js";
import type { SharingGrant, StoredSession } from "../domain/session.js";
import type {
  CohortCount,
  CompletedDecision,
} from "../domain/decision-review.js";
import type { SimulationRepository } from "../repository/types.js";
import {
  SESSION_CREATIONS_PER_HOUR,
  REFLECTIONS_PER_HOUR,
  REFLECTIONS_PER_SESSION,
} from "../repository/write-budgets.js";
import type { Reflection } from "@sim/schemas";

type SqlClient = ReturnType<typeof postgres>;

type SessionRow = {
  id: string;
  revision: number;
  owner_id: string;
  current_state: unknown;
};

type ChildTable = "actionLog" | "evidence" | "reflections";

/** Child rows known to be stored at one revision, serialized to detect edits. */
type PersistedRows = {
  sessionId: string;
  revision: number;
  rows: Record<ChildTable, string[]>;
};

function bySession<Row extends { session_id: string }>(rows: Row[]) {
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const group = groups.get(row.session_id);
    if (group) group.push(row);
    else groups.set(row.session_id, [row]);
  }
  return groups;
}

export class PostgresRepository implements SimulationRepository {
  readonly #sql: SqlClient;
  readonly #persisted = new WeakMap<StoredSession, PersistedRows>();

  constructor(sql: SqlClient) {
    this.#sql = sql;
  }

  #remember(session: StoredSession): StoredSession {
    this.#persisted.set(session, {
      sessionId: session.state.sessionId,
      revision: session.revision ?? 0,
      rows: {
        actionLog: session.actionLog.map((row) => JSON.stringify(row)),
        evidence: session.evidence.map((row) => JSON.stringify(row)),
        reflections: session.reflections.map((row) => JSON.stringify(row)),
      },
    });
    return session;
  }

  /**
   * Number of leading rows already stored unchanged, or undefined when the table
   * must be replaced. Every child write bumps the session revision, so the rows
   * read at a revision are still the stored rows while that revision matches.
   */
  #storedPrefix(
    session: StoredSession,
    table: ChildTable,
  ): number | undefined {
    const persisted = this.#persisted.get(session);
    if (
      persisted?.sessionId !== session.state.sessionId ||
      persisted.revision !== (session.revision ?? 0)
    )
      return undefined;
    const stored = persisted.rows[table];
    const current = session[table];
    return stored.length <= current.length &&
      stored.every((row, index) => row === JSON.stringify(current[index]))
      ? stored.length
      : undefined;
  }

  async #consumeBudget(
    tx: postgres.TransactionSql,
    ownerId: string,
    operation: "session" | "reflection",
    limit: number,
  ) {
    const accepted = await tx`
      INSERT INTO session_write_limits (owner_id, operation, write_count)
      VALUES (${ownerId}::uuid, ${operation}, 1)
      ON CONFLICT (owner_id, operation) DO UPDATE SET
        write_count = CASE WHEN session_write_limits.window_started_at <= now() - interval '1 hour'
          THEN 1 ELSE session_write_limits.write_count + 1 END,
        window_started_at = CASE WHEN session_write_limits.window_started_at <= now() - interval '1 hour'
          THEN now() ELSE session_write_limits.window_started_at END
      WHERE session_write_limits.window_started_at <= now() - interval '1 hour'
        OR session_write_limits.write_count < ${limit}
      RETURNING owner_id
    `;
    if (!accepted.length) throw new WriteBudgetError();
  }

  async createSession(
    ownerId: string,
    state: StoredSession["state"],
    createRequestId?: string,
  ): Promise<StoredSession> {
    const requestId = createRequestId ?? state.sessionId;
    const result = await this.#sql.begin(async (tx) => {
      // Same owner/request retries serialize across replicas and remain free.
      await tx`SELECT pg_advisory_xact_lock(hashtextextended(${ownerId}, 7413))`;
      const existing = await tx<
        { id: string }[]
      >`SELECT id FROM simulation_sessions
        WHERE owner_id = ${ownerId}::uuid AND create_request_id = ${requestId}::uuid`;
      if (existing[0]) return { existingId: existing[0].id };
      await this.#consumeBudget(
        tx,
        ownerId,
        "session",
        SESSION_CREATIONS_PER_HOUR,
      );
      // Return the stored state: jsonb reorders keys, which orders the client view.
      const inserted = await tx<SessionRow[]>`
      INSERT INTO simulation_sessions (
        id, owner_id, career_id, session_kind, pacing_mode, seed, current_state, create_request_id
      ) VALUES (
        ${state.sessionId}::uuid,
        ${ownerId}::uuid,
        'cybersecurity_analyst',
        ${state.sessionKind},
        ${state.pacingMode},
        ${state.seed},
        ${tx.json(state)},
        ${requestId}::uuid
      )
      RETURNING id, owner_id, current_state, revision
    `;
      return { created: inserted[0] };
    });
    if (result.existingId) return this.getSession(ownerId, result.existingId);
    if (!result.created) throw new SessionNotFoundError();
    return this.#remember({
      revision: result.created.revision,
      ownerId: result.created.owner_id,
      state: WorldStateSchema.parse(result.created.current_state),
      actionLog: [],
      evidence: [],
      reflections: [],
    });
  }

  async submitReflection(
    ownerId: string,
    reflection: Reflection,
  ): Promise<Reflection> {
    return this.#sql.begin(async (tx) => {
      // Row lock serializes reflections with each other and authoritative saves.
      const session = await tx`SELECT id FROM simulation_sessions
        WHERE id = ${reflection.sessionId}::uuid AND owner_id = ${ownerId}::uuid FOR UPDATE`;
      if (!session.length) throw new SessionNotFoundError();
      const existing = await tx<
        { id: string; created_at: Date }[]
      >`SELECT id, created_at FROM reflections
        WHERE session_id = ${reflection.sessionId}::uuid AND owner_id = ${ownerId}::uuid
          AND event_id = ${reflection.eventId} AND enjoyment = ${reflection.enjoyment}
          AND confidence = ${reflection.confidence} AND note IS NOT DISTINCT FROM ${reflection.note ?? null}
        ORDER BY created_at, id LIMIT 1`;
      if (existing[0])
        return {
          ...reflection,
          id: existing[0].id,
          createdAt: existing[0].created_at.toISOString(),
        };
      const counts = await tx<
        { count: number }[]
      >`SELECT count(*)::int AS count FROM reflections
        WHERE session_id = ${reflection.sessionId}::uuid AND owner_id = ${ownerId}::uuid`;
      if ((counts[0]?.count ?? 0) >= REFLECTIONS_PER_SESSION)
        throw new WriteBudgetError();
      await this.#consumeBudget(
        tx,
        ownerId,
        "reflection",
        REFLECTIONS_PER_HOUR,
      );
      await tx`INSERT INTO reflections (id, session_id, owner_id, event_id, enjoyment, confidence, note, created_at)
        VALUES (${reflection.id}::uuid, ${reflection.sessionId}::uuid, ${ownerId}::uuid, ${reflection.eventId},
          ${reflection.enjoyment}, ${reflection.confidence}, ${reflection.note ?? null}, ${reflection.createdAt}::timestamptz)`;
      // A gameplay write fetched before this insert must conflict, never erase it.
      await tx`UPDATE simulation_sessions SET revision = revision + 1
        WHERE id = ${reflection.sessionId}::uuid AND owner_id = ${ownerId}::uuid`;
      return reflection;
    });
  }

  async getSession(ownerId: string, sessionId: string): Promise<StoredSession> {
    const [session] = await this.#loadSessions(ownerId, sessionId);
    if (!session) throw new SessionNotFoundError();
    return session;
  }

  /** One session, or every session the owner has, from a single snapshot. */
  async #loadSessions(
    ownerId: string,
    sessionId?: string,
  ): Promise<StoredSession[]> {
    return this.#sql.begin(
      "isolation level repeatable read read only",
      async (tx) => {
        const rows = await tx<SessionRow[]>`
          SELECT id, owner_id, current_state, revision
          FROM simulation_sessions
          WHERE owner_id = ${ownerId}::uuid
            ${sessionId === undefined ? tx`` : tx`AND id = ${sessionId}::uuid`}
          ORDER BY created_at
        `;
        if (rows.length === 0) return [];
        const ids = rows.map(({ id }) => id);
        // created_at orders appended rows; ctid keeps insertion order for rows
        // written together, which share one transaction timestamp.
        const [actionRows, evidenceRows, reflectionRows] = await Promise.all([
          tx<{ session_id: string; sequence: number; action: unknown }[]>`
            SELECT session_id, sequence, action FROM action_log
            WHERE session_id = ANY(${ids}::uuid[]) AND owner_id = ${ownerId}::uuid
            ORDER BY session_id, sequence
          `,
          tx<{ session_id: string; payload: unknown }[]>`
            SELECT session_id, jsonb_strip_nulls(jsonb_build_object(
              'id', id,
              'sessionId', session_id,
              'actionId', provenance->>'actionId',
              'eventId', provenance->>'eventId',
              'rhythm', provenance->>'rhythm',
              'pacingMode', provenance->>'pacingMode',
              'category', category,
              'dimension', dimension,
              'observation', observation,
              'occurredAt', provenance->>'occurredAt',
              'annotation', user_annotation
            )) AS payload
            FROM evidence_signals
            WHERE session_id = ANY(${ids}::uuid[]) AND owner_id = ${ownerId}::uuid
            ORDER BY created_at, ctid
          `,
          tx<{ session_id: string; payload: unknown }[]>`
            SELECT session_id, jsonb_strip_nulls(jsonb_build_object(
              'id', id,
              'sessionId', session_id,
              'eventId', event_id,
              'enjoyment', enjoyment,
              'confidence', confidence,
              'note', note,
              'createdAt', to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
            )) AS payload
            FROM reflections
            WHERE session_id = ANY(${ids}::uuid[]) AND owner_id = ${ownerId}::uuid
            ORDER BY created_at, ctid
          `,
        ]);
        const actions = bySession(actionRows);
        const evidence = bySession(evidenceRows);
        const reflections = bySession(reflectionRows);
        return rows.map((row) =>
          this.#remember({
            revision: row.revision,
            ownerId: row.owner_id,
            state: WorldStateSchema.parse(row.current_state),
            actionLog: (actions.get(row.id) ?? []).map((entry) =>
              ActionLogEntrySchema.parse({
                sequence: entry.sequence,
                interaction: entry.action,
              }),
            ),
            evidence: (evidence.get(row.id) ?? []).map(({ payload }) =>
              EvidenceSignalSchema.parse(payload),
            ),
            reflections: (reflections.get(row.id) ?? []).map(({ payload }) =>
              ReflectionSchema.parse(payload),
            ),
          }),
        );
      },
    );
  }

  async saveSession(session: StoredSession): Promise<void> {
    const { sessionId } = session.state;
    const { ownerId } = session;
    await this.#sql.begin(async (tx) => {
      const updated = await tx`
        UPDATE simulation_sessions
        SET revision = revision + 1, current_state = ${tx.json(session.state)},
            completed_at = CASE WHEN ${session.state.completedActionIds.includes("complete_shift")}
              THEN COALESCE(completed_at, now()) ELSE completed_at END
        WHERE id = ${sessionId}::uuid
          AND owner_id = ${ownerId}::uuid
          AND revision = ${session.revision ?? 0}
        RETURNING id
      `;
      if (updated.length === 0) throw new SessionConflictError();

      // Append new rows only; edited, removed or unknown rows replace the table.
      // Rows travel as one JSON parameter, so no bind-parameter limit applies.
      const actionsStored = this.#storedPrefix(session, "actionLog");
      if (actionsStored === undefined)
        await tx`DELETE FROM action_log
          WHERE session_id = ${sessionId}::uuid AND owner_id = ${ownerId}::uuid`;
      const actions = session.actionLog.slice(actionsStored ?? 0);
      if (actions.length)
        await tx`
          INSERT INTO action_log (
            session_id, owner_id, sequence, action, accepted_delta
          )
          SELECT ${sessionId}::uuid, ${ownerId}::uuid, sequence, interaction, '{}'::jsonb
          FROM jsonb_to_recordset(${tx.json(actions)}::jsonb)
            AS entry(sequence integer, interaction jsonb)
        `;

      const evidenceStored = this.#storedPrefix(session, "evidence");
      if (evidenceStored === undefined)
        await tx`DELETE FROM evidence_signals
          WHERE session_id = ${sessionId}::uuid AND owner_id = ${ownerId}::uuid`;
      const evidence = session.evidence.slice(evidenceStored ?? 0);
      if (evidence.length)
        await tx`
          INSERT INTO evidence_signals (
            id, session_id, owner_id, category, dimension,
            observation, provenance, user_annotation
          )
          SELECT id, ${sessionId}::uuid, ${ownerId}::uuid, category, dimension,
            observation, provenance, annotation
          FROM jsonb_to_recordset(${tx.json(
            evidence.map((signal) => ({
              id: signal.id,
              category: signal.category,
              dimension: signal.dimension,
              observation: signal.observation,
              provenance: {
                actionId: signal.actionId,
                eventId: signal.eventId,
                rhythm: signal.rhythm,
                pacingMode: signal.pacingMode,
                occurredAt: signal.occurredAt,
              },
              annotation: signal.annotation,
            })),
          )}::jsonb) AS signal(
            id uuid, category text, dimension text,
            observation text, provenance jsonb, annotation text
          )
        `;

      const reflectionsStored = this.#storedPrefix(session, "reflections");
      if (reflectionsStored === undefined)
        await tx`DELETE FROM reflections
          WHERE session_id = ${sessionId}::uuid AND owner_id = ${ownerId}::uuid`;
      const reflections = session.reflections.slice(reflectionsStored ?? 0);
      if (reflections.length)
        await tx`
          INSERT INTO reflections (
            id, session_id, owner_id, event_id, enjoyment,
            confidence, note, created_at
          )
          SELECT id, ${sessionId}::uuid, ${ownerId}::uuid, "eventId", enjoyment,
            confidence, note, "createdAt"
          FROM jsonb_to_recordset(${tx.json(reflections)}::jsonb) AS reflection(
            id uuid, "eventId" text, enjoyment text,
            confidence text, note text, "createdAt" timestamptz
          )
        `;
    });
    session.revision = (session.revision ?? 0) + 1;
    this.#remember(session);
  }

  async saveCompletedDecisions(decisions: CompletedDecision[]): Promise<void> {
    if (decisions.length === 0) return;
    const rows = decisions.map((decision) => ({
      session_id: decision.sessionId,
      career_id: decision.careerId,
      career_version: decision.careerVersion,
      decision_id: decision.decisionId,
      choice_id: decision.choiceId,
      option_set_key: decision.optionSetKey ?? "",
    }));
    await this.#sql`
      INSERT INTO decision_reviews ${this.#sql(rows)}
      ON CONFLICT (session_id, decision_id) DO NOTHING
    `;
  }

  async getRecordedDecisionIds(
    sessionId: string,
    careerId: string,
    careerVersion: string,
  ): Promise<string[]> {
    const rows = await this.#sql<{ decision_id: string }[]>`
      SELECT decision_id FROM decision_reviews
      WHERE session_id = ${sessionId}::uuid
        AND career_id = ${careerId} AND career_version = ${careerVersion}
    `;
    return rows.map(({ decision_id }) => decision_id);
  }

  async getCohortCounts(
    careerId: string,
    careerVersion: string,
  ): Promise<CohortCount[]> {
    const rows = await this.#sql<
      {
        decision_id: string;
        choice_id: string;
        option_set_key: string;
        count: string;
      }[]
    >`
      SELECT d.decision_id, d.choice_id, d.option_set_key, count(*)::text AS count
      FROM decision_reviews d
      JOIN simulation_sessions s ON s.id = d.session_id
      WHERE d.career_id = ${careerId} AND d.career_version = ${careerVersion}
        AND s.completed_at IS NOT NULL AND s.session_kind = 'assessed'
      GROUP BY d.decision_id, d.choice_id, d.option_set_key
    `;
    return rows.map((row) => ({
      decisionId: row.decision_id,
      choiceId: row.choice_id,
      optionSetKey: row.option_set_key,
      count: Number(row.count),
    }));
  }

  async deleteSession(ownerId: string, sessionId: string): Promise<void> {
    const result = await this.#sql`
      DELETE FROM simulation_sessions
      WHERE id = ${sessionId}::uuid AND owner_id = ${ownerId}::uuid
      RETURNING id
    `;
    if (result.length === 0) {
      throw new SessionNotFoundError();
    }
  }

  async deleteAccount(ownerId: string): Promise<void> {
    await this.#sql.begin(async (transaction) => {
      await transaction`DELETE FROM sharing_grants WHERE owner_id = ${ownerId}::uuid`;
      await transaction`DELETE FROM simulation_sessions WHERE owner_id = ${ownerId}::uuid`;
      await transaction`DELETE FROM profiles WHERE user_id = ${ownerId}::uuid`;
      await transaction`DELETE FROM career_requests WHERE requester_key = ${ownerId}::uuid`;
      await transaction`DELETE FROM support_reports WHERE owner_id = ${ownerId}::uuid`;
      await transaction`DELETE FROM launch_event_limits WHERE owner_id = ${ownerId}::uuid`;
      await transaction`DELETE FROM session_write_limits WHERE owner_id = ${ownerId}::uuid`;
    });
  }

  async listSessions(ownerId: string): Promise<StoredSession[]> {
    return this.#loadSessions(ownerId);
  }

  async createGrant(
    ownerId: string,
    input: Omit<SharingGrant, "id" | "ownerId">,
  ): Promise<SharingGrant> {
    const rows = await this.#sql<{ id: string }[]>`
      INSERT INTO sharing_grants (
        owner_id, recipient_id, categories, expires_at
      ) VALUES (
        ${ownerId}::uuid,
        ${input.recipientId}::uuid,
        ${input.categories},
        ${input.expiresAt}::timestamptz
      )
      RETURNING id
    `;
    const row = rows[0];
    if (!row) throw new Error("Sharing grant insert failed");
    return { id: row.id, ownerId, ...input };
  }

  async listGrants(ownerId: string): Promise<SharingGrant[]> {
    return this.#sql<SharingGrant[]>`
      SELECT
        id,
        owner_id AS "ownerId",
        recipient_id AS "recipientId",
        categories,
        to_char(expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "expiresAt"
      FROM sharing_grants
      WHERE owner_id = ${ownerId}::uuid
        AND revoked_at IS NULL
        AND expires_at > now()
    `;
  }

  async revokeGrant(ownerId: string, grantId: string): Promise<void> {
    const rows = await this.#sql`
      UPDATE sharing_grants SET revoked_at = now()
      WHERE id = ${grantId}::uuid AND owner_id = ${ownerId}::uuid
      RETURNING id
    `;
    if (rows.length === 0) {
      throw new GrantNotFoundError();
    }
  }
}

export function createPostgresRepository(databaseUrl: string) {
  return new PostgresRepository(
    postgres(databaseUrl, {
      ...poolerCompatibleOptions,
      max: 10,
      idle_timeout: 20,
      connect_timeout: 10,
    }),
  );
}
