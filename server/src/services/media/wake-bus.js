'use strict';

// RabbitMQ is an advisory wake-up channel only. PostgreSQL storage_jobs remains
// the durable source of truth; existing polling and leases still work if the
// broker is unavailable or a signal is lost.
function createWakeBus({ url, connect, log = () => {}, exchange = 'plannity.media.wake' }) {
  let channel = null, connection = null, connecting = null, timer = null, stopped = false;
  let wake = null, subscribed = false, binding = null;
  async function attach(ch) {
    if (!wake || subscribed) return;
    if (binding) return binding;
    binding = (async () => {
      const q = await ch.assertQueue('', { exclusive: true, autoDelete: true });
      await ch.bindQueue(q.queue, exchange, '');
      await ch.consume(q.queue, (msg) => { if (msg && wake) wake(); }, { noAck: true });
      subscribed = true;
    })();
    try { await binding; } finally { binding = null; }
  }
  function retry() {
    if (stopped || timer || !url) return;
    timer = setTimeout(() => { timer = null; ensure().catch(() => {}); }, 5000);
    timer.unref?.();
  }
  async function ensure() {
    if (!url || stopped) return null;
    if (channel) { await attach(channel); return channel; }
    if (connecting) { const ch = await connecting; if (ch) await attach(ch); return ch; }
    connecting = (async () => {
      let c;
      try {
        c = await connect(url, { timeout: 2000 });
        c.on('error', () => {});
        c.on('close', () => { if (connection === c) { connection = null; channel = null; subscribed = false; retry(); } });
        const ch = await c.createChannel();
        ch.on('error', () => {});
        ch.on('close', () => { if (channel === ch) { channel = null; subscribed = false; try { c.close().catch(() => {}); } catch (_) {} retry(); } });
        await ch.assertExchange(exchange, 'fanout', { durable: true });
        await attach(ch);
        if (stopped) { await c.close(); return null; }
        connection = c; channel = ch; return ch;
      } catch (_) {
        if (c) { try { await c.close(); } catch (_) {} }
        log('[media] RabbitMQ unavailable; database polling continues');
        retry(); return null;
      } finally { connecting = null; }
    })();
    return connecting;
  }
  function notify() {
    if (channel) {
      try { channel.publish(exchange, '', Buffer.from('wake'), { expiration: '30000' }); }
      catch (_) { /* polling recovers missed signals */ }
    } else ensure().catch(() => {});
  }
  function startConsumer(fn) { wake = fn; ensure().catch(() => {}); }
  async function close() {
    stopped = true; if (timer) clearTimeout(timer); timer = null;
    const c = connection; channel = null; connection = null;
    if (c) { try { await c.close(); } catch (_) {} }
  }
  return { notify, startConsumer, close, ensure };
}
module.exports = { createWakeBus };
