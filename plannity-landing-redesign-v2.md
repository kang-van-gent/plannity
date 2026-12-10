# Plannity — Landing Page Redesign & Pricing Spec v2

**Date:** 2026-12-10 | **Branch:** `feature/landing-redesign-v2` | **Status:** Implementation brief; commercial activation subject to founder approval

**Audience:** Coding Agent, UI/UX Designer, Marketing | **Language:** Thai-first / th-TH | **Currency:** THB | **Domain:** plannity.space

## 0. Read first — scope and precedence

Redesign the existing public website, not the authenticated product from scratch. The main business is now CampBoard (campaign management + creator marketplace). Content Workspace remains a useful free entry point, Creator Workspace helps retention, and Rewards & Events supports acquisition/activation. Subscriptions are supplemental revenue, not a prerequisite for CampBoard.

Read these existing documents alongside this file:
- `plannity-marketing-landing-spec.md` — previous marketing strategy; retain audience insights, research, launch plan, and applicable SEO. This v2 replaces its homepage copy, pricing proposal, campaign acquisition funnel and related CTA rules.
- `plannity-campboard-spec.md` — campaign workflows, permissions, direct payments. Its older proposed 10-credit publication fee is superseded by the later capacity-based proposal below, **not automatically by a production price change**.
- `00-shared-integration-contract.md`, `01-super-admin-panel.md`, `02-rewards-events.md`, `03-notifications.md`, `04-realtime-chat.md` — proposed feature extensions and integration boundaries.

Inspect actual repository and production-capability configuration first. Mark each requirement EXISTS / EXTEND / NEW / BLOCKED. Use current Nuxt/Strapi conventions, design tokens, components, auth, pricing/entitlement service, feature flags, billing and existing routes. Do not rebuild CampBoard, wallet, reward engine, admin, notifications, or chat in this branch. Do not activate or change production prices, billing or entitlements from this landing-only branch. If a feature is absent, hide its live sales claims or label it as a future feature in an explicit early-access section. Never fabricate campaigns, reviews, customer counts, conversion metrics or partner logos.

## 1. Strategy & positioning

**Brand:** Plannity

**Product category:** Campaign Management Platform & Creator Marketplace

**Core message:** หาครีเอเตอร์ จัดการแคมเปญ ติดตามงานได้ในที่เดียว

**Commercial headline (when new pricing is active):** ลงประกาศฟรี สมัครงานฟรี จ่ายเฉพาะเมื่อแคมเปญของคุณเติบโต

**English tagline:** Plan. Connect. Create.

**Competitive angle:** Do not try to replace Facebook groups or LINE as discovery channels on day one. Let hiring parties continue posting there, but share a CampBoard application link instead of collecting unstructured applications and managing the entire campaign in spreadsheets. The value is the full workflow after recruitment, not charging for the announcement itself.

| Pillar | User value | Business purpose |
|---|---|---|
| CampBoard | เปิดรับสมัคร คัดเลือก บรีฟ ตรวจงาน ติดตามค่าจ้าง | Primary revenue: campaign capacity |
| Creator Workspace | หางาน ติดตามงานและรายได้ รวมงานภายนอกเมื่อรองรับ | Retention and creator supply |
| Content Workspace | วางแผนคอนเทนต์ ปฏิทินและทำงานร่วมกัน | Acquisition / recurring usage |
| Rewards & Events | ชวนเพื่อน ทำภารกิจ รับสิทธิ์ทดลอง | Growth / activation |
| Upstify | บริการช่วยจัดการแคมเปญแบบมีทีมดูแล | Optional managed service; separately quoted |

Avoid leading with “AI ทำคอนเทนต์ทั้งเดือน” or subscription cards in hero. AI is a secondary feature and should only be advertised if available. Avoid claiming guaranteed jobs, applicants, sales, time savings, safe payment, or verified statistics without evidence.

### Audience and CTA

| Audience | Primary problem | Primary CTA (live) |
|---|---|---|
| Brand / SME | หาคนแล้วต้องรวบรวมใบสมัครและตามงานเอง | สร้างแคมเปญฟรี |
| Agency | จัดการครีเอเตอร์หลายคน หลายลูกค้า งานแก้หลายรอบ | เริ่มจัดการแคมเปญ |
| Creator / KOC / KOL / UGC | งานกระจายหลายกลุ่ม ลืมวันส่งและตามค่าจ้าง | ค้นหางาน / สมัครเป็นครีเอเตอร์ |
| Marketing team / freelancer | วางแผนและจัดการคอนเทนต์ | เริ่มวางแผนฟรี |

Account intent is not permission or paid plan. Existing users can enable additional account modes using existing flows if available.

## 2. Design direction

Build a modern, creative SaaS landing page, with editorial typography, generous whitespace, realistic product screenshots and focused CTAs. Friendly and credible for agencies, not a corporate ERP, job board clone, or a gamified casino aesthetic. The landing page should feel like a unified product, not four unrelated tools.

