
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(
  new URL('../master-wok-admin-client.js', import.meta.url),
  'utf8'
);

function setup({
  enabled = true,
  mode = 'LEGACY',
  hostname = 'www.rungsthaikitchen.co.uk',
  response = {
    success: true,
    status: 'completed',
    loyalty_settlement: {
      ok: true,
      loyalty_settled: true
    },
    loyalty_settlement_status: 200
  },
  httpOk = true
} = {}) {
  const calls = [];
  const outcomes = [];

  const context = vm.createContext({
    AbortSignal,
    RTK_LEGACY_PAYMENT_COMPLETION_ENABLED: enabled,
    location: { hostname },

    fetch: async (url, options) => {
      calls.push({ url, options });

      if (url === '/api/booking-mode') {
        return {
          ok: true,
          json: async () => ({ mode })
        };
      }

      assert.equal(url, '/admin-api/order-action');

      return {
        ok: httpOk,
        json: async () => response
      };
    }
  });

  vm.runInContext(source, context);

  return {
    client: context.MasterWokAdminClient,
    calls,
    outcomes,
    callback: result => outcomes.push(result)
  };
}

test('LEGACY completion uses authenticated endpoint', async () => {
  const s = setup();

  const handled = await s.client.updateStatus(
    'order-1', 'completed', s.callback
  );

  assert.equal(handled, true);
  assert.equal(s.calls.length, 2);
  assert.equal(s.calls[1].url, '/admin-api/order-action');
  assert.equal(s.calls[1].options.method, 'POST');

  assert.deepEqual(
    JSON.parse(s.calls[1].options.body),
    {
      orderId: 'order-1',
      action: 'complete',
      status: 'completed'
    }
  );

  assert.equal(s.outcomes.length, 1);
  assert.equal(
    s.outcomes[0].loyalty_settlement.loyalty_settled,
    true
  );
});

test('disabled feature retains LEGACY fallback', async () => {
  const s = setup({ enabled: false });

  assert.equal(
    await s.client.updateStatus(
      'order-1', 'completed', s.callback
    ),
    false
  );

  assert.equal(s.calls.length, 1);
  assert.equal(s.outcomes.length, 0);
});

test('non-Boolean feature flag fails closed', async () => {
  const s = setup({ enabled: 'true' });

  assert.equal(
    await s.client.updateStatus(
      'order-1', 'completed', s.callback
    ),
    false
  );

  assert.equal(s.calls.length, 1);
});

test('other LEGACY status changes remain unchanged', async () => {
  const s = setup();

  assert.equal(
    await s.client.updateStatus(
      'order-1', 'accepted', s.callback
    ),
    false
  );

  assert.equal(s.calls.length, 1);
  assert.equal(s.outcomes.length, 0);
});

test('held loyalty preserves successful completion', async () => {
  const s = setup({
    response: {
      success: true,
      status: 'completed',
      loyalty_settlement: {
        ok: true,
        loyalty_held: true
      },
      loyalty_settlement_status: 200
    }
  });

  assert.equal(
    await s.client.updateStatus(
      'order-1', 'completed', s.callback
    ),
    true
  );

  assert.equal(s.outcomes.length, 1);
  assert.equal(
    s.outcomes[0].loyalty_settlement.loyalty_held,
    true
  );
});

test('loyalty failure preserves successful completion', async () => {
  const s = setup({
    response: {
      success: true,
      status: 'completed',
      loyalty_settlement: {
        ok: false,
        error: 'Settlement requires retry'
      },
      loyalty_settlement_status: 503
    }
  });

  assert.equal(
    await s.client.updateStatus(
      'order-1', 'completed', s.callback
    ),
    true
  );

  assert.equal(s.outcomes.length, 1);
  assert.equal(
    s.outcomes[0].loyalty_settlement_status,
    503
  );
});

test('failed authenticated completion rejects instead of falling back', async () => {
  const s = setup({
    httpOk: false,
    response: {
      success: false,
      error: 'Completion rejected'
    }
  });

  await assert.rejects(
    s.client.updateStatus(
      'order-1', 'completed', s.callback
    ),
    /Completion rejected/
  );

  assert.equal(s.calls.length, 2);
  assert.equal(s.outcomes.length, 0);
});

test('unsuccessful response with HTTP 200 rejects', async () => {
  const s = setup({
    response: {
      success: false,
      error: 'Completion rejected'
    }
  });

  await assert.rejects(
    s.client.updateStatus(
      'order-1', 'completed', s.callback
    ),
    /Completion rejected/
  );

  assert.equal(s.outcomes.length, 0);
});

test('MASTER WOK completion remains unchanged', async () => {
  const s = setup({
    mode: 'MASTER_WOK',
    response: {
      success: true,
      status: 'completed',
      notification_managed: true
    }
  });

  assert.equal(
    await s.client.updateStatus(
      'order-1', 'completed', s.callback
    ),
    true
  );

  assert.equal(s.calls.length, 2);
  assert.equal(s.outcomes.length, 0);
});

test('MASTER WOK still requires managed notifications', async () => {
  const s = setup({
    mode: 'MASTER_WOK',
    response: {
      success: true,
      status: 'completed'
    }
  });

  await assert.rejects(
    s.client.updateStatus(
      'order-1', 'completed', s.callback
    ),
    /Order response could not be verified/
  );
});

test('LEGACY preview cannot submit live completion', async () => {
  const s = setup({
    hostname: 'preview.example.pages.dev'
  });

  await assert.rejects(
    s.client.updateStatus(
      'order-1', 'completed', s.callback
    ),
    /Preview admin changes are disabled/
  );

  assert.equal(s.calls.length, 1);
  assert.equal(s.outcomes.length, 0);
});

test('completion works without optional callback', async () => {
  const s = setup();

  assert.equal(
    await s.client.updateStatus('order-1', 'completed'),
    true
  );

  assert.equal(s.calls.length, 2);
});
