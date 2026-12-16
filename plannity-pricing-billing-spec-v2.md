# Plannity — Pricing, Billing & Campaign Capacity Specification v2

- Date: 2026-12-16
- Status: Proposed policy; founder approval required before production activation
- Suggested branch: `feature/campboard-capacity-billing`
- Audience: Coding Agent, Product, QA
- Currency: THB; nominal credit value: 1 credit = 10 THB
- Source: `plannity-landing-redesign-v2.md` (2026-12-10), section 5, and subsequent CampBoard growth/ownership-transfer discussion.

> Pricing tables below preserve the earlier commercial proposal. Engineering rules marked **Proposed implementation** are additional recommendations, not previously approved policy. Inspect the repository and existing production configuration before coding. Do not silently activate new prices or migrate existing entitlements.

## 1. Objectives

- Make CampBoard the primary revenue source; workspace subscriptions and optional add-ons are secondary.
- Free to Start, Pay to Scale: charge for accepted creator capacity per campaign, not publication or application volume.
- Keep creator acquisition and agency review friction low.
- Reuse the current CampBoard, wallet, Slip2Go, subscription, rewards, notification and Super Admin architecture. Do not build a parallel billing system.
- Keep creator remuneration separate from platform revenue; direct payment between hiring party and creator, no platform commission under the proposed MVP.

## 2. Campaign capacity pricing (existing proposal)

| Tier | Accepted creator capacity per campaign | Total credits | Nominal THB |
|---|---:|---:|---:|
| Starter | 5 | 0 | 0 |
| Growth | 20 | 10 | 100 |
| Pro | 50 | 20 | 200 |
| Scale | 100 | 40 | 400 |

- Drafting, publishing, sharing, browsing, applying and screening are free under the new model. No separate per-application fee.
- Capacity is not the applicant count. Both public and private campaigns use the same policy when supported.
- No subscription required to buy campaign capacity. Capacity belongs to the campaign, not a monthly quota or an account-wide pool.
- Common live workflow features are available at every tier.
- Maximum standard capacity is 100. Do not sell larger tiers without an approved policy.
- Do not advertise unlimited applications without actual abuse/rate-limit disclosures.
- The previous 10-credit publish fee is superseded only once the new commercial policy is approved and activated. Do not charge both fees for newly migrated campaigns.
- THB equivalents are nominal; actual credit bundle costs and discounts must come from the canonical catalog.

### 2.1 Upgrade differences

| From | To | Additional credits | Nominal THB |
|---|---|---:|---:|
| Starter | Growth | 10 | 100 |
| Starter | Pro | 20 | 200 |
| Starter | Scale | 40 | 400 |
| Growth | Pro | 10 | 100 |
| Growth | Scale | 30 | 300 |
| Pro | Scale | 20 | 200 |

Example: accepting 30 creators requires Pro, 20 credits total. If Growth has already been purchased at the same catalog terms, upgrade costs 10 additional credits.

**Proposed implementation:** calculate a server-side quote from the campaign's actual purchased/granted entitlements and approved upgrade policy. Do not blindly subtract historical credits paid when a promotion, price change or grandfathered entitlement applies. Show the quote and require explicit confirmation before spending. No implicit purchase when clicking Accept, Publish or a pricing card.

## 3. Workspace subscriptions (existing proposal)

| Feature | Solo | Team | Studio |
|---|---|---|---|
| Monthly price | Free | 149 THB | 399 THB |
| Owned brands | 2 | 5 | Unlimited subject to approved conditions |
| Members including owner | 1 | 5 | 10 |
| Content calendar/planner | Yes | Yes | Yes |
| Team collaboration, assignment, approval | No | Yes | Yes |
| CampBoard and Creator Workspace access | Same | Same | Same |
| Campaign capacity | Usage-based | Usage-based | Usage-based |
| Storage | Actual entitlement | Actual entitlement | Actual entitlement |

Additional brand proposal: 49 THB/month for eligible plans. Previous UI prices (Team 349 THB, Studio 999 THB, extra brand 99 THB/month) must not be replaced in live checkout without approval. Confirm member-limit scope (brand or workspace), storage, renewal and downgrade policy against current service. Do not assume earlier 100 MB / 5 GB / 20 GB storage design is live. Preserve existing paid subscriber rights. Do not imply capacity or AI credits are bundled unless an explicit entitlement exists. Do not add auto-renewal unless approved and implemented.

## 4. Creator pricing (existing proposal)