- Preserve current Plannity logo, wordmark, and brand identity. Primary purple `#6C4CF5`, deep ink `#211C3A`, background `#FBFAFF` / white; accents pink `#FF6FAE`, orange `#FFB23F`, sky `#62C5F4`, green `#A7E66B`. Reuse actual design tokens if they differ; maintain accessible text contrast.
- Thai-friendly typography: use existing font or Noto Sans Thai UI fallback, clear weights; desktop H1 ~48–64px, mobile ~32–40px; body 16–18px, readable line-height. Avoid heavy gradients behind small text.
- Desktop max content width ~1200px; 12-column grid, section spacing 80–112px, mobile 48–64px. Use rounded cards, subtle borders and few purposeful accents. Dark ink band for major CTA or CampBoard workflow, not every section.
- Hero: desktop 50/50 copy and product visual; mobile text first, CTA then screenshot. Use actual UI captures with sanitized/demo data or faithful HTML mockup with explicit `ตัวอย่างหน้าจอ` label. Show application list + assignment status + campaign brief, not just a calendar. No screenshot containing real names, messages, emails, payment evidence, private links or unapproved customer logos.
- Use simple line icons, restrained hover/transition, prefers-reduced-motion, no autoplay video. Show human imagery only where it communicates collaboration; use licensed/owned assets. No generic stock photo dominating hero.
- Main CTA consistent primary purple; secondary outline. Cards, navigation, mobile menu, audience tabs and FAQ accessible by keyboard; no decorative controls pretending to work.

## 3. Public site architecture

Prefer existing URLs; preserve auth and app routes. Public audience pages may use alternative existing slugs to avoid app-route collisions.

| Route (logical) | Objective |
|---|---|
| `/` | Main product positioning and conversion |
| `/campboard` | Campaign management overview + safe public listing if enabled |
| `/brands` | Brand / SME conversion |
| `/agencies` | Multi-creator, multi-brand use case |
| `/creators` | Creator registration and job discovery |
| `/content-planner` | Free planner and existing content tools |
| `/pricing` | CampBoard capacity pricing first; workspace plans second |
| `/rewards` | Optional public explanation of active promotions; personalized claim inside app |
| `/guides`, `/trust`, `/terms`, `/privacy` | Guides, trust, legal and support |
| `/register`, `/login` | Reuse auth, optional intent/referral attribution |

Header: Plannity logo | CampBoard | สำหรับแบรนด์ | สำหรับครีเอเตอร์ | ราคา | เข้าสู่ระบบ | เริ่มใช้งานฟรี. Agency and Content Planner under product/audience dropdown if needed. Rewards menu only if relevant features are live. Footer links to all active pages, support and policy. No link to privileged admin UI. Maintain canonical URLs and redirects; never index authenticated pages, user reward data or private campaigns.

## 4. Homepage — exact copy and layout (live mode)

All copy below assumes the stated feature and commercial policy are active. Use section-level capability checks from section 10 before rendering. Buttons must route to a real working flow.

### 4.1 Hero — CampBoard first

Eyebrow: `CAMPBOARD BY PLANNITY`

H1: **หาครีเอเตอร์ จัดการแคมเปญ ในที่เดียว**

Supporting text: เปิดรับสมัคร KOC, KOL และ Content Creator คัดเลือกคนที่เหมาะกับแบรนด์ จัดการบรีฟ ตรวจงาน และติดตามค่าจ้าง โดยไม่ต้องรวบรวมข้อมูลจากหลายแชตและหลายไฟล์

Primary CTA: **สร้างแคมเปญฟรี**
Secondary CTA: **ฉันเป็นครีเอเตอร์**

Microcopy: `ลงประกาศฟรี • สมัครงานฟรี • ไม่บังคับสมัครรายเดือน`

If direct compensation and zero platform commission are active, add `ไม่หักค่าคอมมิชชันจากค่าจ้าง` with explanation on pricing/FAQ. Do not confuse fee-free creator wages with free campaign capacity.

Hero visual: mock campaign titled `แคมเปญรีวิวสินค้า` marked demo; a brief, applications list and individual creator workflow (ส่งบรีฟ → ส่งงาน → ตรวจงาน → ติดตามค่าจ้าง). No invented popularity counters or testimonials. On mobile avoid cropped unreadable screenshot; stack two UI cards.

### 4.2 Problem and value proposition

H2: **จากประกาศหาคน สู่แคมเปญที่จัดการได้จริง**

Subtitle: คุณยังโพสต์หาครีเอเตอร์ผ่านช่องทางที่คุ้นเคยได้ เพียงแชร์ลิงก์รับสมัครจาก Plannity แล้วจัดการงานต่อในระบบเดียว

Three cards:
1. **ไม่ต้องรวบรวมใบสมัครเอง** — เปิดรับสมัครและดูโปรไฟล์ผู้สมัครจากหน้าเดียว
2. **ไม่ต้องตามงานจากหลายแชต** — เห็นสถานะงานและกำหนดส่งของแต่ละครีเอเตอร์ได้ชัดเจน
3. **ไม่ต้องสรุปทุกอย่างใหม่** — ติดตามงบประมาณ ค่าใช้จ่าย และสถานะการส่งมอบจากข้อมูลจริงในระบบ

