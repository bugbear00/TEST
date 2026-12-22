import { readMeta, shrink, toBase64 } from './photo.js';

const $ = (sel) => document.querySelector(sel);
const state = { species: [], sightings: [], loadedAt: 0, mode: 'number', queue: [], here: null };

/** 모든 글자는 textContent로 넣어 Notion 내용이 HTML로 해석되지 않게 한다. */
function h(tag, props = {}, ...children) {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children.filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

async function api(path, method = 'GET', body) {
  let res;
  try {
    res = await fetch(`/api/${path}`, {
      method,
      ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    });
  } catch {
    throw new Error('인터넷 연결을 확인해 주세요.');
  }
  const data = await res.json().catch(() => ({ error: '서버에서 문제가 생겼어요.' }));
  if (res.status === 401 && path !== 'login') showLogin();
  if (!res.ok) throw new Error(data.error);
  return data;
}

function showLogin() {
  $('#login').hidden = false;
  $('#app').hidden = $('#tabs').hidden = true;
  $('#summary').textContent = '';
}

$('#login').addEventListener('submit', async (e) => {
  e.preventDefault();
  const button = $('#login button');
  button.disabled = true;
  $('#login .error').textContent = '';
  try {
    await api('login', 'POST', { password: $('#password').value });
    $('#password').value = '';
    await load();
  } catch (err) {
    $('#login .error').textContent = err.message;
  } finally {
    button.disabled = false;
  }
});

async function load() {
  const data = await api('data');
  Object.assign(state, data, { loadedAt: Date.now() });
  $('#login').hidden = true;
  $('#app').hidden = $('#tabs').hidden = false;
  render();
}

// ── 공통 표시 ─────────────────────────────────────────────

const day = (iso) => (iso ? new Date(iso).toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' }) : '');
const shotsOf = (sp) => state.sightings.filter((s) => s.species.includes(sp.id));
const speciesOf = (s) => state.species.filter((sp) => s.species.includes(sp.id));
const image = (src, alt) => (src ? h('img', { className: 'photo', src, alt, loading: 'lazy' }) : h('span', { className: 'photo' }));
const whereWhen = (s) => [day(s.takenAt), s.place, s.finder].filter(Boolean).join(' · ');

function mapLink(s) {
  if (s.lat === null || s.lng === null) return null;
  return h('a', {
    href: `https://www.google.com/maps/search/?api=1&query=${s.lat},${s.lng}`,
    target: '_blank', rel: 'noopener noreferrer', textContent: '지도에서 보기',
  });
}

function render() {
  const found = state.species.length;
  const waiting = state.sightings.filter((s) => ['식별 대기', '사용자 선택'].includes(s.status)).length;
  $('#summary').textContent = `${found}종 발견${waiting ? ` · ${waiting}장 조사 중` : ''}`;
  const fill = (id, values) => $(id).replaceChildren(...[...new Set(values.filter(Boolean))].slice(0, 20).map((value) => h('option', { value })));
  fill('#finders', state.sightings.map((s) => s.finder));
  fill('#places', state.sightings.map((s) => s.place));
  renderDex();
  renderLog();
  route();
}

function route() {
  const tab = ['add', 'dex', 'log'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'add';
  for (const name of ['add', 'dex', 'log']) $(`#view-${name}`).hidden = name !== tab;
  for (const a of document.querySelectorAll('#tabs a')) {
    if (a.hash === `#${tab}`) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
}
addEventListener('hashchange', () => { route(); scrollTo(0, 0); });

// ── 도감 ──────────────────────────────────────────────────

function card(sp) {
  const shots = shotsOf(sp);
  const el = h('button', { className: 'card', type: 'button' },
    image(shots[0]?.photo, ''),
    h('span', { className: 'no', textContent: `No.${sp.no}` }),
    h('span', { className: 'name', textContent: sp.name }),
    h('span', { className: 'count', textContent: `${shots.length}번 만났어요` }));
  el.addEventListener('click', () => showDetail(sp));
  return el;
}

const grid = (list) => h('div', { className: 'grid' }, ...list.map(card));

function groupBy(list, key) {
  const groups = new Map();
  for (const sp of list) {
    const name = sp[key] || '분류 미정';
    groups.set(name, [...(groups.get(name) ?? []), sp]);
  }
  return [...groups].sort(([a], [b]) => a.localeCompare(b, 'ko'));
}

const tree = (list, [key, ...rest]) => (key
  ? groupBy(list, key).map(([name, items]) => h('details', { open: key === 'class' },
    h('summary', { textContent: `${name} (${items.length}종)` }), ...tree(items, rest)))
  : [grid(list)]);

function renderDex() {
  for (const b of document.querySelectorAll('.switch button')) b.setAttribute('aria-pressed', b.dataset.mode === state.mode);
  if (!state.species.length) {
    $('#dex').replaceChildren(h('p', { className: 'note', textContent: '아직 발견한 동물이 없어요. 첫 사진을 올려 보세요.' }));
    return;
  }
  $('#dex').replaceChildren(...(state.mode === 'tree' ? tree(state.species, ['class', 'order', 'family']) : [grid(state.species)]));
}
$('.switch').addEventListener('click', (e) => {
  if (!e.target.dataset.mode) return;
  state.mode = e.target.dataset.mode;
  renderDex();
});

const RANKS = [['계', 'kingdom'], ['문', 'phylum'], ['강', 'class'], ['목', 'order'], ['과', 'family'], ['속', 'genus']];

function showDetail(sp) {
  const check = h('p', { className: 'note', textContent: sp.verified ? 'GBIF 생물 분류 자료와 일치해요.' : 'GBIF 자료와 비교하는 중…' });
  const shots = shotsOf(sp).map((s) => h('figure', {}, image(s.photo, `${sp.name} 사진 #${s.no}`),
    h('figcaption', {}, `#${s.no} ${whereWhen(s)} `, mapLink(s))));
  $('#detail-body').replaceChildren(
    h('p', { className: 'meta', textContent: `No.${sp.no}` }),
    h('h2', { textContent: sp.name }),
    h('p', { textContent: sp.about }),
    h('dl', {}, ...RANKS.flatMap(([ko, key]) => [h('dt', { textContent: ko }), h('dd', { textContent: sp[key] || '-' })]),
      h('dt', { textContent: '종' }), h('dd', {}, `${sp.name} `, h('i', { textContent: sp.sci }))),
    check,
    h('div', { className: 'shots' }, ...shots));
  $('#detail').showModal();
  $('#detail').scrollTop = 0;
  if (sp.verified) return;
  api('verify', 'POST', { id: sp.id }).then((r) => {
    sp.verified = r.ok;
    check.textContent = r.ok ? 'GBIF 생물 분류 자료와 일치해요.' : `GBIF 자료와 달라요. ${r.notes.join(' / ')}`;
  }).catch(() => { check.textContent = 'GBIF 자료와 비교하지 못했어요.'; });
}
$('#detail .close').addEventListener('click', () => $('#detail').close());
$('#detail').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });

// ── 발견 기록 ─────────────────────────────────────────────

function picker(s, suggest = true) {
  const note = h('p', { className: 'error' });
  const send = async (choice) => {
    note.textContent = '';
    try {
      const { photo, ...changed } = await api('sightings', 'PATCH', { id: s.id, choice });
      Object.assign(s, changed);
      render();
    } catch (err) {
      note.textContent = err.message;
    }
  };
  const input = h('input', { placeholder: '동물 이름 직접 쓰기', maxLength: 100, required: true });
  input.setAttribute('aria-label', '동물 이름 직접 쓰기');
  const form = h('form', {}, input, h('button', { textContent: '보내기' }));
  form.addEventListener('submit', (e) => { e.preventDefault(); send(input.value); });
  const buttons = (suggest ? s.candidates : []).map((c) => {
    const b = h('button', { type: 'button', textContent: c.name });
    b.addEventListener('click', () => send(c.sci ? `${c.name} (${c.sci})` : c.name));
    return b;
  });
  return h('div', {}, buttons.length > 0 && h('div', { className: 'choices' }, ...buttons), form, note);
}

function entry(s) {
  const names = speciesOf(s).map((sp) => `No.${sp.no} ${sp.name}`).join(', ');
  const title = {
    '식별 대기': 'Claude가 조사할 차례예요',
    '사용자 선택': `"${s.choice}"(으)로 등록할게요`,
    '확인 필요': '어떤 동물일까요?',
    '식별 불가': '동물을 찾지 못했어요',
  }[s.status] ?? (names || '이름 없음');
  const fix = s.status === '완료' || s.status === '식별 불가'
    ? h('details', {}, h('summary', { textContent: '다른 동물이에요' }), picker(s, false))
    : null;
  return h('article', { className: 'entry' },
    image(s.photo, `사진 #${s.no}`),
    h('div', {},
      h('h3', { textContent: title }),
      h('p', { className: 'meta' }, `#${s.no} ${whereWhen(s)} `, mapLink(s)),
      s.breed && h('p', { textContent: `품종: ${s.breed}` }),
      s.reason && h('p', { textContent: s.reason }),
      s.rank && s.rank !== '종' && h('p', { className: 'meta', textContent: `${s.rank} 단계까지 확인했어요.` }),
      s.memo && h('p', { className: 'meta', textContent: s.memo }),
      s.status === '확인 필요' && picker(s), fix));
}

function renderLog() {
  if (!state.sightings.length) {
    $('#log').replaceChildren(h('p', { className: 'note', textContent: '아직 올린 사진이 없어요.' }));
    return;
  }
  const ask = state.sightings.filter((s) => s.status === '확인 필요');
  const rest = state.sightings.filter((s) => s.status !== '확인 필요');
  $('#log').replaceChildren(
    ...(ask.length ? [h('h2', { textContent: '가족의 도움이 필요해요' }), ...ask.map(entry), h('h2', { textContent: '모든 기록' })] : []),
    ...rest.map(entry));
}

// ── 사진 올리기 ───────────────────────────────────────────

$('#finder').value = localStorage.getItem('finder') ?? '';

$('#files').addEventListener('change', async (e) => {
  const files = [...e.target.files];
  e.target.value = '';
  $('#add-note').textContent = '사진을 준비하고 있어요…';
  const failed = [];
  for (const file of files) {
    try {
      const [meta, blob] = await Promise.all([readMeta(file), shrink(file)]);
      state.queue.push({ ...meta, blob, preview: URL.createObjectURL(blob) });
    } catch {
      failed.push(file.name);
    }
  }
  $('#add-note').textContent = failed.length ? `열 수 없는 사진이 있어요: ${failed.join(', ')}. JPEG 사진으로 다시 골라 주세요.` : '';
  renderQueue();
});

function renderQueue() {
  $('#add').hidden = !state.queue.length;
  $('#here').hidden = state.queue.every((q) => q.lat !== null);
  $('#queue').replaceChildren(...state.queue.map((q) => {
    const where = q.lat !== null ? '사진 속 위치를 찾았어요' : state.here ? '현재 위치로 기록해요' : '사진에 위치가 없어요';
    const remove = h('button', { type: 'button', textContent: '빼기' });
    remove.addEventListener('click', () => { drop(q); renderQueue(); });
    return h('li', {}, h('img', { src: q.preview, alt: '' }), h('p', { textContent: `${day(q.takenAt) || '찍은 날짜를 몰라요'}\n${where}` }), remove);
  }));
}

function drop(q) {
  URL.revokeObjectURL(q.preview);
  state.queue.splice(state.queue.indexOf(q), 1);
  if (!state.queue.length) { state.here = null; $('#here-note').textContent = ''; }
}

$('#here').addEventListener('click', () => {
  $('#here-note').textContent = '위치를 찾고 있어요…';
  if (!navigator.geolocation) { $('#here-note').textContent = '이 기기에서는 위치를 알 수 없어요. 장소 이름을 적어 주세요.'; return; }
  navigator.geolocation.getCurrentPosition(({ coords }) => {
    state.here = { lat: coords.latitude, lng: coords.longitude };
    $('#here-note').textContent = '위치가 없는 사진에 지금 위치를 넣을게요.';
    renderQueue();
  }, () => {
    $('#here-note').textContent = '위치를 가져오지 못했어요. 장소 이름을 적어 주세요.';
  }, { enableHighAccuracy: true, timeout: 15000 });
});

$('#add').addEventListener('submit', async (e) => {
  e.preventDefault();
  const button = $('#send');
  const [finder, place, memo] = ['#finder', '#place', '#memo'].map((id) => $(id).value.trim());
  localStorage.setItem('finder', finder);
  button.disabled = true;
  const total = state.queue.length;
  let sent = 0;
  try {
    for (const q of [...state.queue]) {
      $('#add-note').textContent = `${total}장 중 ${sent + 1}번째 사진을 보내는 중…`;
      const spot = q.lat !== null ? { lat: q.lat, lng: q.lng, locationSource: '사진 GPS' }
        : state.here ? { ...state.here, locationSource: '현재 위치' }
          : { locationSource: place ? '직접 입력' : null };
      await api('sightings', 'POST', { image: await toBase64(q.blob), takenAt: q.takenAt, finder, place, memo, ...spot });
      sent++;
      drop(q);
      renderQueue();
    }
    $('#memo').value = '';
    $('#add-note').textContent = `${sent}장을 보냈어요. Claude가 이름을 찾으면 도감에 나타나요.`;
  } catch (err) {
    $('#add-note').textContent = `${sent}장은 보냈고, 남은 사진은 그대로 있어요. ${err.message}`;
  } finally {
    button.disabled = false;
  }
  if (sent) await load().catch(() => {});
});

// Notion 사진 주소는 1시간 뒤 만료되므로 오래 열어 둔 화면은 다시 불러온다.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && !$('#app').hidden && Date.now() - state.loadedAt > 45 * 60_000) load().catch(() => {});
});

load().catch((err) => {
  if ($('#login').hidden) $('#summary').textContent = err.message;
});