Free profile, browse, apply, workroom, basic earnings tracker and verification under MVP, where features are live. Verification eligibility still applies. No job access fee, no application fee, no commission deducted from agreed creator remuneration under direct-pay MVP. Optional AI/workspace purchases separate. No escrow or creator payout service in this branch.

## 5. Add-ons (existing proposal)

| Service | Credits | Nominal THB | Availability rule |
|---|---:|---:|---|
| AI Content | 1 | 10/item | Sell only when live and confirmed |
| AI Graphic Brief | 1 | 10/brief | Same |
| AI Campaign Brief | 1 | 10 | Future |
| Boost Campaign | 5 | 50 | Future; meaningful traffic required |
| Featured Campaign | 15 | 150/7 days | Future; sponsored label and delivery rules |
| Advanced Report | 5 | 50 | Future; disclose data availability |
| White-label Report | 10 | 100 | Future |
| AI Creator Matching | 5 | 50 | Future; no guaranteed responses |
| Managed Campaign by Upstify | — | Quote | Separate optional service, consent-based handoff |

No checkout buttons for unavailable services. Purchased credits retain existing non-expiry terms; promotional credits may have conditions and expiry. No cash-out or peer-to-peer credit transfers. Reuse existing wallet/Slip2Go payment flow.

## 6. Capacity enforcement — proposed implementation

### 6.1 State and counting

Map to existing campaign/application state machine before implementation. Separate screening statuses (pending, shortlisted, rejected, duplicate flag) from hiring/assignment states. Screening never consumes capacity. A committed acceptance/assignment occupies a slot; completed work remains counted. Never count duplicate assignments for the same creator in the same campaign unless an explicit approved multi-assignment policy exists.

If the current workflow sends an offer before the creator accepts it, reserve a slot when issuing a binding offer and convert it to occupied when accepted; release a reservation on confirmed decline or expiry. Define reservation expiry in configuration. Non-binding shortlist does not reserve capacity. Server checks every transition that can allocate a slot, including direct invitations, bulk operations and reviewer actions.

**Approval required:** replacement/cancellation rules. Suggested MVP: release unused reservations; allow replacement of genuinely cancelled assignments before work starts only via an audited transition; do not automatically release completed or started work. Until approved, use conservative non-release for committed slots, expose manual support, and explain the limitation. No automatic refunds or credits for unused capacity.

### 6.2 Accept/upgrade flow

1. Authorized brand member attempts a binding acceptance.
2. Server calculates occupied + reserved + requested slots.
3. If sufficient entitlement exists, proceed atomically with assignment/slot allocation.
4. If insufficient, return `CAPACITY_UPGRADE_REQUIRED` plus eligible tier quote. Do not mutate application or wallet.
5. UI shows current capacity, required capacity, incremental fee, available credit balance and creator compensation disclaimer.
6. Authorized payer confirms upgrade. If insufficient balance, offer existing top-up flow; re-quote after payment, never auto-spend unless separately explicitly authorized.
7. Upgrade transaction validates current owner, quote version/expiry, balance and entitlement, then records debit and grants capacity atomically.
8. Retry acceptance after successful upgrade. A successful upgrade does not itself mean a creator has accepted the job.

### 6.3 Concurrency and idempotency

Use database transaction and suitable row locking/atomic conditional updates for campaign capacity and wallet balance. Unique constraints on idempotency key and assignment identity. Concurrent acceptance requests cannot overbook; concurrent purchases cannot double debit or lower entitlement. Repeated successful purchase request returns original result. Stale quotes or owner changes require fresh confirmation. Use outbox or equivalent reliable post-commit dispatch for notifications and analytics. If wallet and capacity live in separate transactional stores, use an existing reliable workflow with reconciliation/compensation; never claim atomicity without verifying architecture.

## 7. Integration with latest CampBoard growth strategy — proposed implementation