Visual flow: Facebook Group / LINE / Social → แชร์ลิงก์ CampBoard → รับสมัคร → คัดเลือก → จัดการงาน. Use text labels, no partnership implication. Manual sharing only; do not imply automatic posting to groups.

### 4.3 Two audience paths

H2: **พื้นที่เดียว เชื่อมคนที่อยากจ้างกับคนที่อยากรับงาน**

Brand / Agency card:
- **ทำแคมเปญได้ โดยไม่ต้องเริ่มจากศูนย์**
- สร้างแคมเปญสาธารณะเพื่อหาคนใหม่ หรือเชิญทีมครีเอเตอร์ที่รู้จักอยู่แล้วผ่านแคมเปญส่วนตัว (only if private campaign live).
- ตั้งงบ คัดเลือก ส่งบรีฟ ตรวจงาน ติดตามค่าใช้จ่าย
- CTA: `เริ่มสร้างแคมเปญ`

Creator card:
- **หางานที่ตรงกับตัวเอง จัดการงานได้เป็นระบบ**
- สร้างโปรไฟล์เดียว ใช้สมัครหลายแคมเปญ ติดตามกำหนดส่งงานและค่าจ้าง
- สมัครบัญชีได้ฟรี ไม่รับประกันการได้รับเลือก; คุณสมบัติขึ้นกับแต่ละงาน
- CTA: `สมัครเป็นครีเอเตอร์`

### 4.4 CampBoard discovery

H2: **ค้นพบโอกาสร่วมงานใหม่บน CampBoard**
Subtitle: ค้นหาตามประเภทงาน แพลตฟอร์ม ค่าตอบแทน และคุณสมบัติที่แบรนด์ระบุ

Display 3–6 real, currently open, approved public campaigns only if public-safe listing API exists. Show public title/brand display name, platform, task type, compensation type (cash / gifting / both), application deadline and explicit requirements; available slots only if authoritative. No private contact, application details, shipping/payment data. If authenticated listing only, use CTA `เข้าสู่ระบบเพื่อดูแคมเปญ` rather than exposing data. If empty: `กำลังเปิดรับแคมเปญชุดแรก` + real onboarding/early-access CTA; no fake listings. Public demo visuals elsewhere must be clearly labeled.

### 4.5 How it works (audience tabs)

H2: **เริ่มต้นง่าย ตั้งแต่หาโอกาสจนจบงาน**

Brand tab: สร้างบรีฟ → แชร์ลิงก์รับสมัคร → คัดเลือกและยืนยันข้อตกลง → ตรวจงานและบันทึกการจ่ายเงิน

Creator tab: สร้างโปรไฟล์ → ยืนยันบัญชีตามเงื่อนไข → สมัครงาน → ส่งผลงานและยืนยันค่าจ้างเมื่อได้รับเงินจริง

Payment copy: ผู้ว่าจ้างจ่ายค่าจ้างให้ครีเอเตอร์โดยตรงตามข้อตกลง Plannity ช่วยติดตามและบันทึกสถานะ ไม่ถือเงินแทน ไม่รับประกันการชำระเงิน

### 4.6 Campaign management showcase

H2: **จัดการครีเอเตอร์ 5 คน หรือ 100 คน ด้วย workflow เดียวกัน** (display only if capacity supports it)

Use a large real screenshot / illustrative UI labeled demo with table of creator, deliverable, due date, status, and actions. Four feature tiles: รายชื่อผู้สมัครและการคัดเลือก, บรีฟและการตรวจงาน, ปฏิทินและกำหนดส่ง, งบประมาณและสถานะการจ่ายเงิน. Keep metrics sourced and distinguish budget from sales; do not claim automatic ROI attribution or bank-verified payments.

Conditional tiles after respective flags are live:
- **คุยงานในพื้นที่เดียว** — พูดคุยรายละเอียดกับคู่ร่วมงานในห้องแชตของงานที่ตกลงรับแล้ว (not open DM or pre-hire chat).
- **รู้ทันทุกความคืบหน้า** — รับการแจ้งเตือนในระบบเมื่อมีการเปลี่ยนสถานะงานหรือกำหนดส่งที่เกี่ยวข้อง (no email, SMS, push claims until enabled).

### 4.7 Creator Workspace

H2: **ไม่ใช่แค่หางาน แต่ช่วยให้จัดการงานของคุณได้ดีขึ้น**
Copy: ดูงานที่สมัคร งานที่กำลังทำ กำหนดส่ง และค่าจ้างที่ได้รับหรือยังค้างชำระในพื้นที่เดียว เพิ่มงานที่รับจากภายนอกได้เมื่อฟีเจอร์พร้อม
CTA: `เริ่มใช้งาน Creator Workspace`
Visual: earnings dashboard with sample amounts explicitly labeled demo, no promise of earnings.

