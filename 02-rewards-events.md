# Plannity — Rewards, Referral & Marketing Events

Version 1.0 | Branch `feature/rewards-events` | Proposed delta
Read `00-shared-integration-contract.md`. Reuse canonical User, wallet ledger, pricing, checkout/Slip2Go, subscription entitlements and CampBoard capacity service. Do not introduce a second wallet, a new payment provider or a second platform admin shell.

## 1. Product scope and launch defaults

Rewards Center: Events, Missions, My Rewards, Invite Friends. Admin can configure predefined rule/reward templates, dates, budget, targeting and claim policy without deployment. Not arbitrary user-script execution. Rewards drive meaningful activation for CampBoard, not just registrations. All monetary values below are configurable proposals, not live production prices. Purchased credits remain non-expiring under existing terms; promotional lots can expire with clearly disclosed terms. Credits are platform service units only, never wages, cash or transferable balance.

| Activity | Proposed reward | Qualification / limit |
|---|---|---|
| Welcome | Team trial 30 days | New email-verified user, one lifetime; claim and activate separately |
| Invite & Earn | Referrer 2 credits; invitee 1 | Qualified new active user; 20 referral credits/month per inviter |
| First paid purchase (optional) | Referrer 2; invitee 1 | First fulfilled eligible order ≥100 THB net cash after discounts; refund/reversal checks |
| First Campaign | Growth capacity 20 creators | Verified hiring party, one per billing owner, eligible campaign only |
| Studio Starter | 10% first Studio purchase | Single-use, no stacking by default, 30-day redemption window |
| Weekly Check-in | 1 reward credit | Seven distinct days in fixed Asia/Bangkok week; max once/week |
| First completed campaign | 3 reward credits (optional) | Verified completed assignment/campaign with credible actual delivery/payment where applicable; review suspicious cases |

P0: welcome, referral, coupon, admin configuration, claim/grant, existing ledger integration. P1: capacity card (only once capacity entitlement exists), check-in, mission and milestones. P2: segmentation, recurring event templates, analytics enhancements. Prefer reward for a completed real action; optional purchase and campaign missions disabled until fraud controls tested. Do not require creator to buy anything to receive work. No paid chance-based rewards. No fake reviews/engagement missions.

## 2. User UX

`/app/rewards` with tabs `events`, `missions`, `my-rewards`, `referrals`. Cards show title, benefit, eligibility, progress, start/end, claim and redeem deadlines, remaining quota if trustworthy, status and terms. Show exact expiry date/time and eligible services before claim. Separate action labels `Claim reward` and `Activate/Use`; credits may auto-redeem at claim. Unavailable cards explain why; loading prevents accidental double tap but server remains authoritative. Wallet shows purchased vs promotional available/reserved and expiring soon; receipt/ledger identifies event source. Display referral code/link with copy/share, qualified/pending counts, reward history; no invitee email/PII or detailed personal behavior to inviter. Registration code optional; show recognized referral before submit, preserve through OAuth redirect where supported, no forced attribution. Existing users retain all core capabilities.

## 3. Referral rules

Generate random collision-resistant human-friendly code (e.g. PLAN-8X2K7P), unique indexed normalized case; never encode sequential user ID/email. Create lazily or on registration transaction; retry collision. Link `/register?ref=...`; validate length/format server-side. Store referral at successful new account creation only, once per invitee; never attach later except documented audited correction before qualification. No self-referral, existing account re-registration or multi-level reward. One invitee maps to one inviter; define first valid explicit code at signup as authoritative, link attribution is a convenience. Do not use device fingerprinting as default. Rate limit code checks, avoid enumeration; shared IP not sole basis for rejection. Flag circular relationships, repeated verified social identity, repetitive dummy activity, suspicious velocity and shared billing identity for human review.

Qualification uses trusted facts and current source state: verified email AND (creator verified required social ownership + complete profile + genuine eligible campaign application; hiring user verified business + legitimate published campaign; general user 3 distinct non-deleted content items + active on ≥2 local dates). Choose one path only; multi-role cannot earn multiple activation bonuses. For beta, higher-risk cases remain PENDING_REVIEW, never expose detailed fraud signals. Qualification window 30 days after signup (configurable); record policy version. Purchase milestone independent once per invitee, net actual eligible cash order ≥100 THB, exclude reward-only purchases; wait configurable review/refund window before granting. Both parties' awards in one atomic grant transaction with global cap and per-user cap; if cap unavailable, do not promise reward at registration. Show cap and terms upfront; optionally reserve pair quota at signup with bounded expiry, or explicitly show reward subject to availability and manual claim. One grant per `(referralId, milestone, beneficiary)`. Referral statuses ATTRIBUTED, PENDING, QUALIFIED, INELIGIBLE, UNDER_REVIEW, REWARDED, EXPIRED; track milestones separately; inviter sees only minimal status. Never reward old facts retrospectively unless explicit campaign and audited backfill.

