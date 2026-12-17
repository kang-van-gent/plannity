'use strict';

/**
 * Call / quota / labour model (spec v2 §3.1). These are ESTIMATES from documented quota figures
 * plus labelled assumptions; never present them as measured costs.
 *
 * calls = search pages + lookup batches + allowed refresh calls + retries
 */

const YT_DOCS = Object.freeze({
  searchCallsPerDay: 100, // determine_quota_cost: "default quota allocation of 100 search.list calls"
  unitsPerDay: 10000, // "... and 10,000 units per day combined for all other endpoints"
  channelsListUnits: 1,
  resultsPerPage: 50,
  idsPerLookup: 50,
  maxStoreDays: 30, // Developer Policies III.E.4.b/d (Non-Authorized Data)
});

const DEFAULT_ASSUMPTIONS = Object.freeze({
  eligibleYield: 0.1, // share of search results that pass manual relevance + policy review (UNMEASURED)
  retryRate: 0.05, // share of calls retried (UNMEASURED)
  reviewMinutesPerCandidate: 2, // manual relevance/identity check per candidate (UNMEASURED)
  refreshDays: 30, // must be <= 30 under III.E.4
  months: 1,
});

function youtubePlan(n, a = {}) {
  const x = { ...DEFAULT_ASSUMPTIONS, ...a };
  if (x.refreshDays > YT_DOCS.maxStoreDays) throw new Error('refreshDays exceeds the 30-day policy limit');
  const candidates = Math.ceil(n / x.eligibleYield);
  const searchPages = Math.ceil(candidates / YT_DOCS.resultsPerPage);
  const lookupBatches = Math.ceil(candidates / YT_DOCS.idsPerLookup);
  const refreshPerMonth = Math.ceil(n / YT_DOCS.idsPerLookup) * Math.ceil(30 / x.refreshDays);
  const refreshCalls = refreshPerMonth * x.months;
  const base = searchPages + lookupBatches + refreshCalls;
  const retries = Math.ceil(base * x.retryRate);
  return {
    references: n,
    assumptions: x,
    candidatesToReview: candidates,
    calls: { searchPages, lookupBatches, refreshCalls, retries, total: base + retries },
    quota: {
      searchDaysAtDefault: Math.ceil(searchPages * (1 + x.retryRate) / YT_DOCS.searchCallsPerDay),
      unitsForLookupAndRefresh: (lookupBatches + refreshCalls) * YT_DOCS.channelsListUnits,
      shareOfDailyUnits: +(((lookupBatches + refreshCalls) * YT_DOCS.channelsListUnits) / YT_DOCS.unitsPerDay).toFixed(4),
    },
    labourHours: +((candidates * x.reviewMinutesPerCandidate) / 60).toFixed(1),
    apiPriceTHB: 'not published on the quota page; quota-limited (confirm with Google before relying on $0)',
  };
}

module.exports = { YT_DOCS, DEFAULT_ASSUMPTIONS, youtubePlan };