### 4.8 Content Workspace

H2: **วางแผนคอนเทนต์ได้ แม้ยังไม่มีแคมเปญ**
Copy: จัดตารางโพสต์ เก็บไอเดียและบรีฟ และทำงานร่วมกับทีมตามแพ็กเกจที่เลือก ใช้เป็นพื้นที่ทำงานประจำวันของแบรนด์และครีเอเตอร์
CTA: `เริ่มวางแผนฟรี`
Feature labels: Content Calendar, Brand Workspace, Graphic Brief / Task Assignment only when actual capability exists. AI content and brief are optional paid services, not included free by implication. Do not advertise automated TikTok posting while production approval/capability is absent.

### 4.9 Rewards & Events (conditional)

H2: **เริ่มต้นสนุกขึ้น พร้อมสิทธิพิเศษจาก Plannity**
Copy: ชวนเพื่อนมาร่วมใช้งาน ทำภารกิจ และรับสิทธิพิเศษตามกิจกรรมที่เปิดให้เข้าร่วม
CTA: `ดูกิจกรรมและรางวัล` → active rewards page or app with auth return path.

Use live event definitions, approved public copy, eligibility and dates only. Example design cards (not publishable offers until enabled): Team Trial 30 วัน; ชวนเพื่อนรับ Reward Credits; สิทธิ์ทดลองบริหารแคมเปญ 20 คน; Studio ลด 10%; เช็กอินสะสมวัน. Include terms link, availability and expiry. No guaranteed reward solely for signup if qualification is required. No fake countdown or quota. Existing paid credits and promotional credits are different; not cash or wages. Do not promise all event types at launch.

### 4.10 Pricing preview

H2: **เริ่มฟรี จ่ายเมื่อแคมเปญเติบโต**
Copy: เปิดรับสมัครและคัดเลือกได้ฟรี เริ่มบริหารงานได้ถึง 5 ครีเอเตอร์ต่อแคมเปญ หากต้องการรับคนเพิ่ม ค่อยอัปเกรดตามขนาดงาน
Four capacity cards from section 5. CTA `ดูราคาทั้งหมด` → `/pricing`. No subscription-first layout. Add note: ค่าบริการระบบแยกจากค่าจ้างครีเอเตอร์; ราคานี้ใช้เมื่อโมเดลใหม่เปิดใช้งานแล้ว.

### 4.11 Trust, FAQ and final CTA

H2: **ร่วมงานอย่างมีข้อตกลงที่ชัดเจน**
Copy: ตรวจสอบสถานะการยืนยันบัญชีและรายละเอียดงานก่อนตกลงรับงาน เก็บบรีฟและการส่งมอบไว้เป็นระบบ และแจ้งปัญหาผ่านช่องทางที่รองรับ (only show actual review/report capabilities). Verification is not a guarantee against fraud. Paid collaborations should be disclosed and reviews based on genuine experience; prohibit fake reviews and artificial engagement.

FAQ: use section 8. No fabricated social proof. If no verified testimonials, omit section altogether or show workflow preview.

Final H2: **เริ่มแคมเปญแรกของคุณ หรือค้นหางานถัดไปได้เลย**
CTA 1 `สร้างแคมเปญฟรี` | CTA 2 `สมัครเป็นครีเอเตอร์`
Microcopy `ไม่ต้องสมัครแพ็กเกจรายเดือนเพื่อเริ่มใช้ CampBoard` only if true.

## 5. Pricing page — capacity-based commercial proposal

### 5.1 Campaign capacity (primary monetization)

H1: **หาคนฟรี จัดการแคมเปญตามขนาดงาน**
Subtitle: ลงประกาศ รับสมัคร และคัดเลือกได้โดยไม่มีค่าลงประกาศ จ่ายเมื่อจำเป็นต้องบริหารครีเอเตอร์มากกว่าโควตาฟรี ไม่จำเป็นต้องซื้อ Subscription

| Tier | Accepted creator capacity / campaign | Total credits | Nominal THB / campaign |
|---|---:|---:|---:|
| Starter | 5 | 0 | 0 |
| Growth | 20 | 10 | 100 |
| Pro | 50 | 20 | 200 |
| Scale | 100 | 40 | 400 |

This is the latest proposed policy, replacing pay-on-publication. Show these exact values ONLY when the authoritative pricing catalog and capacity service implement and approve them. Prices assume 1 credit = 10 THB nominal; derive equivalents from configuration, disclose bundle/discount effects. Do not silently introduce 1-credit application fees. Public/private campaigns share the same capacity policy if both are enabled. No separate fee for browsing, applying, drafting, publishing, sharing, or applicant screening under this new model. Do not use “unlimited applicants” without disclosing actual abuse/rate limits.