## 4. Event configuration and lifecycle

Admin pages registered inside shared `/admin/rewards`: list, template builder, detail, preview, participants/claims/grants, referral review, budget dashboard. Fields: title/localized description, artwork ref, audience/account mode, billing-owner vs user scope, verified status, new-user age, start/end UTC + local timezone, claim window, redeem TTL, recurrence fixed weekly/monthly or once, event priority, reward type/amount, max per scope/lifetime/period, global quota, promotional credit budget, claim mode manual/automatic, service allowlist, eligibility template/version, terms version, enabled flag. Validate server-side bounds (positive integers, percent 1–100, start < end, no contradictory targeting, supported reward SKU, max exposure). Preview maximum face value and explain not cash cost. Draft → Scheduled → Active → Paused → Ended/Archived. Pause stops new qualifications/claims as disclosed; earned claims honor explicit prior reservation/deadline. Hard revoke only fraud/error under audited policy. Published rule version immutable for earned participants; new version for changes, no retroactive reduction. Configurable event start/end eligibility evaluated with trusted UTC time, not scheduler accuracy. Staff preview and confirmation required before publishing, high budget requires step-up. Never expose arbitrary code or SQL expression builder.

Eligibility templates: email verified, new account age, profile completed/verified, fixed distinct local-day activity, real campaign lifecycle, fulfilled purchase, referral qualified, limited open claim. Use bounded AND/OR of allowlisted typed predicates only, evaluate against domain facts and source records. Track each occurrence by stable entity/event ID so replay or edits cannot increment counts. Distinguish marketing `RewardEvent` from internal DomainEvent. No direct frontend completion event. For check-in use explicit authenticated POST; one per local date; no need for consecutive days unless campaign states it; no hidden background login credit. Fixed Monday–Sunday week; claim by configurable grace e.g. 7 days. No stacking overlapping weekly and 28-day incentives unless explicitly approved. Late events use occurredAt and bounded grace; never client timestamp. Queue replay cannot reset progress.

## 5. Claim/grant/redeem correctness

States: progress IN_PROGRESS / ELIGIBLE / INELIGIBLE; claim AVAILABLE / CLAIMED / EXPIRED; grant AVAILABLE / RESERVED / REDEEMED / EXPIRED / REVOKED. Credit grant consumed into ledger at claim; lot maintains remaining balance. Manual claim must check current eligibility, event version, cap, expiry and scope server-side; lock quota and scope rows in consistent order, insert unique claim and grant and ledger/entitlement/outbox atomically. Automatic claim uses same path with stable key. Retry returns same grant; insufficient quota returns `REWARD_QUOTA_EXHAUSTED`, no partial grant. Reservation at eligibility optional but must be accounted, expire/release safely; distinguish earned reserved reward from unreserved eligibility. No network calls inside transaction. For external service fulfillment use outbox pending grant with idempotent consumer, no double award on crash. Show pending state until confirmed. Record audit for admin grant/revoke, no direct balance edits. Refund/reversal cancels unspent promotional benefit only through ledger correction; already spent promo recorded as exception, do not silently debit purchased credits or create negative wallet.

### Reward types

- CREDIT: additive promotional lot with explicit scope, amount, expiry, eligible SKU/category. Default 60 days; use eligible earliest-expiring promo first, then purchased. Respect spend/reserve/release/consume idempotency; each reservation stores allocations per lot. Expired lot unavailable to new reservations. Existing reservations consume before bounded lease expiry, release after expiry becomes expired not available. Preserve bought credits, old trial grants and history (classify existing grants according to original terms; do not retroactively expire). Ledger append-only with expiry and correction operations. Reconcile lot totals with canonical wallet balances. Disclose promo restrictions before spending.
- SUBSCRIPTION_TRIAL: card grants entitlement on explicit activation, not claim. Default activate within 30 days; trial 30 days after activation. Only eligible Solo owner; do not overwrite active Team/Studio, no stacking or auto-renew, no automatic charges. Existing plan/seat/storage service handles effective plan and expiry; data preserved and existing downgrade restrictions applied. Show conflict and keep card until expiry. Owner authorization required; one lifetime trial per owner under policy.
- COUPON: fixed amount or percent discount in satang with exact rounding consistent with billing, eligible SKU, min purchase, max discount, first purchase check, claim expiry, single-use, no stacking unless policy. Bind to server quote/order, reserve while awaiting payment, release on expired/failed checkout; consume only on fulfilled order; validate provider transfer against discounted immutable order amount. Refund policy explicit; do not automatically reissue redeemed promo after refund. Zero-price order uses canonical free entitlement grant, no bank slip. No coupon for creator compensation.
- CAMPAIGN_CAPACITY: applies to one eligible brand-owned campaign via canonical capacity entitlement. Default cap 20, not +20 unless definition says so. Claim by billing owner; verify `campaign.publish_spend` or current spending permission. Capacity never reduced after valid grant/redeem; subsequent upgrade quotes use actual granted tier and configured price policy, preview net charge. If capacity pricing not implemented, disable card; do not modify older publish-fee logic here. No creator wage settlement via credits.
- BADGE: display only, no verification status or privileges; verified badges come from verification service, not marketing rewards.

