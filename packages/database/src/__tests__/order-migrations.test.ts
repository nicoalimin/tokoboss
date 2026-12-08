import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';

/** RFC 08 row 4: PGlite over migrations 0026–0028 (orders, reserved stock, stock effects, sync triggers, sealed buyer PII). */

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

async function insertId(client: PGlite, sql: string, params: unknown[]) {
  const { rows } = await client.query<{ id: string }>(sql, params);
  return rows[0]!.id;
}

const INSERT_ORDER = `INSERT INTO "orders" ("workspace_id", "source", "provider_store_id", "source_order_id", "state")
  VALUES ($1, 'shopee', 'S1', 'O1', 'ready') RETURNING "id"`;

/** Tenant + warehouse + variant + one Shopee order with one line. */
async function seed(client: PGlite) {
  const t = await insertId(
    client,
    `INSERT INTO "tenants" ("name", "slug") VALUES ('Toko', 'toko') RETURNING "id"`,
    []
  );
  const wh = await insertId(
    client,
    `INSERT INTO "catalog_warehouses" ("workspace_id", "code", "name") VALUES ($1, 'JKT', 'Jakarta') RETURNING "id"`,
    [t]
  );
  const product = await insertId(
    client,
    `INSERT INTO "catalog_products" ("workspace_id", "name") VALUES ($1, 'Kaos') RETURNING "id"`,
    [t]
  );
  const v = await insertId(
    client,
    `INSERT INTO "catalog_variants" ("workspace_id", "product_id", "sku_code", "selling_price_cents") VALUES ($1, $2, 'K-1', 1000) RETURNING "id"`,
    [t, product]
  );
  const order = await insertId(client, INSERT_ORDER, [t]);
  const line = await insertId(
    client,
    `INSERT INTO "order_lines" ("workspace_id", "order_id", "source_line_id", "ordered_qty") VALUES ($1, $2, 'L1', 3) RETURNING "id"`,
    [t, order]
  );
  return { t, wh, v, order, line };
}

describe('order migrations 0026–0028 (RFC 08 row 4)', () => {
  it('order identity UNIQUE rejects a duplicate intake of the same marketplace order', async () => {
    const client = await createMigratedClient();
    try {
      const { t } = await seed(client);
      await expect(client.query(INSERT_ORDER, [t])).rejects.toThrow(
        /orders_workspace_source_store_order_unique/
      );
      const { rows } = await client.query<{ n: number }>(
        `SELECT count(*)::int AS "n" FROM "orders"`
      );
      expect(rows[0]!.n).toBe(1);
    } finally {
      await client.close();
    }
  });

  it('reserved_qty CHECK rejects negative and effect idempotency UNIQUE rejects a replayed key', async () => {
    const client = await createMigratedClient();
    try {
      const { t, wh, v, order, line } = await seed(client);
      await client.query(
        `INSERT INTO "order_reserved_stock" ("workspace_id", "variant_id", "warehouse_id", "reserved_qty") VALUES ($1, $2, $3, 2)`,
        [t, v, wh]
      );
      await expect(
        client.query(`UPDATE "order_reserved_stock" SET "reserved_qty" = -1`)
      ).rejects.toThrow(/order_reserved_stock_reserved_qty_check/);
      const effect = () =>
        client.query(
          `INSERT INTO "order_stock_effects" ("workspace_id", "order_id", "order_line_id", "variant_id", "warehouse_id", "effect_type", "qty", "idempotency_key")
           VALUES ($1, $2, $3, $4, $5, 'reserve', 2, 'ord:shopee:S1:O1:L1:reserve:1:1')`,
          [t, order, line, v, wh]
        );
      await effect();
      await expect(effect()).rejects.toThrow(
        /order_stock_effects_workspace_idempotency_unique/
      );
      const { rows } = await client.query<{ r: number; e: number }>(
        `SELECT (SELECT "reserved_qty" FROM "order_reserved_stock") AS "r",
                (SELECT count(*)::int FROM "order_stock_effects") AS "e"`
      );
      expect(rows[0]).toEqual({ r: 2, e: 1 }); // unchanged after both rejections
    } finally {
      await client.close();
    }
  });

  it('sync events accept order_* triggers and order_buyer_pii stores only sealed columns', async () => {
    const client = await createMigratedClient();
    try {
      const { t, v, order } = await seed(client);
      const mapping = await insertId(
        client,
        `INSERT INTO "catalog_channel_mappings" ("workspace_id", "variant_id", "channel", "shop_ext_id", "platform_sku_id") VALUES ($1, $2, 'shopee', 'S1', 'P1') RETURNING "id"`,
        [t, v]
      );
      const syncEvent = (trigger: string) =>
        client.query(
          `INSERT INTO "marketplace_inventory_sync_events" ("workspace_id", "mapping_id", "variant_id", "channel", "shop_ext_id", "platform_sku_id", "sync_seq", "trigger", "outcome", "desired_qty")
           VALUES ($1, $2, $3, 'shopee', 'S1', 'P1', 1, $4, 'synced', 1)`,
          [t, mapping, v, trigger]
        );
      for (const s of ['reserve', 'release', 'dispatch'])
        await syncEvent(`order_${s}`);
      await expect(syncEvent('order_cancel')).rejects.toThrow(
        /marketplace_inventory_sync_events_trigger_check/
      );
      await client.query(
        `INSERT INTO "order_buyer_pii" ("order_id", "workspace_id", "key_id", "nonce", "ciphertext", "auth_tag", "pii_expires_at")
         VALUES ($1, $2, 'k1', 'bm9uY2U=', 'Y2lwaGVy', 'dGFn', now() + interval '90 days')`,
        [order, t]
      );
      const { rows } = await client.query<{ column_name: string }>(
        `SELECT "column_name" FROM information_schema.columns WHERE "table_name" = 'order_buyer_pii' ORDER BY "column_name"`
      );
      expect(rows.map((r) => r.column_name).join(',')).toBe(
        'auth_tag,ciphertext,created_at,key_id,nonce,order_id,pii_expires_at,updated_at,version,workspace_id'
      );
    } finally {
      await client.close();
    }
  });
});