Pricing card copy:
- Starter — `ฟรี` / `เริ่มทดลองบริหารแคมเปญ` / `สูงสุด 5 ครีเอเตอร์`
- Growth — `100 บาท / แคมเปญ` / `สำหรับร้านค้าออนไลน์และ SME` / `สูงสุด 20 ครีเอเตอร์`
- Pro — `200 บาท / แคมเปญ` / `สำหรับทีมการตลาด` / `สูงสุด 50 ครีเอเตอร์`
- Scale — `400 บาท / แคมเปญ` / `สำหรับงานขนาดใหญ่` / `สูงสุด 100 ครีเอเตอร์`

All tiers include common campaign workflow features that are live. Distinguish creator hiring budget from Plannity fees. Do not imply hiring 100 creators costs 400 THB total including wages. More than 100: use contact CTA only if team actually supports larger jobs; otherwise disclose current maximum.

Upgrade illustration: 5 → 20: +10 credits; 20 → 50: +10; 50 → 100: +20. For direct jumps pay total tier cost minus paid capacity entitlement under actual billing rules. Example: hiring 30 creators requires Pro, nominal 200 THB total platform capacity fee, excluding creator pay. Require explicit confirmation before spending; never charge at landing-page click. Capacity enforcement, reservation/concurrency, cancellations/replacements, reward-backed upgrades and historical campaigns belong to CampBoard/billing branches. Do not implement new pricing via frontend alone. If these details are unresolved, disable live tier CTA pending policy decision. No retroactive fee or revocation of previously acquired entitlements.

### 5.2 Creator pricing

Create profile, browse, apply, workroom and basic earnings tracker: free when enabled. Verification free under proposed MVP; review/eligibility rules still apply. No platform commission on agreed compensation under direct-pay model. No paid access to job opportunities. Optional AI and workspace subscription paid separately. CTA `สมัครฟรี`.

### 5.3 Workspace plans (secondary revenue)

Show AFTER campaign capacity. Heading: **พื้นที่ทำงานที่เติบโตไปกับทีมของคุณ**

| Feature | Solo | Team | Studio |
|---|---:|---:|---:|
| Proposed monthly price | ฟรี | 149 บาท | 399 บาท |
| Proposed owned brands | 2 | 5 | ไม่จำกัดจำนวนแบรนด์ตามเงื่อนไข |
| Proposed members including owner | 1 | 5 | 10 |
| Content planner / calendar | Yes | Yes | Yes |
| Team collaboration / assignment / team approval | No | Yes | Yes |
| CampBoard access | Same | Same | Same |
| Capacity fees | By usage | By usage | By usage |
| Creator Workspace | Same | Same | Same |
| Storage | Actual entitlement | Actual entitlement | Actual entitlement |

Proposed additional brand: 49 THB/month for eligible plans. Historical UI before approval: Team 349 THB (2 brands), Studio 999 THB, additional brand 99 THB/month. Use actual active pricing and seat/brand configuration, not historical screenshots or proposed table, for checkout-facing UI. Storage quotas 100 MB / 5 GB / 20 GB appeared in prior design, but are not assumed deployed; never claim unlimited storage. Keep existing paid subscribers' rights and renewal policy. No auto-renew claim if not enabled. No plan required to purchase capacity. Do not imply subscription includes campaign capacity or AI credits unless explicit entitlement exists.

### 5.4 Optional usage-based services

| Service | Proposed / nominal amount | Publication rule |
|---|---:|---|
| AI Content | 1 credit / 10 THB per item | Show when live and actual price confirmed |
| AI Graphic Brief | 1 credit / 10 THB per brief | Same |
| AI Campaign Brief | 1 credit / 10 THB | Future; hide until live |
| Boost Campaign | 5 credits / 50 THB | Future; only after meaningful traffic and transparent placement |
| Featured Campaign | 15 credits / 150 THB / 7 days | Future; sponsored label, actual delivery rules |
| Advanced Report | 5 credits / 50 THB | Future; data availability disclosed |
| White-label Report | 10 credits / 100 THB | Future |
| AI Creator Matching | 5 credits / 50 THB | Future; no guarantee of response |
| Managed Campaign by Upstify | Quote | Optional separate service, consent-based handoff |

Do not add placeholder paid buttons or imply Roadmap services can be purchased now. Credit top-up uses existing wallet/Slip2Go checkout. Purchased credits retain existing non-expiry terms; reward credits can have eligibility and expiry. No transfer/cash-out. No new payment provider.

## 6. Dedicated audience landing pages

### `/brands`
H1: **หาครีเอเตอร์ให้แบรนด์ จัดการงานได้ตั้งแต่ต้นจนจบ**
Sub: แชร์ลิงก์รับสมัครผ่านช่องทางเดิม แล้วคัดเลือกและติดตามงานผ่าน CampBoard
Sections: problem → create brief/share URL demo → applicant & assignment view → capacity pricing → direct payment/trust → FAQ.
CTA `สร้างแคมเปญฟรี` when enabled, otherwise `เข้าร่วมทดลองสำหรับแบรนด์`.

