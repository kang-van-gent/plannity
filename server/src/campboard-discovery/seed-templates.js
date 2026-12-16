'use strict';

/**
 * Starter campaign templates (discovery spec §4.1). Seeded once as PUBLISHED, origin SEED; staff
 * edit, version, archive or replace them in the console. Suggestions only: no budget, pay,
 * follower minimums, product claims, specifications or calendar dates (timeline = day offsets
 * the brand must confirm). [] = the creator / brand fills it in.
 */

const D = (type, objective, category, platform, format, extra = {}) => ({
  type, objective, category,
  deliverables: [{ key: 'd1', platform, format, quantity: 1, requiresDraft: true, revisionLimit: 1, guidance: '' }],
  rights: { scope: 'ORGANIC', termDays: 90 },
  timeline: { closeInDays: 7, draftInDays: 14, publishInDays: 21 },
  ...extra,
});

const TEMPLATES = [
  {
    slug: 'product_review', sortOrder: 10, industryKey: null, seasonalTag: null,
    th: {
      title: 'รีวิวสินค้า', purpose: 'ให้ครีเอเตอร์ลองใช้จริงแล้วเล่าความเห็นอย่างตรงไปตรงมา',
      description: 'ส่งสินค้าให้ครีเอเตอร์ใช้จริง แล้วทำคลิปหรือโพสต์รีวิวด้วยความเห็นของตัวเอง เหมาะกับสินค้าที่ต้องการความน่าเชื่อถือ',
      outline: 'สินค้า: [ชื่อสินค้าและรุ่น]\nกลุ่มเป้าหมาย: [ใครควรเห็นรีวิวนี้]\nสิ่งที่อยากให้ลองและเล่า: [ประเด็นที่อยากให้พูดถึง]\nโทนของคลิป: เป็นธรรมชาติ เล่าจากประสบการณ์จริง\nข้อห้าม: [สิ่งที่ห้ามพูดหรือห้ามทำ]',
      selectionCriteria: ['คอนเทนต์ตรงกับกลุ่มลูกค้าของสินค้า', 'เคยทำรีวิวที่เล่าข้อดีข้อเสียอย่างตรงไปตรงมา'],
      checklist: ['ติด #โฆษณา หรือแท็กพาร์ทเนอร์ของแพลตฟอร์มทุกโพสต์', 'ความเห็นเป็นของครีเอเตอร์เอง แบรนด์ไม่บังคับให้ชม', 'พูดถึงสรรพคุณได้เฉพาะที่แบรนด์อนุมัติไว้'],
      disclosure: '#โฆษณา หรือแท็กพาร์ทเนอร์ที่แพลตฟอร์มมีให้',
    },
    en: {
      title: 'Product review', purpose: 'Creators try the product and share an honest opinion',
      description: 'Send the product, the creator uses it and posts a review in their own words. Good when you need credibility.',
      outline: 'Product: [name and model]\nAudience: [who should see this review]\nWhat to try and talk about: [points to cover]\nTone: natural, from real use\nDo not: [anything to avoid]',
      selectionCriteria: ['Content matches the product’s customers', 'Has posted reviews that show pros and cons honestly'],
      checklist: ['Every post carries #ad or the platform’s paid-partnership label', 'The opinion is the creator’s own; the brand doesn’t require praise', 'Product claims only as approved by the brand'],
      disclosure: '#ad or the platform’s paid-partnership label',
    },
    defaults: D('KOC_REVIEW', 'PRODUCT_REVIEW', 'lifestyle', 'tiktok', 'SHORT_VIDEO', { shippingRequired: true, compensationKind: 'HYBRID' }),
  },
  {
    slug: 'ugc_production', sortOrder: 20, industryKey: null, seasonalTag: null,
    th: {
      title: 'ผลิตคอนเทนต์ UGC', purpose: 'ได้ไฟล์วิดีโอ/รูปไปใช้ในช่องทางของแบรนด์เอง',
      description: 'ครีเอเตอร์ถ่ายคลิปหรือรูปแล้วส่งไฟล์ให้แบรนด์ ไม่ต้องโพสต์ลงช่องตัวเอง ระบุสิทธิ์การใช้งานให้ชัด',
      outline: 'สิ่งที่ต้องถ่าย: [ฉาก/มุม/การใช้งาน]\nสัดส่วนและความยาว: [เช่น 9:16 ไม่เกิน 30 วินาที]\nจำนวนเวอร์ชัน: [ฮุก/จบ ต่างกันกี่แบบ]\nไฟล์ที่ต้องส่ง: [ไฟล์ดิบ/ตัดต่อแล้ว ซับไตเติล]\nข้อห้าม: [เพลงติดลิขสิทธิ์ โลโก้คู่แข่ง ฯลฯ]',
      selectionCriteria: ['ตัวอย่างงาน UGC ที่ภาพและเสียงชัด', 'ส่งงานตรงเวลา'],
      checklist: ['ระบุสิทธิ์การใช้งาน (ช่องทาง ระยะเวลา โฆษณาแบบจ่ายเงินหรือไม่) ให้ชัดก่อนเริ่มงาน', 'ไม่ใช้เพลงหรือฟุตเทจที่ไม่มีสิทธิ์'],
      disclosure: 'แบรนด์ติดป้ายโฆษณาเมื่อนำไปใช้',
    },
    en: {
      title: 'UGC production', purpose: 'Get video/photo files for your own channels',
      description: 'The creator shoots and hands over files; nothing is posted on their channel. State usage rights clearly.',
      outline: 'What to shoot: [scenes / angles / use]\nRatio and length: [e.g. 9:16, up to 30 seconds]\nVersions: [how many hooks / endings]\nFiles to deliver: [raw / edited, captions]\nDo not: [licensed music, competitor logos, etc.]',
      selectionCriteria: ['UGC samples with clear picture and sound', 'Delivers on time'],
      checklist: ['Usage rights (channels, term, paid ads or not) agreed before work starts', 'No music or footage without a licence'],
      disclosure: 'The brand labels it as an ad when used',
    },
    defaults: { ...D('UGC', 'CONTENT_PRODUCTION', 'lifestyle', 'ugc', 'RAW_FOOTAGE', { compensationKind: 'PAID' }), rights: { scope: 'ORGANIC_AND_PAID', termDays: 180 } },
  },
  {
    slug: 'product_seeding', sortOrder: 30, industryKey: null, seasonalTag: null,
    th: {
      title: 'ส่งสินค้าให้ลอง (Product seeding)', purpose: 'ส่งของให้ลองแบบไม่บังคับรีวิวเชิงบวก',
      description: 'ส่งสินค้าเป็นของขวัญให้ครีเอเตอร์ลอง ถ้าชอบอาจโพสต์ด้วยความเห็นของตัวเอง ของขวัญไม่ใช่ค่าจ้างเงินสด',
      outline: 'สินค้าที่จะส่ง: [ชื่อ จำนวน]\nสิ่งที่หวังให้เกิด: [เช่น ลองใช้แล้วเล่าความรู้สึกจริง]\nสิ่งที่ครีเอเตอร์ไม่ต้องทำ: ไม่บังคับให้รีวิวในแง่ดี\nการส่งของ: [ส่งภายในกี่วันหลังตกลง]',
      selectionCriteria: ['สนใจสินค้าประเภทนี้จริง'],
      checklist: ['บอกชัดว่าเป็นของขวัญ ไม่ใช่การจ้างเงินสด', 'ไม่บังคับให้ความเห็นเชิงบวก', 'ถ้าโพสต์ ต้องเปิดเผยว่าได้รับของจากแบรนด์'],
      disclosure: 'ระบุว่าได้รับสินค้าจากแบรนด์ เช่น #ได้รับสินค้าฟรี',
    },
    en: {
      title: 'Product seeding', purpose: 'Gift the product with no positive review required',
      description: 'Gift the product; if the creator likes it they may post their own opinion. A gift is not cash pay.',
      outline: 'What we send: [product, quantity]\nWhat we hope for: [e.g. try it and share a genuine reaction]\nNot required: a positive review\nShipping: [ships within N days of agreement]',
      selectionCriteria: ['Genuinely interested in this kind of product'],
      checklist: ['Clearly a gift, not cash pay', 'No positive opinion required', 'Any post discloses the gift from the brand'],
      disclosure: 'Disclose the gift, e.g. #gifted',
    },
    defaults: { ...D('KOC_REVIEW', 'AWARENESS', 'lifestyle', 'instagram', 'PHOTO', { shippingRequired: true, compensationKind: 'GIFTED' }), deliverables: [{ key: 'd1', platform: 'instagram', format: 'STORY', quantity: 1, requiresDraft: false, revisionLimit: 0, guidance: '' }] },
  },
  {
    slug: 'store_visit', sortOrder: 40, industryKey: null, seasonalTag: null,
    th: {
      title: 'ชวนไปร้าน / หน้าร้าน', purpose: 'ให้ครีเอเตอร์ไปที่ร้านแล้วเล่าประสบการณ์',
      description: 'เชิญครีเอเตอร์ในพื้นที่ไปหน้าร้าน ลองบริการหรือสินค้า แล้วทำคอนเทนต์พาไปดู',
      outline: 'ร้าน/สาขา: [ชื่อและพื้นที่]\nวันเวลาที่ไปได้: [ช่วงเวลาที่ร้านสะดวก]\nสิ่งที่อยากให้ลอง: [เมนู/บริการ]\nสิ่งที่ร้านเตรียมให้: [เช่น เมนูทดลอง]\nข้อห้าม: [มุมที่ถ่ายไม่ได้]',
      selectionCriteria: ['อยู่หรือเดินทางมาพื้นที่นี้ได้สะดวก', 'คอนเทนต์ตรงกับลูกค้าของร้าน'],
      checklist: ['นัดวันเวลาให้ชัดก่อนไป', 'ขออนุญาตก่อนถ่ายลูกค้าคนอื่นหรือพนักงาน', 'ติด #โฆษณา หรือแท็กพาร์ทเนอร์'],
      disclosure: '#โฆษณา หรือแท็กพาร์ทเนอร์ที่แพลตฟอร์มมีให้',
    },
    en: {
      title: 'Store visit', purpose: 'Creators visit your location and share the experience',
      description: 'Invite local creators to your store, try the product or service and post a walkthrough.',
      outline: 'Store / branch: [name and area]\nWhen they can come: [times that suit the store]\nWhat to try: [menu / service]\nWhat we prepare: [e.g. tasting set]\nDo not film: [restricted areas]',
      selectionCriteria: ['Lives in or can easily reach the area', 'Content matches the store’s customers'],
      checklist: ['Agree the visit date and time first', 'Ask before filming other customers or staff', 'Every post carries #ad or the paid-partnership label'],
      disclosure: '#ad or the platform’s paid-partnership label',
    },
    defaults: D('SPONSORED', 'AWARENESS', 'local', 'tiktok', 'SHORT_VIDEO', { compensationKind: 'HYBRID' }),
  },
  {
    slug: 'affiliate', sortOrder: 50, industryKey: null, seasonalTag: null,
    th: {
      title: 'แอฟฟิลิเอต', purpose: 'ครีเอเตอร์ได้ค่าคอมมิชชั่นจากยอดขายผ่านลิงก์',
      description: 'ครีเอเตอร์โพสต์พร้อมลิงก์/โค้ดของตัวเอง ระบุค่าคอมมิชชั่นและวิธีนับยอดให้ชัด CampBoard บันทึกได้เฉพาะค่าจ้างคงที่หรือของขวัญ ส่วนคอมมิชชั่นตกลงตามที่เขียนในบรีฟ',
      outline: 'สินค้า: [ชื่อ]\nค่าคอมมิชชั่น: [กี่ % หรือกี่บาทต่อชิ้น นับจากอะไร]\nช่องทางติดตามยอด: [ลิงก์/โค้ด แพลตฟอร์มที่ใช้]\nรอบการจ่าย: [จ่ายเมื่อไร]\nข้อห้าม: [สิ่งที่ห้ามพูด]',
      selectionCriteria: ['เคยทำคอนเทนต์ขายของหรือแอฟฟิลิเอต'],
      checklist: ['เขียนอัตราคอมมิชชั่นและวิธีนับยอดในบรีฟ', 'ติด #โฆษณา หรือแท็กพาร์ทเนอร์', 'ห้ามสัญญาผลลัพธ์เกินจริง'],
      disclosure: '#โฆษณา และบอกว่าเป็นลิงก์แอฟฟิลิเอต',
    },
    en: {
      title: 'Affiliate', purpose: 'Creators earn commission on sales through their link',
      description: 'Creators post with their own link or code. State the commission and how sales are counted. CampBoard only records fixed pay or gifts; the commission follows what you write in the brief.',
      outline: 'Product: [name]\nCommission: [% or amount per item, counted how]\nTracking: [link / code, platform]\nPayout: [when]\nDo not: [anything to avoid]',
      selectionCriteria: ['Has made selling or affiliate content before'],
      checklist: ['Commission rate and counting method written in the brief', 'Every post carries #ad or the paid-partnership label', 'No exaggerated results promised'],
      disclosure: '#ad and say it is an affiliate link',
    },
    defaults: D('SPONSORED', 'CONVERSION', 'lifestyle', 'tiktok', 'SHORT_VIDEO', { compensationKind: 'AFFILIATE' }),
  },
  {
    slug: 'double_date_promo', sortOrder: 60, industryKey: null, seasonalTag: 'double_date',
    th: {
      title: 'โปรวันเลขเบิ้ล', purpose: 'ปลุกยอดช่วงแคมเปญวันเลขเบิ้ล (เช่น 11.11)',
      description: 'คอนเทนต์ชวนซื้อช่วงโปรวันเลขเบิ้ล เลือกวันที่จริงเอง ระบบไม่ใส่วันให้อัตโนมัติ',
      outline: 'แคมเปญ: [เช่น 11.11 — ใส่วันที่จริง]\nโปรโมชัน: [ส่วนลด/ของแถมที่ยืนยันแล้ว]\nช่วงที่ต้องโพสต์: [ก่อนวันโปรกี่วัน]\nสิ่งที่ต้องบอก: [โค้ด/ลิงก์ เงื่อนไข]\nข้อห้าม: [ห้ามบอกราคาที่ยังไม่ยืนยัน]',
      selectionCriteria: ['ผู้ติดตามมักซื้อของออนไลน์'],
      checklist: ['ใส่วันโปรและเงื่อนไขที่ยืนยันแล้วเท่านั้น', 'ติด #โฆษณา หรือแท็กพาร์ทเนอร์'],
      disclosure: '#โฆษณา หรือแท็กพาร์ทเนอร์ที่แพลตฟอร์มมีให้',
    },
    en: {
      title: 'Double date promotion', purpose: 'Drive sales around a double-date event (e.g. 11.11)',
      description: 'Shopping content around a double-date sale. You choose the real dates; none are filled in for you.',
      outline: 'Event: [e.g. 11.11 — add the real date]\nPromotion: [confirmed discount / gift]\nPosting window: [how many days before]\nMust mention: [code / link, conditions]\nDo not: [quote unconfirmed prices]',
      selectionCriteria: ['Followers often shop online'],
      checklist: ['Only confirmed promotion dates and conditions', 'Every post carries #ad or the paid-partnership label'],
      disclosure: '#ad or the platform’s paid-partnership label',
    },
    defaults: D('SPONSORED', 'CONVERSION', 'lifestyle', 'tiktok', 'SHORT_VIDEO', { compensationKind: 'PAID' }),
  },
  {
    slug: 'technical_demo', sortOrder: 70, industryKey: 'chemical', seasonalTag: null,
    th: {
      title: 'สาธิตสินค้าเทคนิค / อุตสาหกรรม', purpose: 'อธิบายการใช้งานสินค้าเทคนิคหรือเคมีภัณฑ์อย่างถูกต้องและปลอดภัย',
      description: 'ให้ผู้เชี่ยวชาญหรือช่างที่ใช้งานจริงอธิบายการใช้สินค้า ต้องใช้ข้อความ/สรรพคุณที่แบรนด์อนุมัติ และคำแนะนำความปลอดภัยจากแบรนด์เท่านั้น',
      outline: 'สินค้า: [ชื่อ รุ่น ประเภทงานที่ใช้]\nผู้ชมเป้าหมาย: [เช่น ช่าง เจ้าของโรงงาน เกษตรกร]\nสิ่งที่ต้องอธิบาย: [ขั้นตอนการใช้งานตามคู่มือของแบรนด์]\nข้อความ/สรรพคุณที่อนุมัติ: ใส่ในช่อง "ข้อความที่อนุญาต" ก่อนเผยแพร่\nความปลอดภัย: ใช้คำแนะนำและอุปกรณ์ป้องกันตามเอกสารของแบรนด์ (SDS/คู่มือ)\nข้อห้าม: ห้ามสาธิตการใช้งานผิดวิธีหรือเสี่ยงอันตราย',
      selectionCriteria: ['มีประสบการณ์ใช้งานจริงในงานประเภทนี้', 'อธิบายขั้นตอนได้ชัดเจน'],
      checklist: ['พูดได้เฉพาะสรรพคุณที่แบรนด์อนุมัติ', 'แสดงการใช้อุปกรณ์ป้องกันตามคู่มือของแบรนด์', 'ไม่สาธิตวิธีที่ไม่อยู่ในคู่มือ', 'ติด #โฆษณา หรือแท็กพาร์ทเนอร์'],
      disclosure: '#โฆษณา หรือแท็กพาร์ทเนอร์ที่แพลตฟอร์มมีให้',
    },
    en: {
      title: 'Industrial / technical product demo', purpose: 'Explain a technical or chemical product correctly and safely',
      description: 'A practitioner or expert who uses it explains the product. Only brand-approved claims and the brand’s own safety guidance.',
      outline: 'Product: [name, model, application]\nAudience: [e.g. technicians, factory owners, farmers]\nWhat to explain: [steps from the brand’s manual]\nApproved claims: add them under "Permitted claims" before publishing\nSafety: follow the brand’s documents (SDS / manual) and protective equipment\nDo not: demonstrate misuse or risky handling',
      selectionCriteria: ['Hands-on experience in this kind of work', 'Explains steps clearly'],
      checklist: ['Only brand-approved claims', 'Shows protective equipment as in the brand’s manual', 'No handling outside the manual', 'Every post carries #ad or the paid-partnership label'],
      disclosure: '#ad or the platform’s paid-partnership label',
    },
    defaults: { ...D('SPONSORED', 'ENGAGEMENT', 'chemical', 'youtube', 'SHORT_VIDEO', { compensationKind: 'PAID', claimsRequired: true }), eligibility: { categories: ['chemical', 'industrial', 'construction'], creatorTypes: ['expert'] } },
  },
];

/** Rows for the template table: one per (slug, locale). */
function seedTemplates() {
  const out = [];
  for (const t of TEMPLATES) {
    for (const locale of ['th', 'en']) {
      const l = t[locale];
      out.push({
        templateKey: `${t.slug}:${locale}`, slug: t.slug, language: locale, title: l.title, description: l.description, purpose: l.purpose,
        industryKey: t.industryKey, seasonalTag: t.seasonalTag, sortOrder: t.sortOrder,
        defaults: { ...t.defaults, outline: l.outline, selectionCriteria: l.selectionCriteria, checklist: l.checklist, disclosure: l.disclosure },
      });
    }
  }
  return out;
}

module.exports = { TEMPLATES, seedTemplates };
