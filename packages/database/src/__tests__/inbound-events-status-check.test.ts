import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';

/** RFC 08 hotfix H2 (D15): after all migrations, marketplace_inbound_events.status accepts 'not_in_scope' (0025) and still rejects junk. */

const MIGRATIONS_DIR = path.resolve(__dirname, '../../../../infra/drizzle');

async function createMigratedClient() {
  const client = new PGlite();
  const files = (await readdir(MIGRATIONS_DIR))
    .filter((f) => /^\d{4}_.*\.sql$/.test(f))
    .sort();
  for (const file of files) {
    const sql = await readFile(path.join(MIGRATIONS_DIR, file), 'utf8');
    await client.exec(sql); // `--> statement-breakpoint` is a SQL comment
  }
  return client;
}

async function insertEvent(client: PGlite, dedupeKey: string, status: string) {
  await client.query(
    `INSERT INTO "marketplace_inbound_events" ("provider", "dedupe_key", "event_type", "payload", "status")
     VALUES ('shopee', $1, 'SHOPEE_PUSH_3', '{}'::jsonb, $2)`,
    [dedupeKey, status]
  );
}

describe('marketplace_inbound_events status CHECK (RFC 08 hotfix H2 / D15)', () => {
  it("accepts 'not_in_scope' on insert and on the processInboundEvent finish update", async () => {
    const client = await createMigratedClient();
    try {
      await insertEvent(client, 'evt-insert', 'not_in_scope');
      await insertEvent(client, 'evt-update', 'received');
      await client.query(
        `UPDATE "marketplace_inbound_events" SET "status" = 'not_in_scope' WHERE "dedupe_key" = 'evt-update'`
      );
      const { rows } = await client.query<{ status: string }>(
        `SELECT "status" FROM "marketplace_inbound_events" ORDER BY "dedupe_key"`
      );
      expect(rows.map((r) => r.status)).toEqual([
        'not_in_scope',
        'not_in_scope',
      ]);
    } finally {
      await client.close();
    }
  });

  it("rejects a junk status such as 'bogus' with the widened CHECK", async () => {
    const client = await createMigratedClient();
    try {
      await expect(insertEvent(client, 'evt-bogus', 'bogus')).rejects.toThrow(
        /marketplace_inbound_events_status_check/
      );
      const { rows } = await client.query<{ def: string }>(
        `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint
         WHERE conrelid = 'marketplace_inbound_events'::regclass AND contype = 'c'
           AND pg_get_constraintdef(oid) LIKE '%status%'`
      );
      expect(rows).toHaveLength(1);
      for (const s of [
        'received',
        'processed',
        'ignored',
        'not_in_scope',
        'failed',
      ]) {
        expect(rows[0]!.def).toContain(`'${s}'`);
      }
    } finally {
      await client.close();
    }
  });
});
