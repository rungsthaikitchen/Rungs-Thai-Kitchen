
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const html = readFileSync(
  new URL('../admin.html', import.meta.url),
  'utf8'
).replace(/\r\n/g, '\n');

const start = html.indexOf(
  'async function updateOrderStatus(orderId, newStatus) {'
);

assert.notEqual(start, -1);

const end = html.indexOf('\n}\n', start);

assert.notEqual(end, -1);

const source = html.slice(start, end + 2);

function setup({
  result,
  handled = true,
  failure = false,
  fallbackResult = { ok: true }
} = {}) {
  const alerts = [];
  const calls = [];
  const updates = [];
  const fetches = [];

  const context = vm.createContext({
    alert: message => alerts.push(message),

    console: {
      log() {},
      warn() {},
      error() {}
    },

    window: {
      MasterWokAdminClient: {
        async updateStatus(orderId, status, callback) {
          calls.push({ orderId, status });

          if (failure) {
            throw new Error('Authenticated request failed');
          }

          if (handled && result !== undefined) {
            callback(result);
          }

          return handled;
        }
      }
    },

    sb: {
      from(table) {
        return {
          update(values) {
            return {
              async eq(column, value) {
                updates.push({
                  table, values, column, value
                });

                return { error: null };
              }
            };
          }
        };
      }
    },

    fetch: async (url, options) => {
      fetches.push({ url, options });

      return {
        ok: true,
        json: async () => fallbackResult
      };
    }
  });

  vm.runInContext(source, context);

  return {
    alerts,
    calls,
    updates,
    fetches,
    complete: () =>
      context.updateOrderStatus('order-1', 'completed'),
    changeStatus: status =>
      context.updateOrderStatus('order-1', status)
  };
}

test('settled loyalty completes without additional alert', async () => {
  const s = setup({
    result: {
      loyalty_settlement_status: 200,
      loyalty_settlement: {
        ok: true,
        loyalty_settled: true
      }
    }
  });

  await s.complete();

  assert.equal(s.alerts.length, 0);
  assert.equal(s.updates.length, 0);
  assert.equal(s.fetches.length, 0);
});

test('held loyalty displays customer identity review message', async () => {
  const s = setup({
    result: {
      loyalty_settlement_status: 200,
      loyalty_settlement: {
        ok: true,
        loyalty_held: true
      }
    }
  });

  await s.complete();

  assert.deepEqual(s.alerts, [
    'Order completed. Loyalty held for customer identity review.'
  ]);

  assert.equal(s.updates.length, 0);
  assert.equal(s.fetches.length, 0);
});

test('failed settlement displays retry message', async () => {
  const s = setup({
    result: {
      loyalty_settlement_status: 503,
      loyalty_settlement: {
        ok: false
      }
    }
  });

  await s.complete();

  assert.deepEqual(s.alerts, [
    'Order completed. Loyalty settlement requires retry.'
  ]);

  assert.equal(s.updates.length, 0);
  assert.equal(s.fetches.length, 0);
});

test('missing loyalty response requires retry', async () => {
  const s = setup({ result: {} });

  await s.complete();

  assert.deepEqual(s.alerts, [
    'Order completed. Loyalty settlement requires retry.'
  ]);

  assert.equal(s.updates.length, 0);
  assert.equal(s.fetches.length, 0);
});

test('ambiguous loyalty outcome cannot report success', async () => {
  const s = setup({
    result: {
      loyalty_settlement_status: 200,
      loyalty_settlement: {
        ok: true
      }
    }
  });

  await s.complete();

  assert.deepEqual(s.alerts, [
    'Order completed. Loyalty settlement could not be verified.'
  ]);
});

test('contradictory loyalty outcome cannot report success', async () => {
  const s = setup({
    result: {
      loyalty_settlement_status: 200,
      loyalty_settlement: {
        ok: true,
        loyalty_settled: true,
        loyalty_held: true
      }
    }
  });

  await s.complete();

  assert.deepEqual(s.alerts, [
    'Order completed. Loyalty settlement could not be verified.'
  ]);
});

test('authenticated failure never triggers direct database fallback', async () => {
  const s = setup({ failure: true });

  await s.complete();

  assert.equal(s.alerts.length, 1);
  assert.equal(s.updates.length, 0);
  assert.equal(s.fetches.length, 0);
});

test('disabled feature retains existing completion fallback', async () => {
  const s = setup({ handled: false });

  await s.complete();

  assert.equal(s.updates.length, 1);
  assert.equal(s.updates[0].table, 'orders');
  assert.equal(s.updates[0].values.status, 'completed');
  assert.equal(s.updates[0].value, 'order-1');

  assert.equal(s.fetches.length, 1);
  assert.match(s.fetches[0].url, /\/settle-loyalty$/);

  assert.equal(s.alerts.length, 0);
});

test('other LEGACY status updates do not settle loyalty', async () => {
  const s = setup({ handled: false });

  await s.changeStatus('accepted');

  assert.equal(s.updates.length, 1);
  assert.equal(s.updates[0].values.status, 'accepted');
  assert.equal(s.fetches.length, 0);
});

test('handled MASTER WOK action needs no LEGACY fallback', async () => {
  const s = setup({ handled: true });

  await s.complete();

  assert.equal(s.alerts.length, 0);
  assert.equal(s.updates.length, 0);
  assert.equal(s.fetches.length, 0);
});
