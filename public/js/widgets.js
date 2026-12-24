// Hazır bileşenler. LLM'den gelen metin yalnızca textContent ile yazılır, HTML olarak hiç yorumlanmaz.

export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  const { style, ...rest } = props;
  Object.assign(el, rest);
  if (style) Object.assign(el.style, style);
  el.append(...children);
  return el;
}

const fmt = (n) => n.toLocaleString('tr-TR', { maximumFractionDigits: 2 });
const pad = (n) => String(n).padStart(2, '0');
const pct = (n) => `${n}%`;

function note(el, { spec }) {
  el.append(h('p', { className: 'w-note', textContent: spec.text }));
}

function todo(el, { spec }, api) {
  const ul = h('ul');
  spec.items.forEach((item, i) => {
    const box = h('input', { type: 'checkbox', checked: item.done });
    box.onchange = () => api.patch({ items: spec.items.map((x, j) => (j === i ? { ...x, done: box.checked } : x)) });
    ul.append(h('li', {}, h('label', {}, box, h('span', { className: item.done ? 'done' : '', textContent: item.text }))));
  });
  const input = h('input', { placeholder: 'Madde ekle', maxLength: 200, ariaLabel: 'Madde ekle' });
  const form = h('form', {}, input);
  form.onsubmit = (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text || spec.items.length >= 50) return;
    api.patch({ items: [...spec.items, { text, done: false }] });
    api.body()?.querySelector('form input')?.focus();
  };
  el.append(h('div', { className: 'w-todo' }, ul, form));
}

function countdown(el, { spec }) {
  const target = new Date(spec.target).getTime();
  const start = new Date(spec.start ?? spec.target).getTime();
  const big = h('div', { className: 'big' });
  const hms = h('div', { className: 'hms' });
  const bar = h('i');
  const share = h('div', { className: 'soft' });
  const when = new Date(target).toLocaleString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const wrap = h('div', { className: 'fill w-countdown' }, big, hms, h('div', { className: 'soft', textContent: when }));
  if (spec.showProgress) wrap.append(h('div', { className: 'bar' }, bar), share);
  el.append(wrap);
  return () => {
    const left = Math.max(0, Math.ceil((target - Date.now()) / 1000));
    const days = Math.floor(left / 86400);
    const clock = `${pad(Math.floor(left / 3600) % 24)}:${pad(Math.floor(left / 60) % 60)}:${pad(left % 60)}`;
    if (!left) big.textContent = 'Süre doldu';
    else if (days) big.replaceChildren(String(days), h('small', { textContent: 'gün' }));
    else big.textContent = clock;
    hms.textContent = days ? clock : '';
    const done = target > start ? Math.min(100, Math.max(0, ((Date.now() - start) / (target - start)) * 100)) : 100;
    bar.style.width = pct(done);
    share.textContent = `Sürenin %${Math.floor(done)} kadarı geçti`;
  };
}

function clock(el, { spec }) {
  const big = h('div', { className: 'big' });
  const day = h('div', { className: 'soft' });
  el.append(h('div', { className: 'fill' }, big, day));
  const o = { timeZone: spec.timezone };
  return () => {
    const now = new Date();
    big.textContent = now.toLocaleTimeString('tr-TR', { ...o, hour: '2-digit', minute: '2-digit' });
    day.textContent = now.toLocaleDateString('tr-TR', { ...o, weekday: 'long', day: 'numeric', month: 'long' });
  };
}

const SKY = [[0, 'Açık'], [2, 'Parçalı bulutlu'], [3, 'Kapalı'], [48, 'Sisli'], [57, 'Çisenti'], [67, 'Yağmurlu'], [77, 'Karlı'], [82, 'Sağanak'], [86, 'Kar sağanağı'], [99, 'Fırtına']];
const sky = (code) => SKY.find(([max]) => code <= max)?.[1] ?? '';
const weatherCache = new Map();

async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function fetchWeather(city) {
  const key = city.toLocaleLowerCase('tr');
  const hit = weatherCache.get(key);
  if (hit && Date.now() - hit.at < 600_000) return hit.promise;
  const promise = (async () => {
    const geo = await getJson(`https://geocoding-api.open-meteo.com/v1/search?count=1&language=tr&name=${encodeURIComponent(city)}`);
    const place = geo.results?.[0];
    if (!place) throw new Error('not_found');
    const data = await getJson(`https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=5`);
    return { place, data };
  })();
  weatherCache.set(key, { at: Date.now(), promise });
  promise.catch(() => weatherCache.delete(key));
  return promise;
}

function weather(el, { spec }, api) {
  const wrap = h('div', { className: 'fill w-weather' }, h('p', { className: 'soft', textContent: 'Hava durumu alınıyor' }));
  el.append(wrap);
  fetchWeather(spec.city).then(({ place, data }) => {
    const { current, daily } = data;
    const days = daily.time.slice(0, spec.days).map((d, i) => h('div', {},
      h('b', { textContent: i ? new Date(`${d}T12:00`).toLocaleDateString('tr-TR', { weekday: 'short' }) : 'Bugün' }),
      `${Math.round(daily.temperature_2m_max[i])}° / ${Math.round(daily.temperature_2m_min[i])}°`));
    wrap.replaceChildren(
      h('div', { className: 'now' },
        h('div', { className: 'big', textContent: `${Math.round(current.temperature_2m)}°` }),
        h('div', {}, h('div', { textContent: sky(current.weather_code) }), h('div', { className: 'soft', textContent: place.name }))),
      h('div', { className: 'days' }, ...days));
  }).catch((e) => {
    const retry = h('button', { type: 'button', textContent: 'Tekrar dene' });
    retry.onclick = () => api.redraw();
    wrap.replaceChildren(
      h('p', { textContent: e.message === 'not_found' ? `“${spec.city}” bulunamadı.` : 'Hava durumu alınamadı.' }),
      h('div', { className: 'row' }, retry));
  });
}