### `/agencies`
H1: **จัดการหลายแคมเปญ หลายครีเอเตอร์ โดยไม่ต้องตามงานจากหลายที่**
Sub: รวมสถานะงาน บรีฟ และค่าใช้จ่ายไว้ใน workflow เดียวสำหรับทีมของคุณ
Sections: manage campaigns by brand; public/private campaign when supported; creator workflow and authorized collaboration; reporting/budget (show advanced reports or agency profitability only if live); capacity pricing + optional plans.
CTA `เริ่มจัดการแคมเปญ` / `เข้าร่วม Agency Beta`.

### `/creators`
H1: **ให้การหางานและการจัดการงานเป็นเรื่องง่ายขึ้น**
Sub: สร้างโปรไฟล์ สมัครงานที่เหมาะกับคุณ และติดตามงานกับค่าจ้างได้ในที่เดียว
Sections: live open campaigns / empty state; profile & verification steps; workroom & earnings; external jobs when enabled; rewards only active offers; FAQ about qualification and direct payment.
CTA `สมัครเป็นครีเอเตอร์` / `ลงทะเบียน Early Access`. ไม่จำกัดยอดผู้ติดตามในการสมัครบัญชี หากเป็นจริง; แต่แต่ละแคมเปญอาจมีเกณฑ์ของตัวเอง.

### `/content-planner`
H1: **จัดระเบียบทุกไอเดีย ให้พร้อมลงคอนเทนต์**
Sub: วางแผนโพสต์ ดูปฏิทิน และทำงานกับทีมตามแพ็กเกจที่เลือก
Sections: actual planner screenshots; workflow; plan limits and optional paid AI; link to CampBoard as next step. CTA `เริ่มวางแผนฟรี`.

## 7. Rewards campaign copy and conditions

Do not hardcode a permanent welcome banner. Use actual public-approved event data from Rewards service (or hide if unavailable). Proposed initial offers:

| Offer card | Suggested copy | Required condition / caveat |
|---|---|---|
| Welcome | ทดลอง Team ฟรี 30 วัน | New verified users, one lifetime; claim then activate, no automatic charge; actual window |
| Invite & Earn | ชวนเพื่อนรับ 2 เครดิต เพื่อนรับ 1 เครดิต | Only after qualifying active use and fraud review; proposed cap 20 referral credits/month/inviter |
| First Campaign | รับสิทธิ์ Growth สูงสุด 20 ครีเอเตอร์ | One eligible verified billing owner, capacity service active; redemption conditions |
| Studio Starter | ส่วนลด Studio 10% สำหรับการซื้อครั้งแรก | Single-use, proposed 30-day redemption, no stacking by default |
| Weekly Check-in | เช็กอินครบ 7 วัน รับ 1 Reward Credit | Seven distinct local days in fixed week, only if event active |

Show actual start/end and claim/redemption expiry, caps, eligible service, terms. If signup via referral, preserve valid referral parameter through onboarding using existing registration logic. Avoid promises of cash rewards or guaranteed credit simply on login. No promotional mission rewarding fake engagement or misleading reviews.

## 8. FAQ — publish only answers consistent with active features/pricing

**CampBoard คืออะไร?** — พื้นที่สำหรับแบรนด์และเอเจนซี่เปิดรับสมัครครีเอเตอร์ จัดการงาน และติดตามการส่งมอบ ส่วนครีเอเตอร์สามารถค้นหาและสมัครงานที่เหมาะกับตัวเองได้

**ต้องจ่ายเงินเพื่อลงประกาศไหม?** — ภายใต้โมเดลใหม่ ลงประกาศและคัดเลือกฟรี เริ่มจัดการได้ 5 ครีเอเตอร์ต่อแคมเปญ หากต้องการมากขึ้นจึงอัปเกรดตามขนาดงาน

**มีค่าธรรมเนียมสมัครงานไหม?** — ไม่มีค่าธรรมเนียมสมัครงานภายใต้นโยบายเปิดใช้ฟรี ไม่รับประกันการได้รับเลือก

**ต้องสมัคร Team หรือ Studio ก่อนหรือไม่?** — ไม่ต้อง หากต้องการทำงานร่วมกับทีมและดูแลหลายแบรนด์ จึงเลือกแพ็กเกจตามความเหมาะสม

**แชร์ประกาศไป Facebook หรือ LINE ได้หรือไม่?** — แชร์ลิงก์รับสมัครที่ระบบสร้างให้ได้ด้วยตัวเอง โดยปฏิบัติตามกฎของแต่ละชุมชน (only if link sharing exists)

**มีครีเอเตอร์อยู่แล้ว ใช้ได้ไหม?** — ใช้แคมเปญส่วนตัวและเชิญคนที่มีอยู่ได้เมื่อฟีเจอร์นี้เปิดใช้งาน; otherwise hide question or state explicitly not yet available.

**จ่ายค่าจ้างอย่างไร?** — ผู้ว่าจ้างจ่ายตรงให้ครีเอเตอร์ตามข้อตกลง Plannity บันทึกสถานะ ไม่ถือเงินหรือรับประกันการชำระเงิน และไม่หักเปอร์เซ็นต์ค่าจ้างในโมเดลปัจจุบัน