- Plannity Agent or Upstify publishes campaigns in its normal Brand Workspace, with agency permission; no campaign-creation module in Super Admin.
- Creator Public Link and Quick Register & Apply are free. Agency secure review link permits screening without workspace registration. Do not expose applicant data publicly.
- External review users may shortlist, reject, flag duplicates and report selection outcomes according to their scoped authorization. They cannot spend wallet credits. If a binding acceptance would exceed capacity, require the authorized current owner/payer to approve an upgrade; never silently bill Plannity Agent or the receiving agency.
- Record externally reported selection separately from platform-confirmed assignment when the agency handles work outside Plannity. Do not fabricate confirmed hires or create a billing event merely from a review status.
- Super Admin transfers ownership using the existing transfer service: preserve campaign ID, public URL, applicants, status, history and analytics; require verified destination brand authorization, transfer acceptance and appropriate applicant-data permissions.
- Suggested policy: preserve campaign-scoped paid/granted capacity on transfer; historical debits remain attributed to original payer. No wallet balance transfer, automatic charge, refund or new fee merely because owner changes. Future upgrades are paid by authorized new owner. Revoke old review tokens and permissions; invalidate pending quotes; retain audit history. Coordinate owner lock with acceptance/purchase transactions.
- Pilot free upgrades, if desired, use explicit campaign-scoped promotional grants with issuer, reason, eligibility, limit and audit history. Do not modify global tier prices or invent a payment transaction. Policy for grant expiry, transferability and grandfathering requires approval; never revoke occupied slots retroactively.

## 8. Logical data model — proposed implementation

Adapt names/types to existing Nuxt/Strapi backend and database conventions. These are not assertions about current tables.

| Entity | Key fields |
|---|---|
| PricingCatalogVersion | id, currency, effectiveAt, state, tier definitions, plan/add-on prices |
| CampaignCapacityEntitlement | campaignId, tierId, capacity, catalogVersion, source, status, grantedAt |
| CapacityAllocation | campaignId, creatorId/assignmentId, state, reservedUntil, releasedReason |
| CapacityUpgradeQuote | id, campaignId, ownerBrandId, targetTier, incrementalCredits, entitlementVersion, catalogVersion, expiresAt |
| CapacityPurchase | id, campaignId, payerWalletId, quoteId, ledgerTransactionId, idempotencyKey, status, timestamp |
| PromotionalGrant | campaignId, capacity, issuer, reason, eligibility, expiry/transfer policy |
| WalletLedger | existing append-only ledger; reference purchase, debit/credit amount, balance, reason |
| TransferAudit | campaignId, fromBrandId, toBrandId, actorId, prior/new entitlement snapshot, timestamp |

Preserve tenant isolation; derive wallet payer using authorized membership, not client-supplied arbitrary wallet IDs. Store credit amounts as integer units and THB as integer satang where needed. No destructive ledger edits. Reconcile existing capacity/assignment data before rollout.

## 9. API contracts — illustrative routes

| Method / logical route | Responsibility |
|---|---|
| GET `/pricing/catalog` | Public active pricing and feature availability; no draft/internal flags |
| GET `/campaigns/:id/capacity` | Authorized view of tier, used/reserved/available slots |
| POST `/campaigns/:id/capacity/quote` | Validate target tier and return expiring quote |
| POST `/campaigns/:id/capacity/upgrade` | Confirm quote with idempotency key; debit and grant |
| POST existing acceptance endpoint | Enforce slot availability and campaign lifecycle |
| GET existing wallet history endpoint | Show purchase and ledger reference |
| POST approved admin grant endpoint | Privileged promotional grant with reason and audit |

Return stable error codes: `CAPACITY_UPGRADE_REQUIRED`, `INSUFFICIENT_CREDITS`, `QUOTE_EXPIRED`, `QUOTE_STALE`, `CAMPAIGN_OWNER_CHANGED`, `CAMPAIGN_CLOSED`, `CAPACITY_LIMIT_REACHED`, `FORBIDDEN`, `BILLING_NOT_ENABLED`. Never return another tenant's balance or applicant data. Apply authorization server-side on each request, rate limits and existing CSRF/security controls.

## 10. UI requirements

- Pricing page: capacity tiers first, workspace subscriptions second, live add-ons last. Show actual active catalog, not hardcoded proposed prices.
- CampBoard: show e.g. `3/5 creator slots used` and reserved slots separately; applicant counts independent. Show upgrade CTA when near/at limit without blocking free recruitment.
- Upgrade modal: current and target tiers, incremental credit cost, nominal THB equivalent, wallet balance, explicit confirmation; accessible mobile layout and error/retry states.
- Agency Review Portal: free screening, clearly distinguish interest from confirmed hiring; request owner approval when needed. No purchase authority for guest links.
- Creator: never expose employer wallet balance or demand payment to apply; keep status and notification workflow continuous.
- Super Admin: existing pricing/entitlement permissions, grant audit and transfer compatibility; do not duplicate campaign management.

## 11. Analytics and reconciliation

Use existing product analytics contract. Proposed events: `capacity_limit_reached`, `capacity_upgrade_viewed`, `capacity_quote_created`, `capacity_upgrade_confirmed`, `capacity_upgrade_succeeded`, `capacity_upgrade_failed`, `capacity_slot_reserved`, `capacity_slot_allocated`, `capacity_slot_released`, `campaign_capacity_transferred`, `capacity_grant_applied`. Server-authoritative financial success events emitted once after commit. No applicant contact data, payment slips, auth tokens or review tokens in event payloads.

