import { beforeEach, expect, test, vi } from 'vitest';
import { cancelOrderLines } from '../cancel-order-lines';
import { refreshOrderSource } from '../refresh-order-source';

vi.mock('../refresh-order-source', () => ({ refreshOrderSource: vi.fn() }));
const now = new Date('2027-01-02T00:00:00Z');
const key = { workspaceId: 'w', orderId: 'o' };
const refresh = vi.mocked(refreshOrderSource);
let s: any, deps: any;
const quantities = 'shippedQty cancelledQty unpostedQty shortageQty';
const zeros = Object.fromEntries(quantities.split(' ').map((k) => [k, 0]));
const lb = { workspaceId: 'w', basketId: 'b', version: 1, ...zeros };
const L = (n: number, qty: number, reservedQty: number, o = {}) => ({
  ...lb,
  id: 'l' + n,
  orderLineId: 'ol' + n,
  qty,
  reservedQty,
  ...o,
});
const bb = {
  ...key,
  warehouseId: 'wh',
  state: 'ready_to_handover',
  version: 3,
};
Object.assign(bb, { handoverAt: null, handoverBy: null, postingState: 'none' });
Object.assign(bb, { labelStatus: 'label_created', awbNo: 'AWB' });
Object.assign(bb, { pickupStatus: 'pickup_arranged' });
const B = (n: number, o = {}) => ({
  ...bb,
  id: n === 1 ? 'b' : 'b' + n,
  basketNo: n,
  ...o,
});
const OL = (n: number, orderedQty: number, shippedQty = 0) => ({
  ...key,
  id: 'ol' + n,
  mappingState: 'mapped',
  variantId: 'vol' + n,
  orderedQty,
  cancelledQty: 0,
  shippedQty,
});
const save = (a: any[], rows: any[]) => {
  for (const r of rows) a[a.findIndex((x) => x.id === r.id)] = r;
};

beforeEach(() => {
  s = {
    order: {
      ...key,
      id: 'o',
      source: 'manual',
      version: 2,
      state: 'ready_to_handover',
      rawStatus: null,
    },
    baskets: [B(1), B(2, { state: 'shipped', postingState: 'posted' })],
    lines: [
      L(1, 5, 3, { shortageQty: 2 }),
      L(2, 2, 2),
      L(2, 2, 0, { id: 'l3', basketId: 'b2', shippedQty: 2 }),
    ],
    ols: [OL(1, 5), OL(2, 4, 2)],
    events: [],
    effects: [],
    audit: [],
  };
  let seq = 0;
  const update = (get: (x: any) => any) =>
    vi.fn(async (x: any) => {
      const r = get(x);
      if (r.version !== x.expectedVersion) throw new Error('stale');
      return { ...Object.assign(r, x.patch, { version: r.version + 1 }) };
    });
  const add = (k: string) => vi.fn(async (e: any) => s[k].push(e) && e);
  deps = {
    now: () => now,
    tx: async (fn: any) => fn(),
    freeQty: async () => 0,
    nextStockSeq: async () => ++seq,
    writer: { apply: add('effects') },
    orders: {
      find: async () => ({ ...s.order }),
      listLines: async () => structuredClone(s.ols),
      update: update(() => s.order),
    },
    baskets: {
      listByOrder: async () => structuredClone(s.baskets),
      listLines: async (x: any) =>
        structuredClone(s.lines.filter((l: any) => l.basketId === x.basketId)),
      update: update((x) => s.baskets.find((b: any) => b.id === x.basketId)),
      saveCancel: vi.fn(async (_k: any, a: any[], b: any[]) => {
        save(s.lines, a);
        save(s.ols, b);
      }),
      appendEvent: add('events'),
    },
    audit: add('audit'),
    refresh: {},
  };
  refresh.mockReset();
});

