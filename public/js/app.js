import { ask, ERROR_TEXT } from './ai.js';
import { CATALOG } from './shared/spec.js';
import * as store from './store.js';
import { h, renderBody } from './widgets.js';

const $ = (id) => document.getElementById(id);
const FULL = 12;

let user = null;
let grid = null;
let boxes = new Map(); // id -> { id, spec, state, el, tick }
let pending = null;    // { kind, id, layout, prevSpec, prevState } onay bekleyen karar
let focusId = '';
let busy = false;
let registering = false; // giriş kartı kayıt ekranını mı gösteriyor
let session = 0;       // çıkış yapılınca yoldaki yanıtı geçersiz kılar

/* ---------- Tuval ---------- */

const layoutNow = () => new Map(grid.save(false).map((n) => [n.id, { x: n.x, y: n.y, w: n.w ?? 1, h: n.h ?? 1 }]));

function persist() {
  // Onaylanmamış önizleme kayda girmez: "Hayır" denirse hiç var olmamış sayılır.
  const layout = pending ? pending.layout : layoutNow();
  const out = [...boxes.values()]
    .filter((b) => !(pending?.kind === 'create' && b.id === pending.id))
    .map((b) => {
      const draft = pending?.kind === 'update' && b.id === pending.id;
      return { id: b.id, ...layout.get(b.id), spec: draft ? pending.prevSpec : b.spec, state: draft ? pending.prevState : b.state };
    });
  try {
    store.saveBoard(user, out);
  } catch {
    say('Tarayıcı deposu dolu, son değişiklik kaydedilemedi.', { error: true });
  }
}

function draw(box) {
  const card = box.el.querySelector('.card');
  card.dataset.color = box.spec.color;
  card.querySelector('h3').textContent = box.spec.title;
  const api = {
    patch(fields) { box.spec = { ...box.spec, ...fields }; draw(box); persist(); },
    setState(state) { box.state = state; draw(box); persist(); },
    redraw: () => draw(box),
    body: () => box.el.querySelector('.card-body'),
  };
  box.tick = renderBody(api.body(), box, api);
  box.tick?.();
}

function addBox({ id, spec, state = {}, x, y, w = spec.w, h: height = spec.h }) {
  const limits = CATALOG[spec.type];
  const placed = Number.isInteger(x) && Number.isInteger(y);
  const el = grid.addWidget({ id, w, h: height, minW: limits.w[1], minH: limits.h[1], ...(placed ? { x, y } : { autoPosition: true }) });
  const edit = h('button', { type: 'button', textContent: 'İyileştir', title: 'Bu kutuyu yeni bir istekle değiştir' });
  const remove = h('button', { type: 'button', textContent: 'Sil' });
  edit.onclick = () => setFocus(id);
  remove.onclick = () => removeWithUndo(id);
  el.querySelector('.grid-stack-item-content').replaceChildren(
    h('article', { className: 'card' },
      h('div', { className: 'card-head' }, h('h3'), edit, remove),
      h('div', { className: 'card-body' })));
  el.tabIndex = 0;
  el.onkeydown = (e) => moveWithKeys(e, el);
  const box = { id, spec, state, el, tick: null };
  boxes.set(id, box);
  draw(box);
  return box;
}

function moveWithKeys(e, el) {
  const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (!step || e.target !== el || pending) return;
  e.preventDefault();
  const n = el.gridstackNode;
  if (e.shiftKey) grid.update(el, { w: Math.max(n.minW, n.w + step[0]), h: Math.max(n.minH, n.h + step[1]) });
  else grid.update(el, { x: Math.max(0, n.x + step[0]), y: Math.max(0, n.y + step[1]) });
  persist();
}

function dropBox(id) {
  const box = boxes.get(id);
  boxes.delete(id);
  grid.removeWidget(box.el);
}

function restoreLayout(layout) {
  grid.batchUpdate();
  for (const [id, pos] of layout) if (boxes.has(id)) grid.update(boxes.get(id).el, pos);
  grid.batchUpdate(false);
}

