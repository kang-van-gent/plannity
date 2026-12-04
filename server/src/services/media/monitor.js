'use strict';

/**
 * Platform storage alerts (plannity-context-backblaze-b2.md Appendix A §7, §11): one
 * alert when the level rises (beta: 7 GB / 8.5 GB / full at 9 GB; paid
 * capacity: 70 % / 90 % / full), and again
 * only after it has dropped back 5 points below that level (hysteresis), so a
 * busy hour doesn't send fifty emails. Also alerts on accounting drift and
 * missing objects. Log always; email when MEDIA_ALERT_EMAIL is set.
 */
const { mediaConfig } = require('./config');
const capacity = require('./capacity');
const quota = require('./quota');

const RANK = { ok: 0, warning: 1, critical: 2, full: 3 };
const HYSTERESIS = 5;
const gb = (b) => `${(b / 1e9).toFixed(2)} GB`;

/** Level after hysteresis: rises at once, falls only when clearly below the previous threshold. */
function nextLevel(prev, computed, percent, t) {
  if (RANK[computed] >= RANK[prev]) return computed;
  const threshold = { warning: t.warnPercent, critical: t.criticalPercent, full: 100 }[prev] ?? 0;
  return percent < threshold - HYSTERESIS ? computed : prev;
}

async function send(strapi, subject, lines) {
  const c = mediaConfig();
  const text = lines.join('\n');
  strapi.log[subject.startsWith('[OK]') ? 'info' : 'error'](`[media] ALERT ${subject}\n${text}`);
  if (!c.alertEmail) return;
  try {
    const mail = require('../mail');
    const esc = (s) => String(s).replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[ch]);
    await mail.deliver(strapi, { to: c.alertEmail, subject: `Plannity storage: ${subject}`, text, html: `<pre style="font:14px/1.5 monospace">${esc(text)}</pre>`, tags: ['storage-alert'] });
  } catch (e) {
    strapi.log.error(`[media] could not email the storage alert: ${e.message}`);
  }
}

function report(g) {
  return [
    `Mode: ${g.mode}${g.capBytes !== null ? ` · cap ${gb(g.capBytes)}` : ''}`,
    `Stored: ${gb(g.usedBytes)} · reserved (uploads, staging): ${gb(g.reservedBytes)} · unreferenced: ${gb(g.orphanBytes)}`,
    `Exposure: ${gb(g.exposureBytes)} (${g.percent}% of cap)`,
    `Accounting: ${g.reconcileStatus}${g.lastReconciledAt ? `, checked ${g.lastReconciledAt}` : ''}${g.driftBytes ? `, drift ${g.driftBytes} bytes` : ''} · missing objects: ${g.missingObjects}`,
    `Estimated storage cost: ~$${g.estimatedMonthlyUsd.toFixed(2)}/month above the free 10 GB (illustrative; excludes downloads, requests and tax — check the provider console)`,
    g.blockedBy ? `New uploads: PAUSED (${g.blockedBy})` : 'New uploads: open',
  ];
}

/** Checks the platform level and sends an alert if it rose. */
async function check(strapi) {
  const c = mediaConfig();
  if (!c.ready) return null;
  const g = await capacity.globalState(strapi, c);
  const level = nextLevel(g.alertLevel, g.level, g.percent, g);
  if (level !== g.alertLevel) {
    const row = await capacity.globalRow(strapi);
    if (row) await strapi.documents(quota.ACCOUNT).update({ documentId: row.documentId, data: { alertLevel: level } });
    if (RANK[level] > RANK[g.alertLevel]) await send(strapi, `${level.toUpperCase()} — ${g.percent}% of the storage cap`, report(g));
    else await send(strapi, `[OK] back to ${level} (${g.percent}%)`, report(g));
  }
  return { ...g, alertLevel: level };
}

let pending = null;
/** After an upload starts: check soon, at most once per 30 s. */
function checkSoon(strapi) {
  if (pending) return;
  pending = setTimeout(() => { pending = null; check(strapi).catch((e) => strapi.log.error(`[media] alert check failed: ${e.message}`)); }, 30_000);
  pending.unref?.();
}

module.exports = { check, checkSoon, nextLevel, send, report };
