// Kutu kataloğu ve doğrulayıcı. Tarayıcı, sunucu ve testler aynı dosyayı kullanır.
// LLM yalnızca bu katalogdan seçim yapar; buradan geçmeyen hiçbir şey ekrana çizilmez.

export const COLORS = ['sari', 'mercan', 'mavi', 'mor', 'yesil', 'gri'];

// Boyutlar 12 sütunlu tuvalin birimidir: [varsayılan, en küçük]
export const CATALOG = {
  note: { w: [3, 2], h: [3, 2] },
  todo: { w: [3, 2], h: [4, 3] },
  countdown: { w: [4, 2], h: [3, 2] },
  clock: { w: [3, 2], h: [2, 2] },
  weather: { w: [4, 3], h: [3, 3] },
  chart: { w: [5, 3], h: [4, 3] },
  link: { w: [3, 2], h: [3, 2] },
  counter: { w: [3, 2], h: [3, 3] },
  timer: { w: [3, 2], h: [3, 3] },
};
export const TYPES = Object.keys(CATALOG);
export const ACTIONS = ['create', 'update', 'delete', 'reject'];
export const MAX_W = 12;
export const MAX_H = 8;

export class SpecError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SpecError';
  }
}

const fail = (m) => { throw new SpecError(m); };

function text(value, field, max, { optional = false } = {}) {
  if (value == null || value === '') return optional ? '' : fail(`${field} eksik`);
  if (typeof value !== 'string') fail(`${field} metin olmalı`);
  const t = value.trim();
  if (!t && !optional) fail(`${field} boş`);
  return t.slice(0, max);
}

function number(value, field, min, max, fallback) {
  if (value == null && fallback !== undefined) return fallback;
  if (typeof value !== 'number' || !Number.isFinite(value)) fail(`${field} sayı olmalı`);
  if (value < min || value > max) fail(`${field} ${min}–${max} aralığında olmalı`);
  return value;
}

function list(value, field, min, max) {
  if (!Array.isArray(value)) fail(`${field} liste olmalı`);
  if (value.length < min || value.length > max) fail(`${field} ${min}–${max} öğe içermeli`);
  return value;
}

export function localDateTime(value, field) {
  if (typeof value !== 'string') fail(`${field} eksik`);
  const m = value.match(/^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)(?::\d\d)?$/);
  if (!m) fail(`${field} YYYY-AA-GGTSS:DD biçiminde olmalı`);
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  const probe = new Date(Date.UTC(y, mo - 1, d, h, mi));
  // 31 Şubat gibi tarihler Date tarafından sessizce kaydırılır; burada yakalanır.
  if (probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d || h > 23 || mi > 59) {
    fail(`${field} geçerli bir tarih değil`);
  }
  return value.slice(0, 16);
}

function safeUrl(value) {
  let url;
  try { url = new URL(value); } catch { fail('Bağlantı adresi geçersiz'); }
  if (!['http:', 'https:'].includes(url.protocol)) fail('Yalnızca http(s) bağlantıları kabul edilir');
  return url.href;
}

const FIELDS = {
  note: (r) => ({ text: text(r.text, 'text', 2000) }),
  todo: (r) => ({
    items: list(r.items, 'items', 0, 50).map((i) => ({
      text: text(i?.text, 'items.text', 200),
      done: i.done === true,
    })),
  }),
  countdown: (r) => {
    const out = {
      target: localDateTime(r.target, 'target'),
      showProgress: r.showProgress === true,
    };
    if (r.start) out.start = localDateTime(r.start, 'start');
    return out;
  },
  clock: (r) => {
    const timezone = text(r.timezone, 'timezone', 60);
    try { new Intl.DateTimeFormat('tr', { timeZone: timezone }); } catch { fail('timezone tanınmıyor'); }
    return { timezone };
  },
  weather: (r) => ({
    city: text(r.city, 'city', 80),
    days: Math.round(number(r.days, 'days', 1, 5, 3)),
  }),
  chart: (r) => {
    const labels = list(r.labels, 'labels', 2, 24).map((l) => text(String(l), 'labels', 24));
    const values = list(r.values, 'values', 2, 24).map((v) => number(v, 'values', -1e12, 1e12));
    if (labels.length !== values.length) fail('labels ve values aynı uzunlukta olmalı');
    return {
      chartKind: r.chartKind === 'line' ? 'line' : 'bar',
      labels,
      values,
      unit: text(r.unit, 'unit', 12, { optional: true }),
    };
  },
  link: (r) => ({
    links: list(r.links, 'links', 1, 20).map((l) => ({
      label: text(l?.label, 'links.label', 80),
      url: safeUrl(l?.url),
    })),
  }),
  counter: (r) => ({
    value: number(r.value, 'value', -1e9, 1e9, 0),
    goal: number(r.goal, 'goal', 0, 1e9, 0), // 0 = hedef yok
    step: number(r.step, 'step', 0.01, 1e6, 1),
    unit: text(r.unit, 'unit', 20, { optional: true }),
  }),
  timer: (r) => ({
    minutes: number(r.minutes, 'minutes', 1, 600),
    breakMinutes: number(r.breakMinutes, 'breakMinutes', 0, 120, 0), // 0 = mola yok
  }),
};