const ctx = { workspaceId: 'w', userId: 'm', role: 'manager' };
Object.assign(ctx, { warehouseScope: null, status: 'active', authVersion: 1 });
const input = (x = {}): any => ({
  ...key,
  expectedVersion: s.order.version,
  correlationId: 'c',
  reason: 'Pembeli membatalkan',
  connectionId: 'conn',
  ids: { orderId: 'o', lineId: () => 'x' },
  ctx,
  lines: [{ lineId: 'ol1', qty: 3 }],
  ...x,
});
const cancel = (x = {}): Promise<any> => cancelOrderLines(deps, input(x));
const rejects = (p: Promise<any>) =>
  expect(p).rejects.toMatchObject({ code: 'ORDER_VERSION_CONFLICT' });

test('manual partial cancel invalidates checks and audits', async () => {
  expect((await cancel()).kind).toBe('cancelled');
  expect(refresh).not.toHaveBeenCalled();
  const q = s.lines.map((l: any) =>
    [l.cancelledQty, l.reservedQty, l.shortageQty].join(',')
  );
  expect(q.slice(0, 2)).toEqual(['3,2,0', '0,2,0']);
  expect(s.ols[0].cancelledQty).toBe(3);
  const b = s.baskets[0];
  expect([b.state, b.labelStatus, b.awbNo, b.pickupStatus].join()).toBe(
    'processing,,,'
  );
  expect(s.baskets[1].labelStatus).toBe('label_created');
  expect(s.order.state).toBe('ready_to_handover');
  expect(s.events.map((e: any) => e.action).join()).toBe(
    'lines_cancelled,checks_invalidated'
  );
  expect(s.audit[0].action).toBe('order.cancelled');
  expect(s.audit[0].payload.reason).toBe('Pembeli membatalkan');
});

test('marketplace needs Seller Center and rejects conflicts', async () => {
  Object.assign(s.order, { source: 'shopee', rawStatus: 'READY_TO_SHIP' });
  Object.assign(s.order, { providerStoreId: 'st', sourceOrderId: 'so' });
  const market = (raw: string, kind = 'applied') => {
    refresh.mockImplementation(async () => {
      if (kind !== 'applied') return { kind } as any;
      s.order.rawStatus = raw;
      s.order.version++;
      s.order.statusMapped = true;
      if (raw === 'CANCELLED') s.order.state = 'cancelled';
      return { kind, order: { ...s.order }, effects: [] } as any;
    });
  };
  await rejects(cancel({ expectedVersion: 1 }));
  expect(refresh).not.toHaveBeenCalled();
  const required = { kind: 'seller_center_required' };
  for (const raw of ['READY_TO_SHIP', 'IN_CANCEL']) {
    market(raw);
    expect(await cancel()).toEqual(required);
  }
  market('CANCELLED', 'manual_only');
  expect(await cancel()).toEqual(required);
  market('CANCELLED', 'stale');
  await rejects(cancel());
  expect(deps.orders.update).not.toHaveBeenCalled();
  expect(deps.baskets.saveCancel).not.toHaveBeenCalled();
  expect([...s.effects, ...s.events, ...s.audit]).toEqual([]);

  market('CANCELLED');
  expect((await cancel()).kind).toBe('cancelled');
  expect(refresh).toHaveBeenCalled();
  expect(s.effects.map((e: any) => e.qty)).toEqual([1]);
});

test('full cancellation releases reserved stock once', async () => {
  s.baskets = [s.baskets[0]];
  s.lines = s.lines.slice(0, 2);
  s.ols = [OL(1, 5), OL(2, 2)];
  const lines = s.ols.map((l: any) => ({ lineId: l.id, qty: l.orderedQty }));
  const first = input({ lines });
  await cancelOrderLines(deps, first);
  expect(s.order).toMatchObject({ state: 'cancelled', terminalAt: now });
  expect(s.baskets[0].state).toBe('cancelled');
  const released = s.effects.map((e: any) =>
    [e.effectType, e.qty, e.warehouseId, e.variantId, e.basketId].join(':')
  );
  expect(released).toEqual(['release:3:wh:vol1:b', 'release:2:wh:vol2:b']);
  expect(s.lines.map((l: any) => l.reservedQty)).toEqual([0, 0]);
  await rejects(cancelOrderLines(deps, first));
  expect(s.effects).toHaveLength(2);
});