function removeWithUndo(id) {
  if (pending) return;
  const { spec, state } = boxes.get(id);
  const layout = layoutNow();
  if (focusId === id) setFocus('');
  dropBox(id);
  persist();
  say(`“${spec.title}” silindi.`, {
    actions: [['Geri al', () => {
      addBox({ id, spec, state, ...layout.get(id) });
      persist();
      say('');
    }]],
  });
}

/* ---------- Mesaj ve odak ---------- */

function say(text, { error = false, actions = [] } = {}) {
  $('status').hidden = !text;
  $('status').classList.toggle('error', error);
  $('status-text').textContent = text;
  $('status-actions').replaceChildren(...actions.map(([label, run], i) => {
    const b = h('button', { type: 'button', className: i ? 'quiet' : 'primary', textContent: label });
    b.onclick = run;
    return b;
  }));
}

function setFocus(id) {
  boxes.get(focusId)?.el.classList.remove('focused');
  focusId = id;
  const box = boxes.get(id);
  box?.el.classList.add('focused');
  $('focus-chip').hidden = !box;
  if (box) {
    $('focus-chip').textContent = `${box.spec.title} ×`;
    $('focus-chip').ariaLabel = `${box.spec.title} kutusunu değiştirmekten vazgeç`;
  }
  updatePlaceholder();
  if (box) $('intent').focus();
}

function updatePlaceholder() {
  $('intent').placeholder = pending ? 'Evet, hayır ya da neyi değiştireyim?'
    : focusId ? 'Bu kutuda ne değişsin?'
    : boxes.size ? 'Yeni bir kutu ya da değişiklik iste'
    : 'Ne görmek istersin? Örneğin: yılbaşına geri sayım';
}

/* ---------- Önizleme ve onay ---------- */