Metrics: published campaigns, first accepted creator, Starter-to-paid conversion, tier distribution, credit debits, repeat campaigns, confirmed hires, payment failures, promotional grants vs purchased capacity. Distinguish credit top-up cash receipts from credit consumption and avoid counting both as revenue. Creator compensation/GMV is not platform revenue. Reconcile ledger and entitlement records; alert on negative balance, overbooking, orphan purchase or inconsistent ownership.

## 12. Migration and rollout

1. Audit actual routes, schemas, existing publish fee, wallet, billing, subscription entitlements and flags; classify EXISTS / EXTEND / NEW / BLOCKED.
2. Implement versioned catalog and additive migrations; keep existing behavior until explicitly activated.
3. Inventory existing campaigns, historical paid fees and accepted/reserved slots. Founder approves grandfathering and treatment of prior publish fees; no retroactive debit, revoked entitlement or automatic refund. Preserve current assignments even above a new free limit. Flag unresolved cases for manual review.
4. Backfill entitlements idempotently, dry-run and reconcile. Preserve historical ledger records and price versions.
5. Release to test environment with flags, run concurrency and authorization tests. Enable pilot only after approval; update pricing page and terms consistently with active backend.
6. Rollback: stop new purchases/quotes using flags, preserve purchased entitlements, ledger and active assignments; do not reverse completed transactions by deleting rows. Reconcile or compensate through authorized ledger operations only.

## 13. Acceptance criteria

- [ ] New-model campaign draft/publish/share/apply/screen operations do not debit credits.
- [ ] Starter can accept 5 creators; sixth binding allocation requires upgrade under approved slot rules.
- [ ] Growth/Pro/Scale permit 20/50/100 slots respectively; 101 blocked unless approved expansion exists.
- [ ] 30 accepted creators requires Pro; standard Growth-to-Pro quote is 10 credits.
- [ ] Direct jump from Starter to Scale costs 40 credits under standard catalog.
- [ ] Quote shows fee separate from creator compensation; explicit confirmation mandatory.
- [ ] Insufficient balance/stale quote fails without partial debit or entitlement update.
- [ ] Duplicate/retried request cannot double debit; simultaneous accepts cannot overbook.
- [ ] Declined/expired reservation and cancellation follow approved policy and audit trail.
- [ ] Guest agency review cannot debit wallet or access other campaigns.
- [ ] Quick Apply never requires subscription or payment.
- [ ] Transfer preserves purchased capacity, ID, applicants and historical payer attribution under approved policy.
- [ ] Transfer invalidates old tokens/quotes; former owner cannot purchase or allocate slots.
- [ ] Promotions are distinguishable from purchased credits and do not fabricate receipts.
- [ ] Existing paid subscribers and historical campaigns are not retroactively charged or stripped of rights.
- [ ] Disabled new-pricing flag does not expose proposed live offers or alter checkout.
- [ ] Unavailable add-ons have no purchase CTA; displayed prices match server catalog.
- [ ] Ledger reconciles; financial success analytics emitted once; regression tests pass.

## 14. Founder decisions required before commercial activation

- Confirm exact capacity tiers, nominal credit conversion, subscription prices and additional-brand price.
- Confirm binding acceptance/reservation state, reservation expiry, cancellation/replacement counting and refunds.
- Confirm grandfathering of existing publish-fee campaigns, plan rights, storage and renewal/downgrade terms.
- Confirm pilot grants, reward-backed upgrades, transferability/expiry and billing responsibility for agent-published campaigns.
- Confirm direct payment terms and update public pricing, terms and support policy.

## 15. Coding Agent handoff

Read this file alongside `plannity-landing-redesign-v2.md`, `plannity-campboard-spec.md`, `plannity-campboard-growth-transfer-spec.md`, `plannity-super-admin-analytics-announcements-spec.md` and existing rewards/shared integration specs where available. Treat commercial tables as the earlier pricing proposal and sections explicitly marked proposed implementation as recommendations requiring validation. Inspect source first. Reuse existing billing and auth; implement capacity enforcement in backend, not frontend alone. Keep production commercial flags off until approval. Deliver implementation inventory, migrations, test results, mobile/desktop screenshots, reconciliation report and outstanding founder decisions. Do not change unrelated features or deploy automatically.