// Boyut bir yerleşim ipucudur: sınır dışıysa reddetmek yerine sınıra çekilir.
function size(value, [def, min], max) {
  const n = Number.isFinite(value) ? Math.round(value) : def;
  return Math.min(max, Math.max(min, n));
}

/** Ham tanımı doğrular, bilinmeyen alanları atar ve hep aynı alan sırasıyla döndürür. */
export function normalizeSpec(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail('Kutu tanımı yok');
  if (!Object.hasOwn(CATALOG, raw.type)) fail(`Bilinmeyen kutu türü: ${raw.type}`);
  const limits = CATALOG[raw.type];
  return {
    type: raw.type,
    title: text(raw.title, 'title', 60),
    color: COLORS.includes(raw.color) ? raw.color : 'sari',
    w: size(raw.w, limits.w, MAX_W),
    h: size(raw.h, limits.h, MAX_H),
    ...FIELDS[raw.type](raw),
  };
}

/** LLM kararını doğrular. ids: tuvalde var olan kutuların kimlikleri. */
export function normalizeDecision(raw, ids = []) {
  if (!raw || typeof raw !== 'object') fail('Karar nesnesi yok');
  if (!ACTIONS.includes(raw.action)) fail(`Bilinmeyen eylem: ${raw.action}`);
  const message = text(raw.message, 'message', 300, { optional: true });
  if (raw.action === 'reject') return { action: 'reject', message };
  if (raw.action === 'create') return { action: 'create', message, widget: normalizeSpec(raw.widget) };
  if (!ids.includes(raw.targetId)) fail('Hedef kutu tuvalde yok');
  if (raw.action === 'delete') return { action: 'delete', message, targetId: raw.targetId };
  return { action: 'update', message, targetId: raw.targetId, widget: normalizeSpec(raw.widget) };
}

const str = (description) => ({ type: 'string', description });
const num = (description) => ({ type: 'number', description });

/** Gemini'ye yapılandırılmış çıktı için verilen JSON şeması. */
export const DECISION_SCHEMA = {
  type: 'object',
  properties: {
    action: { type: 'string', enum: ACTIONS },
    targetId: str('update ve delete için mevcut kutunun id değeri'),
    message: str('Kullanıcıya tek kısa Türkçe cümle'),
    widget: {
      type: 'object',
      description: 'create ve update için kutunun TAM tanımı',
      properties: {
        type: { type: 'string', enum: TYPES },
        title: str('En çok 4 kelimelik Türkçe başlık'),
        color: { type: 'string', enum: COLORS },
        w: { type: 'integer', minimum: 2, maximum: MAX_W, description: 'Genişlik (12 sütun üzerinden)' },
        h: { type: 'integer', minimum: 2, maximum: MAX_H, description: 'Yükseklik (satır)' },
        text: str('note: içerik'),
        items: {
          type: 'array',
          description: 'todo: maddeler',
          items: {
            type: 'object',
            properties: { text: { type: 'string' }, done: { type: 'boolean' } },
            required: ['text', 'done'],
          },
        },
        target: str('countdown: hedef, yerel saat, YYYY-MM-DDTHH:MM'),
        showProgress: { type: 'boolean', description: 'countdown: ilerleme çubuğu' },
        timezone: str('clock: IANA saat dilimi, ör. Asia/Tokyo'),
        city: str('weather: şehir adı'),
        days: { type: 'integer', minimum: 1, maximum: 5, description: 'weather: gün sayısı' },
        chartKind: { type: 'string', enum: ['bar', 'line'] },
        labels: { type: 'array', items: { type: 'string' }, description: 'chart: etiketler' },
        values: { type: 'array', items: { type: 'number' }, description: 'chart: değerler' },
        unit: str('chart ve counter: birim'),
        links: {
          type: 'array',
          description: 'link: bağlantılar',
          items: {
            type: 'object',
            properties: { label: { type: 'string' }, url: { type: 'string' } },
            required: ['label', 'url'],
          },
        },
        value: num('counter: şu anki değer'),
        goal: num('counter: hedef; yoksa 0'),
        step: num('counter: her dokunuşta artış'),
        minutes: num('timer: çalışma dakikası'),
        breakMinutes: num('timer: mola dakikası; yoksa 0'),
      },
      required: ['type', 'title', 'color', 'w', 'h'],
    },
  },
  required: ['action', 'message'],
};