const localNow = () => {
  const d = new Date();
  return new Date(d - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

function withStart(spec, old) {
  if (spec.type !== 'countdown') return spec;
  return { ...spec, start: (old?.type === 'countdown' && old.start) || localNow() };
}

function preview(decision) {
  // Önizleme üzerinde iyileştirme: aynı bekleyen karar güncellenir, "Hayır" yine en başa döner.
  if (pending && decision.action === 'update') {
    const box = boxes.get(pending.id);
    box.spec = withStart(decision.widget, box.spec);
    grid.update(box.el, { w: box.spec.w, h: box.spec.h });
    draw(box);
    return askApproval(decision.message);
  }
  if (pending) return decidePending(false);

  const layout = layoutNow();
  if (decision.action === 'create') {
    const id = crypto.randomUUID().slice(0, 8);
    pending = { kind: 'create', id, layout };
    addBox({ id, spec: withStart(decision.widget) });
  } else {
    const box = boxes.get(decision.targetId);
    pending = { kind: decision.action, id: box.id, layout, prevSpec: box.spec, prevState: box.state };
    if (decision.action === 'update') {
      const { type, w, h: height } = decision.widget;
      const old = box.spec;
      box.spec = withStart(decision.widget, old);
      if (type !== old.type || type === 'timer') box.state = {};
      const limits = CATALOG[type];
      grid.update(box.el, { w, h: height, minW: limits.w[1], minH: limits.h[1] });
      draw(box);
    }
  }
  const { el } = boxes.get(pending.id);
  el.classList.add('pending');
  el.classList.toggle('removing', pending.kind === 'delete');
  grid.disable(); // karar verilene kadar yerleşim sabit
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  setFocus('');
  askApproval(decision.message);
}

function askApproval(message) {
  const [question, yes] = pending.kind === 'delete' ? ['Sileyim mi?', 'Evet, sil'] : ['Saklayayım mı?', 'Evet, sakla'];
  say(`${message} ${question}`.trim(), {
    actions: [[yes, () => decidePending(true)], ['Hayır', () => decidePending(false)]],
  });
  updatePlaceholder();
}

function decidePending(yes) {
  if (!pending || busy) return;
  const p = pending;
  pending = null;
  const box = boxes.get(p.id);
  box.el.classList.remove('pending', 'removing');
  grid.enable();
  if (p.kind === 'delete' ? yes : p.kind === 'create' && !yes) {
    dropBox(p.id);
  } else if (p.kind === 'update' && !yes) {
    box.spec = p.prevSpec;
    box.state = p.prevState;
    const limits = CATALOG[box.spec.type];
    grid.update(box.el, { minW: limits.w[1], minH: limits.h[1] });
    draw(box);
  }
  if (!yes) restoreLayout(p.layout);
  persist();
  say('');
  updatePlaceholder();
  $('intent').focus();
}

/* ---------- Niyet ---------- */

function setBusy(on) {
  busy = on;
  $('send').disabled = on;
  $('send').textContent = on ? 'Düşünüyor' : 'Gönder';
}

async function submitIntent(intent) {
  if (busy || !intent) return;
  if (pending) {
    const word = intent.toLocaleLowerCase('tr').replace(/[.!, ]+$/, '');
    if (['evet', 'evet sakla', 'evet, sakla', 'sakla', 'tamam', 'olur'].includes(word)) { $('intent').value = ''; return decidePending(true); }
    if (['hayır', 'yok', 'istemiyorum', 'vazgeç'].includes(word)) { $('intent').value = ''; return decidePending(false); }
  }
  const mine = session;
  setBusy(true);
  say('');
  try {
    const layout = layoutNow();
    const now = new Date();
    const decision = await ask({
      intent,
      now: localNow(),
      weekday: now.toLocaleDateString('tr-TR', { weekday: 'long' }),
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      focusId: pending?.id ?? focusId,
      boxes: [...boxes.values()].map((b) => ({ id: b.id, ...b.spec, w: layout.get(b.id).w, h: layout.get(b.id).h })),
    }, store.getApiKey(user));
    if (mine !== session) return;
    setBusy(false);
    if (pending && (decision.action === 'create' || decision.action === 'reject'
      || (decision.targetId && decision.targetId !== pending.id))) {
      // Bekleyen kutu varken başka bir şey istendi: önce bekleyen karara cevap gerekir.
      return askApproval(decision.action === 'reject' ? decision.message : 'Önce bu kutuya karar verelim.');
    }
    if (decision.action === 'reject') {
      return say(decision.message || 'Bunu bir kutuya dönüştüremedim. Biraz daha açık yazar mısın?');
    }
    $('intent').value = '';
    preview(decision);
  } catch (e) {
    if (mine !== session) return;
    setBusy(false);
    if (!e.code) console.error(e);
    const keyProblem = e.code === 'no_key' || e.code === 'bad_key';
    const actions = [keyProblem ? ['Anahtar ekle', openSettings] : ['Tekrar dene', () => submitIntent(intent)]];
    if (pending) actions.push(['Önizlemeye dön', () => askApproval('')]);
    say(ERROR_TEXT[e.code] ?? 'Beklenmeyen bir sorun oldu. Tekrar dene.', { error: true, actions });
  }
}

function setupVoice() {
  const Recognition = window.SpeechRecognition ?? window.webkitSpeechRecognition;
  if (!Recognition) return;
  const mic = $('mic');
  mic.hidden = false;
  let rec = null;
  mic.onclick = () => {
    if (rec) return rec.stop();
    rec = new Recognition();
    rec.lang = 'tr-TR';
    rec.interimResults = true;
    let final = '';
    rec.onresult = (e) => {
      const said = [...e.results].map((r) => r[0].transcript).join('');
      $('intent').value = said;
      if (e.results[e.results.length - 1].isFinal) final = said.trim();
    };
    rec.onerror = (e) => {
      if (e.error === 'not-allowed') say('Mikrofona izin verilmedi. Tarayıcı ayarlarından izin ver ya da yaz.', { error: true });
    };
    rec.onend = () => {
      rec = null;
      mic.ariaPressed = 'false';
      mic.textContent = 'Konuş';
      if (final && user) submitIntent(final);
    };
    mic.ariaPressed = 'true';
    mic.textContent = 'Dinliyor';
    rec.start();
  };
}

/* ---------- Oturum ve ayarlar ---------- */

function openSettings() {
  $('api-key').value = store.getApiKey(user);
  $('settings').returnValue = '';
  $('settings').showModal();
}

function openApp(name) {
  user = name;
  session += 1;
  boxes = new Map();
  pending = null;
  focusId = '';
  $('login').hidden = true;
  $('app').hidden = false;
  $('who').textContent = name;
  $('intent').value = '';
  setBusy(false);
  say('');
  grid = window.GridStack.init({
    column: FULL,
    cellHeight: 72,
    margin: 5,
    float: true,
    handle: '.card-head',
    resizable: { handles: 'e,se,s,sw,w' },
    alwaysShowResizeHandle: 'mobile',
    columnOpts: { breakpointForWindow: true, breakpoints: [{ w: 700, c: 1 }] },
  }, document.querySelector('.grid-stack'));
  // Önce 12 sütunda yerleştir ki dar ekranda açılsa bile masaüstü düzeni bozulmasın.
  store.loadBoard(name).sort((a, b) => a.y - b.y || a.x - b.x).forEach(addBox);
  grid.on('dragstop resizestop', persist);
  setFocus('');
  $('intent').focus();
}

function closeApp() {
  session += 1;
  store.logout();
  user = null;
  boxes = new Map();
  pending = null;
  grid.destroy(false);
  document.querySelector('.grid-stack').replaceWith(h('div', { className: 'grid-stack' }));
  grid = null;
  $('app').hidden = true;
  $('login').hidden = false;
}

function setRegister(on) {
  registering = on;
  const form = $('login-form');
  $('login-title').textContent = on ? 'Hesap oluştur' : 'Tuval';
  $('login-lead').textContent = on ? 'Bir kullanıcı adı ve parola belirle.' : 'Bomboş başlar, sen söyledikçe şekillenir.';
  $('login-submit').textContent = on ? 'Hesabı oluştur' : 'Giriş yap';
  $('login-switch').textContent = on ? 'Zaten hesabım var' : 'Yeni hesap oluştur';
  $('repeat-field').hidden = !on;
  form.repeat.disabled = !on;
  form.repeat.required = on;
  form.repeat.value = '';
  form.password.autocomplete = on ? 'new-password' : 'current-password';
  $('login-error').textContent = '';
}

$('login-switch').onclick = () => {
  setRegister(!registering);
  $('login-form').username.focus();
};
$('login-form').onsubmit = async (e) => {
  e.preventDefault();
  const form = e.target;
  const isNew = registering;
  $('login-error').textContent = '';
  try {
    if (isNew && form.password.value !== form.repeat.value) throw new Error('Parolalar aynı değil.');
    const name = await (isNew ? store.register : store.login)(form.username.value, form.password.value);
    form.reset();
    setRegister(false);
    openApp(name);
    if (isNew) say(`Hesabın oluşturuldu, hoş geldin ${name}. İlk kutunu istemek için aşağıya yaz.`);
  } catch (err) {
    $('login-error').textContent = err.message;
  }
};
$('logout').onclick = closeApp;
$('open-settings').onclick = openSettings;
$('settings').onclose = () => {
  if ($('settings').returnValue !== 'save') return;
  store.setApiKey(user, $('api-key').value.trim());
  say($('api-key').value.trim() ? 'Anahtar bu tarayıcıya kaydedildi.' : 'Kendi anahtarın kaldırıldı.');
};
$('focus-chip').onclick = () => setFocus('');
$('command').onsubmit = (e) => { e.preventDefault(); submitIntent($('intent').value.trim()); };
setInterval(() => boxes.forEach((b) => b.tick?.()), 1000);
setupVoice();

const existing = store.currentUser();
if (existing) openApp(existing);
else $('login').hidden = false;