**ยืนยันบัญชีแล้วปลอดภัยแน่นอนหรือไม่?** — การยืนยันช่วยเพิ่มข้อมูลประกอบการตัดสินใจ แต่ไม่รับประกันตัวตน ผลงาน การจ่ายเงิน หรือความปลอดภัยทุกกรณี ควรตรวจสอบข้อตกลงก่อนรับงาน

**คุยงานหรือแจ้งปัญหาได้ไหม?** — เมื่อเปิดใช้ Chat สามารถคุยในห้องของงานที่ตกลงรับแล้วได้ ส่วนการแจ้งข้อพิพาท/ปัญหาใช้ช่องทางที่ระบบรองรับ การคุยแชตไม่เปลี่ยนสถานะงานหรือยืนยันเงินโดยอัตโนมัติ

**เครดิตหมดอายุไหม?** — เครดิตที่ซื้อเป็นไปตามนโยบายเดิม ส่วน Reward Credits อาจหมดอายุหรือจำกัดบริการตามเงื่อนไขที่ระบุไว้ก่อนรับรางวัล

**Plannity รับประกันยอดขายหรือยอดวิวไหม?** — ไม่รับประกัน ผลขึ้นอยู่กับแคมเปญ ครีเอเตอร์ และข้อมูลวัดผลจริง

## 9. Acquisition loops and conversion tracking

Main loop: brand creates campaign → copies public application URL → shares in permitted communities → creator opens job detail → signs up / verifies → applies → accepted assignment → completed delivery → repeat hiring. Preserve campaign return destination after login/verification. No forced subscription or referral requirement. Secondary loop: creator uses free personal workspace → receives actual job opportunity → shares referral → invitee qualifies → reward if eligible. No unsolicited contacts or mass messaging.

Track with existing analytics, not a new CRM: `landing_view`, `audience_cta_clicked`, `pricing_viewed`, `signup_started`, `signup_completed`, `campaign_link_shared`, `campaign_published`, `creator_profile_completed`, `campaign_application_created`, `assignment_accepted`, `assignment_completed`, `capacity_upgrade_completed`, `reward_claimed`. Map to existing canonical event names rather than duplicate. Public analytics use coarse source/medium/campaign/intent only; never send raw referral codes, private URLs, identities, message bodies or payment evidence to third-party analytics. Respect consent. Use server facts for successful downstream outcomes; clicks do not equal purchases or activation.

Measure qualified campaign publications, first qualified application time, fill rate, completed assignments, repeat hiring, paid capacity conversion, referral activation and actual net revenue. Do not optimize signup count alone. GMV (direct creator compensation) is not Plannity revenue. Suggested 30-day pilot: secure 3–5 genuine hiring parties first, recruit creators matching their jobs, test willingness to pay after free capacity; targets and budget remain internal and not public proof.

## 10. Launch modes and feature readiness

Implement capability-driven rendering using the existing server-side config/flag service; these logical names are examples, not new competing flag storage. SSR and client must agree. Never reveal admin/internal flags or private data.

| Capability | If active | If inactive / absent |
|---|---|---|
| CampBoard marketplace | Show create/apply CTA and matching live copy | Early-access CTA, no job claims or charges |
| New capacity pricing | Show free publishing + tier prices from catalog | Show actual active price clearly, or hide proposed tiers and show early access; never claim free posting if old fee applies |
| Public listing / share link | Show safe real job cards and URL-sharing feature | Authenticated listing CTA or approved demo, no public API leakage |
| Private campaign | Show private campaign / invite use case | Hide or explicitly future, not primary claim |
| Creator workspace / external jobs | Show active modules individually | Hide unavailable modules |
| Rewards / specific events | Show approved live offers only | Hide cards; no promise of credits or trials |
| Notifications | Show actual in-app alerts only | Hide feature tile |
| Chat | Show scoped accepted-assignment chat | Hide feature tile |
| AI / posting / advanced reports | Show only actual production capabilities | Hide, or explicit roadmap without purchase CTA |

### Early-access hero (copy)
Eyebrow: `CAMPBOARD EARLY ACCESS`
H1: **เรากำลังสร้างพื้นที่ทำงานสำหรับแบรนด์และครีเอเตอร์**
Sub: ร่วมทดลอง Plannity และช่วยออกแบบ workflow ตั้งแต่การหาคนไปจนถึงการจัดการแคมเปญ ขณะนี้ CampBoard อยู่ระหว่างเตรียมเปิดใช้งาน
CTA 1 `ลงทะเบียนสำหรับแบรนด์และเอเจนซี่` | CTA 2 `ลงทะเบียนสำหรับครีเอเตอร์`
Secondary link: `ทดลอง Content Planner` if live. If waitlist endpoint absent, reuse actual signup/feedback or add minimal consent-based early-access capture only after approval; do not fake submission confirmation. No payment or job availability promise. A waitlist is not a verified creator profile or accepted application.