function chart(el, { spec }) {
  const { labels, values, unit, chartKind } = spec;
  const top = Math.max(0, ...values);
  const span = top - Math.min(0, ...values) || 1;
  const y = (v) => ((top - v) / span) * 100;
  const x = (i) => ((i + 0.5) / values.length) * 100;
  const plot = h('div', { className: 'plot', role: 'img', ariaLabel: labels.map((l, i) => `${l}: ${fmt(values[i])} ${unit}`).join(', ') });
  plot.append(h('div', { className: 'zero', style: { top: pct(y(0)) } }));
  if (chartKind === 'line') {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 100 100');
    svg.setAttribute('preserveAspectRatio', 'none');
    const line = document.createElementNS(NS, 'polyline');
    line.setAttribute('points', values.map((v, i) => `${x(i)},${y(v)}`).join(' '));
    line.setAttribute('fill', 'none');
    line.setAttribute('stroke', 'var(--tone)');
    line.setAttribute('stroke-width', '3');
    line.setAttribute('stroke-linejoin', 'round');
    line.setAttribute('vector-effect', 'non-scaling-stroke');
    svg.append(line);
    plot.append(svg);
  } else {
    const width = (100 / values.length) * 0.66;
    values.forEach((v, i) => plot.append(h('div', {
      className: 'col',
      style: { left: pct(x(i) - width / 2), width: pct(width), top: pct(Math.min(y(v), y(0))), height: pct(Math.abs(y(v) - y(0))) },
    })));
  }
  if (values.length <= 12) {
    values.forEach((v, i) => plot.append(h('span', { className: 'val', textContent: fmt(v), style: { left: pct(x(i)), top: pct(Math.min(y(v), y(0))) } })));
  }
  const wrap = h('div', { className: 'w-chart' });
  if (unit) wrap.append(h('div', { className: 'soft', textContent: `Birim: ${unit}` }));
  wrap.append(plot, h('div', { className: 'xs' }, ...labels.map((l) => h('span', { textContent: l, title: l }))));
  el.append(wrap);
}

function link(el, { spec }) {
  el.append(h('div', { className: 'w-link' }, ...spec.links.map((l) => h('a', {
    href: l.url, target: '_blank', rel: 'noopener noreferrer', textContent: l.label, title: l.url,
  }))));
}

function counter(el, { spec }, api) {
  const { value, goal, step, unit } = spec;
  const move = (sign) => () => api.patch({ value: Math.round((value + sign * step) * 100) / 100 });
  const minus = h('button', { type: 'button', textContent: `−${fmt(step)}`, ariaLabel: 'Azalt' });
  const plus = h('button', { type: 'button', textContent: `+${fmt(step)}`, ariaLabel: 'Artır' });
  minus.onclick = move(-1);
  plus.onclick = move(1);
  const label = goal ? `/ ${fmt(goal)} ${unit}` : unit;
  const wrap = h('div', { className: 'fill w-counter' }, h('div', { className: 'big' }, fmt(value), h('small', { textContent: label })));
  if (goal) {
    const share = Math.min(100, Math.max(0, (value / goal) * 100));
    wrap.append(h('div', { className: 'bar' }, h('i', { style: { width: pct(share) } })));
  }
  wrap.append(h('div', { className: 'row' }, minus, plus));
  el.append(wrap);
}

function timer(el, box, api) {
  const { spec } = box;
  const lengthOf = (phase) => (phase === 'break' ? spec.breakMinutes : spec.minutes) * 60;
  const s = { phase: 'work', left: lengthOf('work'), endsAt: null, ...box.state };
  const big = h('div', { className: 'big' });
  const phase = h('div', { className: 'soft' });
  const toggle = h('button', { type: 'button', textContent: s.endsAt ? 'Duraklat' : 'Başlat' });
  const reset = h('button', { type: 'button', textContent: 'Sıfırla' });
  const leftNow = () => (s.endsAt ? Math.max(0, Math.ceil((s.endsAt - Date.now()) / 1000)) : s.left);
  toggle.onclick = () => api.setState(s.endsAt
    ? { ...s, left: leftNow(), endsAt: null }
    : { ...s, endsAt: Date.now() + s.left * 1000 });
  reset.onclick = () => api.setState({});
  el.append(h('div', { className: 'fill w-timer' }, big, phase, h('div', { className: 'row' }, toggle, reset)));
  return () => {
    const left = leftNow();
    if (s.endsAt && !left) {
      const next = s.phase === 'work' && spec.breakMinutes ? 'break' : 'work';
      api.setState({ phase: next, left: lengthOf(next), endsAt: null });
      return;
    }
    big.textContent = `${pad(Math.floor(left / 60))}:${pad(left % 60)}`;
    phase.textContent = s.phase === 'break' ? 'Mola' : 'Çalışma';
  };
}

const RENDER = { note, todo, countdown, clock, weather, chart, link, counter, timer };

/** Kutunun içini çizer; varsa her saniye çağrılacak güncelleme fonksiyonunu döndürür. */
export function renderBody(el, box, api) {
  el.replaceChildren();
  return RENDER[box.spec.type](el, box, api) ?? null;
}