## 6. Logical schema and constraints

```text
ReferralCode(userId UNIQUE, codeNormalized UNIQUE, status, createdAt)
Referral(id, inviterId, inviteeId UNIQUE, policyVersion, status, attributedAt, expiresAt)
ReferralMilestone(id, referralId, milestoneKey, state, qualifiedAt?, evidenceRefs)
RewardEvent(id, key UNIQUE, status, currentVersion, startAt, endAt, timezone, ownerStaffId)
RewardEventVersion(eventId, version, audience, ruleTemplate, ruleConfig, rewardDefinition, budgetConfig, termsVersion)
RewardBudget(eventId, version, quotaTotal, reserved, granted, creditLimit, creditsReserved, creditsGranted)
UserEventProgress(eventId, version, scopeType, scopeId, periodKey, count, state)
RewardProgressFact(progressId, factKey UNIQUE within progress, occurredAt)
RewardClaim(id, eventId, version, scopeType, scopeId, periodKey, ordinal, state, idempotencyKey, claimedAt)
RewardGrant(id, claimId, beneficiaryId, kind, definitionSnapshot, status, redeemBy, redeemedAt?, canonicalRef?)
DailyCheckIn(userId, localDate, occurredAt)
CreditLot(id, walletId, sourceType, sourceRef, original, available, reserved, expiresAt?, eligibleSkus)
CreditReservationAllocation(reservationId, lotId, amount)
Coupon(id, grantId UNIQUE, ownerId, rulesSnapshot, state, expiry)
CouponRedemption(id, couponId, orderId, status, reservedUntil, discountSatang)
```

Unique `(referralId,milestoneKey)` and beneficiary grant key; unique event/version; progress scope+period; claims event + scope + period + ordinal (lifetime one-time key stable across version); unique `(userId,localDate)`, credit grant source ref, redemption order/coupon, partial unique active reservation per coupon. Check nonnegative integer amounts and budget bounds; lock rows on claim, reservation, expiry and spend; indexes event/status/start, grants owner/status/expiry, referral inviter/status/date, lots wallet/expiry. No generic Strapi public mutation access to these tables. Keep event version snapshots immutable and reference canonical grants. Use actual owner ID, not arbitrary brand membership.

## 7. API and integration

```http
GET /rewards/events
GET /rewards/me/progress
GET /rewards/me/grants
POST /rewards/events/:id/claim
POST /rewards/grants/:id/redeem
GET /rewards/referral/me
POST /rewards/referral/validate       # optional public rate-limited generic result
POST /rewards/check-in
GET /admin/rewards/events
POST /admin/rewards/events
PATCH /admin/rewards/events/:id/draft
POST /admin/rewards/events/:id/publish
POST /admin/rewards/events/:id/pause
GET /admin/rewards/events/:id/stats
GET /admin/rewards/referrals/review
POST /admin/rewards/referrals/:id/decision
```

Auth, CSRF, rate limit and idempotency per contract. Return safe reason codes `NOT_ELIGIBLE`, `ALREADY_CLAIMED`, `REWARD_QUOTA_EXHAUSTED`, `EXPIRED`, `ENTITLEMENT_CONFLICT`, `COUPON_NOT_APPLICABLE`, `PRICE_CHANGED`. Do not allow client reward amount. Consume user/verification/content/campaign/billing facts from shared catalog; emit reward eligibility/grant/redeem/expiry, dedup notification. If notifications absent, cards/history still update. If admin absent, secure API/service tests work but no production event publish except audited deployment config. Feature off stops new claims as configured, allows existing earned rewards redemption or clear recovery policy. No email campaign sender in this branch.

## 8. Growth analytics and tests

Track attributed signup, qualified activation, actual campaign published/completed, referral grant/claimed/redeemed, active trial/paid conversion, reward liability/face value vs marginal cost, net cash purchase, abuse review, cohort D7/D30. No personal data in analytics; no treating promotional consumption as cash revenue. Compare cohorts without rewards where feasible. Admin budget includes outstanding grants/reservations and max cost estimate. Test 100 simultaneous claims for last slot, duplicate/replayed events, self referral, capped paired rewards, multiple account types, timezone boundary, expired/ineligible promo spending, mixed lot reserve/release, checkout retry/refund, existing paid subscription conflict, campaign upgrade idempotency, flags off, privacy, role isolation and existing paid ledger regression. P0 order: rule/config + claim/grant → lot/entitlement/coupon adapters → referral → UI/admin → tests. P1 only when dependencies present.