### Mixed launch
CampBoard may be live while rewards/chat/capacity are not. In this case keep active core copy, use actual fee disclosure, hide unavailable features. Do not switch entire site to live simply because one flag is on. Keep early access separate from production registration where needed. Never show discount strikethrough or countdown without a real configured offer.

## 11. SEO, accessibility and performance

| Page | Suggested title (adjust to actual live mode) |
|---|---|
| Home | Plannity — แพลตฟอร์มจัดการแคมเปญและหาครีเอเตอร์ |
| CampBoard | CampBoard — หาครีเอเตอร์ KOC KOL และจัดการแคมเปญ |
| Brands | หาครีเอเตอร์รีวิวสินค้าและจัดการแคมเปญ | 
| Creators | หางานรีวิวสินค้าและจัดการงานครีเอเตอร์ | 
| Agencies | ระบบจัดการ Influencer Campaign สำหรับเอเจนซี่ |
| Pricing | ราคา CampBoard และแพ็กเกจ Plannity |
| Planner | วางแผนคอนเทนต์และปฏิทินโพสต์ | 

Homepage meta description (live): `เปิดรับสมัครครีเอเตอร์ คัดเลือก ตรวจงาน และติดตามค่าจ้างผ่าน CampBoard พร้อม Content Workspace สำหรับแบรนด์ เอเจนซี่ และครีเอเตอร์`.

Use semantic H1 once per page, meaningful H2, OG image, canonical and sitemap for active public pages. No index for auth/private/empty demo pages where appropriate. No fake Review/AggregateRating or JobPosting markup; add structured listing data only if compliant and actually public/eligible. Lazy-load below-fold images, responsive optimized hero image, avoid loading full app runtime/real-time connection for visitors. Target LCP <= 2.5s on representative mobile as goal, not measured claim. Test keyboard navigation, focus, mobile 360px, contrast and reduced motion. Reuse existing consent and privacy policy; update terms via approved legal workflow before changing commercial policies.

## 12. Engineering scope and acceptance criteria

P0: audit current landing and config; implement shared public layout, homepage sections, responsive visuals, audience CTAs, pricing hierarchy, active/early-access rendering, route preservation and metadata. P1: dedicated audience pages, public-safe campaign preview, referral attribution, analytics and approved live rewards cards. P2: real case studies, richer demos, guides and experiments after data exists. No unrelated app redesign, price migration or new feature implementations.

- [ ] First viewport communicates CampBoard and two audience paths; no AI/subscription-first positioning.
- [ ] Existing auth, pricing/checkout, planner and app routes continue working.
- [ ] Campaign pricing uses canonical config; proposal never appears as live without approval and entitlement support.
- [ ] Capacity fees and creator compensation clearly separate; no misleading unlimited, free or zero-commission claims.
- [ ] Public/Private campaigns, Rewards, Chat, Notifications, AI and reports are gated individually.
- [ ] Public listing never exposes private or applicant data; empty states truthful.
- [ ] Campaign return path and referral context survive signup when supported, validated against open redirects.
- [ ] All CTAs functional in current mode, including mobile and error states; no fake form success.
- [ ] No hardcoded customer counts, fake testimonials, job listings, or reward inventory.
- [ ] SSR, SEO, accessibility, responsive layouts and performance tested.
- [ ] Regression tests pass with all optional feature flags off and with supported ones on.
- [ ] Provide inventory of implemented/blocked sections, screenshots at mobile/desktop, tests, and explicit pricing approval checklist before deployment.

## 13. Coding Agent handoff

```text
Read plannity-landing-redesign-v2.md, the previous marketing and CampBoard specs,
and all 5 shared/feature specifications.
Inspect the existing Plannity repository first. Classify every requirement
EXISTS / EXTEND / NEW / BLOCKED and inspect actual production flags and prices.

Implement a public landing redesign on feature/landing-redesign-v2.
CampBoard is the primary product; subscriptions are secondary.
Use the new capacity-based pricing PROPOSAL only when it is approved and the
canonical pricing/entitlement service supports it. Do not change production
pricing, checkout, wallet, campaign lifecycle or entitlement rules in this branch.
Reuse existing Nuxt UI, auth, design tokens, routes, and analytics.
Implement P0 first: home, pricing, audience entry points, safe launch modes,
responsive layout, CTA routing and SEO. Then implement eligible P1 items.
Gate each feature individually; do not advertise or sell unavailable functionality.
Do not invent campaigns, statistics, user testimonials or partner logos.
Run regression tests and provide desktop/mobile screenshots plus blocked items.
```

## 14. Founder approval checklist

Confirm before public rollout: capacity tiers and billing timing; subscription prices and existing-user treatment; actual storage/brand/seat limits; referral and reward budgets; availability of private campaigns, share links, creator verification, notifications and chat; support policy and direct payment terms. This file updates the landing proposal, not evidence of implementation or approval of commercial changes.
