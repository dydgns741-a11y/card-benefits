import { importFile, PasswordError } from './importer.js';
import {
  afterPromo, alreadyLogged, belongsTo, cardStatus, countsForPerformance, describePlace, matchesAlias, mergeImport, parseWon, parseWonList, recommend, shiftMonth, toIcs, txKey, upcoming, words,
} from './core.js';
import { byCategory, entries, INCOME_CATS, inMonth, mergeIncomes, setCategory, SKIP, SPEND_CATS, sum } from './ledger.js';
import { demoState } from './demo.js';
import { parseSms } from './sms.js';
import { CATALOG, fixOldCard } from './catalog.js';

const KEY = 'card-benefits';
const EMPTY = { v: 1, cards: [], txs: [], events: [], overrides: {}, hidden: [], incomes: null, cats: {}, budget: null, importedAt: null };
const DEFAULT_EXCLUDE = '상품권, 선불카드, 관리비, 국세, 지방세, 등록금, 연회비, 수수료, 현금서비스, 카드론';

const $ = (s, root = document) => root.querySelector(s);
const view = $('#view'), sheet = $('#sheet');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const won = (n) => `${Math.round(n).toLocaleString('ko-KR')}원`;
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const md = (date) => `${+date.slice(5, 7)}월 ${+date.slice(8, 10)}일`;
const newId = () => crypto.randomUUID();

let state = load();
let tab = 'home';
let query = '', amountText = '';
let pastMonth = ''; // 현황에서 지난달을 볼 때만 값이 있다

function load() {
  try {
    const saved = { ...EMPTY, ...JSON.parse(localStorage.getItem(KEY)) };
    return { ...saved, cards: saved.cards.map(fixOldCard) };
  } catch {
    return { ...EMPTY };
  }
}
function save(next) {
  const merged = { ...state, ...next };
  try {
    localStorage.setItem(KEY, JSON.stringify(merged));
  } catch {
    toast('저장 공간이 부족해서 저장하지 못했어요.');
    return false;
  }
  state = merged;
  render();
  return true;
}

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('on'), 3500);
}

// 연간 실적과 발급 초기 면제 기간은 카드 목록의 최신 정보를 쓴다.
const withCatalog = (c, month) => {
  const product = CATALOG.find((x) => x.key === c.catalog);
  return afterPromo({ ...c, annual: product?.annual, graceMonths: product?.graceMonths, promo: product?.promo }, product, month);
};
const thisMonth = () => today().slice(0, 7);
/** 전달 실적을 끝까지 모르면 채울 방법을 돌려준다: 파일을 다시 올리거나(file) 카드사 앱 금액을 넣는다(report). */
function prevGap({ card, tier, free }, month) {
  if (free || tier === card.tiers.length - 1) return '';
  const start = `${month}-01`;
  if (card.reported?.[shiftMonth(month, -1)]?.at >= start) return '';
  if (!state.txs.some((t) => !t.manual && belongsTo(card, t))) return 'report';
  return state.importedAt >= start ? '' : 'file';
}
const statuses = (month = thisMonth()) => state.cards.map((c) => {
  const s = cardStatus(withCatalog(c, month), state.txs, month, state.overrides);
  return { ...s, gap: prevGap(s, month) };
});
const monthName = (m) => `${m.slice(0, 4) === today().slice(0, 4) ? '' : `${m.slice(0, 4)}년 `}${+m.slice(5)}월`;
const bar = (v, max, goal) => {
  const pct = max > 0 ? Math.max(0, Math.min(100, (v / max) * 100)) : 0;
  return `<div class="bar ${pct >= 100 && !goal ? 'full' : ''}"><i style="width:${pct}%"></i></div>`;
};

/** 카드 그림. 직접 넣은 이미지, 공개된 카드 이미지, 색과 이름으로 그린 그림 순서로 쓴다. */
function artOf(c) {
  const a = CATALOG.find((x) => x.key === (c.catalog ?? c.key))?.art ?? {
    bg: `hsl(${[...c.name].reduce((n, ch) => (n * 31 + ch.codePointAt(0)) % 360, 7)} 35% 38%)`, fg: '#ffffff', label: c.name.slice(0, 4),
  };
  const src = c.image || (deadImages.has(a.img) ? '' : a.img);
  return `<span class="art">${src ? `<img src="${esc(src)}" alt="" referrerpolicy="no-referrer">` : ''}<span class="drawn" aria-hidden="true" ${src ? 'hidden' : ''} style="background:${a.bg};color:${a.fg}">${esc(a.label)}</span></span>`;
}
const deadImages = new Set();
// 오프라인이거나 주소가 바뀌어 이미지를 못 받으면 그린 그림으로 바꾼다.
document.addEventListener('error', (e) => {
  if (!e.target.matches?.('.art img')) return;
  deadImages.add(e.target.getAttribute('src'));
  e.target.nextElementSibling.hidden = false;
  e.target.remove();
}, true);

/** 저장 공간을 아끼려고 작게 줄인다. 원본은 저장하지 않는다. */
async function shrinkImage(file) {
  const src = await new Promise((done, fail) => { // blob: 주소는 CSP가 막아서 data:로 읽는다
    const r = new FileReader();
    r.onload = () => done(r.result);
    r.onerror = () => fail(r.error);
    r.readAsDataURL(file);
  });
  const img = await new Promise((done, fail) => { // decode()는 큰 그림에서 끝나지 않는 때가 있다
    const x = new Image();
    x.onload = () => done(x);
    x.onerror = fail;
    x.src = src;
  });
  const k = Math.min(1, 320 / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.naturalWidth * k);
  canvas.height = Math.round(img.naturalHeight * k);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.82);
}

/* ---------- 화면 ---------- */

const importForm = () => `
  <form class="panel" data-form="import">
    <h3>뱅크샐러드 파일 올리기</h3>
    <p class="mute">뱅크샐러드 설정의 "데이터 내보내기"에서 파일로 받은 뒤 그대로 올리세요. 파일은 이 기기 안에서만 읽어요.</p>
    <label>파일 (zip 또는 xlsx)<input type="file" name="file" accept=".zip,.xlsx" required></label>
    <label>파일 비밀번호<small>내보낼 때 정한 비밀번호예요. 저장하지 않아요.</small><input type="password" name="password" autocomplete="off"></label>
    <button class="main">올리기</button>
  </form>`;

const demoBanner = () => state.demo ? `
  <div class="panel"><p>지금은 <b>예시 데이터</b>예요. 실제 카드 혜택이 아니에요.</p>
  <button data-act="clear-demo">예시 지우고 시작하기</button></div>` : '';

function performanceText(s) {
  if (!s.card.tiers.length) return '실적 조건이 없는 카드예요.';
  if (s.nextMin === null) return '가장 높은 실적 구간까지 채웠어요.';
  if (pastMonth) return `${s.nextTier >= 0 ? `${won(s.card.tiers[s.nextTier])} 구간을 채웠어요.` : `첫 구간 ${won(s.nextMin)}까지 ${won(s.toNext)} 모자랐어요.`}`;
  const reached = s.nextTier >= 0 ? `${won(s.card.tiers[s.nextTier])} 구간은 채웠어요. ` : '';
  return `${reached}<b>${won(s.toNext)}</b> 더 쓰면 다음 달 ${won(s.nextMin)} 구간이에요.`;
}

function annualPanel({ card, annual }) {
  if (!card.annual?.length) return '';
  if (!annual) return card.issued ? '' : '<p class="mute">혜택 수정에서 발급월을 넣으면 연간 실적도 보여 드려요.</p>';
  const { from, to, spent, next, done } = annual, ym = (m) => m.replace('-', '.');
  const first = state.txs[0]?.date.slice(0, 7);
  return `<div class="benefit"><div class="row"><span>연간 실적 <span class="mute">${ym(from)}~${ym(to)}</span></span><span class="num">${won(spent)}</span></div>
    ${bar(spent, next?.min ?? 1, true)}
    <p class="mute">${done.map((a) => `${esc(a.reward)} 달성. `).join('')}${next ? `<b>${won(next.min - spent)}</b> 더 쓰면 ${esc(next.reward)}` : ''}
    ${!first || first > from ? '<br><span class="warn">올린 내역이 이 기간의 처음부터 있지 않아서 실제보다 적을 수 있어요.</span>' : ''}</p></div>`;
}

/** 파일에 이 카드의 최근 결제가 빠져 있으면 알아챌 수 있게 마지막 결제일을 보여준다. */
function freshness(card) {
  const files = state.txs.filter((t) => !t.manual);
  if (!files.length || pastMonth) return '';
  const last = files.findLast((t) => belongsTo(card, t))?.date;
  if (!last) return '<p class="warn">올린 파일에 이 카드 결제가 없어요. 쓰는 카드라면 뱅크샐러드에 연결됐는지 확인하세요.</p>';
  const late = Date.parse(files.at(-1).date) - Date.parse(last) >= 7 * 864e5;
  return late ? `<p class="warn">파일에 ${md(last)} 이후 결제가 없어요. 그 뒤에도 썼다면 뱅크샐러드 연결을 확인하세요.</p>` : `<p class="mute">파일의 마지막 결제 ${md(last)}</p>`;
}

function cardPanel(s) {
  const { card } = s, m = pastMonth || thisMonth(), when = pastMonth ? monthName(m) : '이번 달', before = pastMonth ? '전달' : '지난달';
  const typed = card.reported?.[m];
  const applied = s.tier < 0 && s.gap ? `<span class="warn">${s.gap === 'file' ? `${before} 내역이 덜 들어왔어요. 뱅크샐러드 파일을 다시 올려 주세요.` : `${before} 실적을 알 수 없어요. 카드사 앱의 금액을 실적 맞추기에 넣어 주세요.`} 지금은 ${won(s.prev)}으로 계산돼요.</span>`
    : s.tier < 0 ? `<span class="warn">${before} 실적이 부족해서 ${s.usage.some((u) => u.active) ? `실적 조건이 있는 혜택은 ${when}에 받을 수 없어요` : `${when} 혜택이 없어요`}</span>`
    : !card.tiers.length ? `${when} 혜택 적용`
    : s.free && s.prev < card.tiers[0] ? '실적 조건 없이 혜택 적용'
    : `${before} ${won(s.prev)} 사용, ${won(card.tiers[s.tier])} 구간 적용${s.gap ? '. 내역이 덜 들어와서 더 높을 수 있어요' : ''}`;
  return `<section class="panel">
    <div class="head">${artOf(card)}<div><h3>${esc(card.name)}</h3><span class="big num">${won(s.now)}</span></div></div>
    ${card.tiers.length ? bar(s.now, s.nextMin ?? 1, true) : ''}
    ${typed ? `<p class="mute">카드사 앱 금액 ${won(typed.amount)} 기준 (${md(typed.at)} 입력)</p>` : ''}
    <p class="mute">${performanceText(s)}</p>
    ${freshness(card)}
    <p class="mute">${applied}${Number.isFinite(s.totalCap) && s.tier >= 0 ? `<br>카드 전체 한도 ${won(s.totalCap)} 중 ${won(s.totalUsed)} 받음` : ''}</p>
    ${card.promo ? `<p class="${card.promoEnded ? 'warn' : 'mute'}">${card.promoEnded ? `프로모션이 ${monthName(card.promoEnded)}에 끝나서 기본 적립률로 계산해요. 연장됐다면 혜택 수정에서 종료월을 바꾸세요.` : `${monthName(card.promoUntil || card.promo.until)}까지 프로모션 적립률이에요.`}</p>` : ''}
    ${annualPanel(s)}
    ${s.usage.filter((u) => u.active).map((u) => `<div class="benefit">
      <div class="row"><span>${esc(u.benefit.name)}</span><span class="num">${Number.isFinite(u.cap) && !pastMonth
        ? (u.left > 0 ? `${won(u.left)} 남음` : '한도 다 씀') : `${won(u.used)} 받음`}</span></div>
      ${Number.isFinite(u.cap) ? bar(u.spent, u.cap) : ''}
      ${u.benefit.maxCount ? `<span class="mute">${u.benefit.maxCount}회 중 ${u.count}회 사용</span>` : ''}
    </div>`).join('')}
    ${card.note ? `<details><summary>이 카드 참고사항</summary><p class="mute note">${esc(card.note)}</p></details>` : ''}
    <div class="actions"><button data-act="txs" data-id="${esc(card.id)}">${when} 내역</button>${card.tiers.length ? `<button data-act="report" data-id="${esc(card.id)}">실적 맞추기</button>` : ''}<button data-act="edit-card" data-id="${esc(card.id)}">혜택 수정</button></div>
  </section>`;
}

/** 현황 맨 위에 보여줄, 지금 챙길 것만 모은다. */
function todos(list, soon) {
  const now = today(), [y, m, d] = now.split('-').map(Number);
  const left = new Date(y, m, 0).getDate() - d, until = left ? `${left}일 남음` : '오늘까지';
  const out = [];
  for (const s of list) {
    const { card } = s;
    if (card.tiers.length && s.nextTier < 0) {
      const known = card.reported?.[now.slice(0, 7)] || state.txs.some((t) => belongsTo(card, t));
      if (!known && left <= 10) out.push({ text: `<b>${esc(card.name)}</b> 실적을 알 수 없어요. 카드사 앱의 금액을 넣어 주세요.`, act: `<button class="link" data-act="report" data-id="${esc(card.id)}">넣기</button>` });
      else if (known && left <= 10) out.push({ text: `<b>${esc(card.name)}</b> ${won(s.toNext)} 더 쓰면 다음 달 혜택을 받아요.`, act: `<b class="warn">${until}</b>` });
    }
    if (card.promoEnded && shiftMonth(card.promoEnded, 1) === now.slice(0, 7)) out.push({ text: `<b>${esc(card.name)}</b> 프로모션이 끝났어요. 연장됐는지 확인해 주세요.`, act: '' });
    for (const u of s.usage) {
      if (!u.active || !u.used || !Number.isFinite(u.cap) || u.left > 0) continue;
      const best = recommend(list.filter((x) => x !== s), u.benefit.keywords[0], 10000, state.txs)[0];
      out.push({ text: `<b>${esc(card.name)}</b> ${esc(u.benefit.name)} 한도를 다 썼어요.${best?.gain ? ` 다음 추천: ${esc(best.status.card.name)}` : ''}`, act: '' });
    }
  }
  const age = state.importedAt ? Math.round((Date.parse(now) - Date.parse(state.importedAt)) / 864e5) : 0;
  if (list.some((s) => s.gap === 'file')) out.push({ text: '지난달 내역이 덜 들어왔어요. 뱅크샐러드 파일을 다시 올려 주세요.', act: '' });
  else if (age >= 14) out.push({ text: `뱅크샐러드 파일을 올린 지 ${age}일 됐어요.`, act: '' });
  for (const x of soon) out.push({ text: esc(x.title), act: `<b>${dday(x.days)}</b>` });
  return out.length ? `<h2>챙길 것</h2><ul class="list panel">${out.map((x) => `<li class="row"><span>${x.text}</span>${x.act}</li>`).join('')}</ul>` : '';
}

/** 최근 12개월에 받은 혜택과 연회비를 비교한다. */
function yearly() {
  const end = thisMonth(), first = state.txs[0]?.date.slice(0, 7) ?? end;
  const from = first > shiftMonth(end, -11) ? first : shiftMonth(end, -11);
  const sums = new Map();
  let current = [];
  for (let m = from; m <= end; m = shiftMonth(m, 1)) {
    current = statuses(m);
    for (const s of current) sums.set(s.card.id, (sums.get(s.card.id) || 0) + s.gained);
  }
  return { from, end, rows: current.map(({ card, annual }) => {
    // 새 연간 기간에 아직 채운 것이 없으면 지난 기간에 채운 보상을 보여준다.
    const before = annual && !annual.done.length ? shiftMonth(annual.from, -1) : '';
    const old = before ? cardStatus(withCatalog(card, before), state.txs, before, state.overrides).annual : null;
    const rewards = old ? old.done.map((a) => ({ ...a, reward: `${a.reward.replace('다음 해 ', '')}, ${old.from.replace('-', '.')}~${old.to.replace('-', '.')}` })) : annual?.done ?? [];
    const gained = sums.get(card.id), fee = card.fee || 0, extra = card.extra || 0;
    return { card, gained, rewards, fee, extra, net: gained + rewards.reduce((n, a) => n + (a.value || 0), 0) + extra - fee, seen: state.txs.some((t) => belongsTo(card, t)) };
  }) };
}

function openYearly() {
  const { from, end, rows } = yearly(), ym = (m) => m.replace('-', '.');
  const line = (name, value) => `<div class="row mute"><span>${name}</span><span class="num">${value}</span></div>`;
  openSheet(`<form data-form="yearly"><h2>카드별 1년 손익</h2>
    <p class="mute">${ym(from)}~${ym(end)}에 받은 혜택에서 1년 연회비를 뺐어요. 지금 혜택 조건으로 어림한 금액이에요.</p>
    ${rows.map((r) => `<section class="panel"><div class="row"><span class="who">${artOf(r.card)}<b>${esc(r.card.name)}</b></span>
      <b class="num ${r.net < 0 ? 'warn' : ''}">${r.net > 0 ? '+' : ''}${won(r.net)}</b></div>
      ${r.seen ? '' : '<p class="warn">결제내역이 없어서 받은 혜택을 알 수 없어요.</p>'}
      ${line('받은 혜택', won(r.gained))}${r.rewards.map((a) => line(`${esc(a.reward)} (조건 달성)`, won(a.value || 0))).join('')}
      ${line('연회비', r.fee ? `-${won(r.fee)}` : '없음')}
      <label>내역에 안 나오는 혜택<small>라운지, 바우처, 보험처럼 1년 동안 받은 것을 금액으로 적어요.</small><input name="${esc(r.card.id)}" value="${r.card.extra || ''}" placeholder="0" inputmode="numeric" autocomplete="off"></label></section>`).join('')}
    <p class="warn" data-error></p>
    <div class="actions"><button class="main">저장하고 다시 계산</button><button type="button" data-act="close">닫기</button></div></form>`);
}

const unregistered = (all) => {
  const known = new Set([...state.cards.flatMap((c) => c.methods), ...(all ? [] : state.hidden)]);
  const count = new Map();
  for (const t of state.txs) if (t.method && !known.has(t.method)) count.set(t.method, (count.get(t.method) || 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1]);
};

/** 아직 등록하지 않은 결제수단과 이름이 맞는, 추가하지 않은 목록 카드. */
const suggested = () => {
  const have = new Set(state.cards.map((c) => c.catalog)), methods = unregistered().map(([m]) => m);
  return new Set(CATALOG.filter((c) => !have.has(c.key) && methods.some((m) => matchesAlias(c, m))).map((c) => c.key));
};

const unregisteredPanel = () => {
  const list = unregistered();
  const known = suggested().size;
  return (list.length ? `<h2>아직 등록하지 않은 결제수단</h2>
    ${known ? `<div class="panel"><p>이 중 <b>${known}장</b>은 혜택 조건이 준비돼 있어요. 직접 입력하지 않아도 돼요.</p>
      <button class="main" data-act="catalog">조건 자동으로 채우기</button></div>` : ''}<ul class="list panel">${list.map(([m, n]) => `
    <li class="row"><span>${esc(m)}<br><span class="mute">${n}건</span></span><span class="actions"><button data-act="link-method" data-method="${esc(m)}">카드 등록</button><button data-act="hide" data-method="${esc(m)}">숨기기</button></span></li>`).join('')}</ul>` : '')
    + (state.hidden.length ? `<button class="link" data-act="unhide">숨긴 결제수단 ${state.hidden.length}개 다시 보기</button>` : '');
};

const views = {
  home() {
    if (!state.cards.length && !state.txs.length) {
      return `<h1>카드 혜택</h1><p class="mute">실적과 남은 한도를 한눈에 보고, 결제할 카드를 골라요.</p>
        ${importForm()}<button data-act="catalog">내 카드 고르기</button>
        <button class="link" data-act="demo">예시 데이터로 먼저 둘러보기</button>`;
    }
    const month = pastMonth || thisMonth(), list = statuses(month);
    const got = list.reduce((n, s) => n + s.gained, 0);
    const soon = upcoming(state.cards, state.events, today()).filter((x) => x.days >= 0 && x.days <= 14);
    const last = state.txs.findLast((t) => !t.manual)?.date;
    const manual = state.txs.filter((t) => t.manual && t.cardId).length;
    const first = state.txs[0]?.date.slice(0, 7) ?? month;
    const nav = `<div class="actions">${pastMonth ? '' : '<button data-act="sms">결제 문자 붙여넣기</button>'}${month > first ? `<button data-act="month" data-month="${shiftMonth(month, -1)}">${monthName(shiftMonth(month, -1))} 보기</button>` : ''}${pastMonth ? `<button data-act="month" data-month="${shiftMonth(month, 1)}">${monthName(shiftMonth(month, 1))} 보기</button>` : ''}${!pastMonth && state.cards.length ? '<button data-act="yearly">1년 손익</button>' : ''}</div>`;
    if (pastMonth) {
      return `<h1>${monthName(month)} 예상 혜택 <span class="num">${won(got)}</span></h1>
        <p class="mute">지금 등록된 혜택 조건으로 계산했어요. 그때 조건과 다를 수 있어요.${month === first ? ' 올린 내역의 첫 달이라 그 전달 실적은 알 수 없어요.' : ''}</p>${demoBanner()}${nav}${list.map(cardPanel).join('')}`;
    }
    return `<h1>${+today().slice(5, 7)}월 예상 혜택 <span class="num">${won(got)}</span></h1>
      <p class="mute">${last ? `${md(last)} 결제까지 반영했어요.` : '아직 올린 파일이 없어요.'}${manual ? ` 직접 기록한 ${manual}건도 포함했어요.` : ''} 실제 청구 금액과 다를 수 있어요.</p>
      ${demoBanner()}
      ${nav}
      ${todos(list, soon)}
      ${list.map(cardPanel).join('')}
      ${unregisteredPanel()}`;
  },

  ledger() {
    if (!state.txs.length && !state.incomes?.length) {
      return `<h1>가계부</h1><p class="mute">뱅크샐러드 파일을 올리면 지출과 수입이 자동으로 정리돼요.</p>${importForm()}<button data-act="add-entry">직접 기록하기</button>`;
    }
    const month = pastMonth || thisMonth(), { spend, income } = entries(state);
    const mine = inMonth(spend, month), spent = sum(mine), earned = sum(inMonth(income, month));
    const files = state.txs.filter((t) => !t.manual), start = files[0]?.date ?? month, last = files.at(-1)?.date ?? '';
    // 파일이 월초부터 있는 달만 다른 달과 비교한다.
    const full = +start.slice(8, 10) <= 3 ? start.slice(0, 7) : shiftMonth(start.slice(0, 7), 1);
    const prev = shiftMonth(month, -1), day = pastMonth ? 31 : last.startsWith(month) ? +last.slice(8, 10) : 0;
    const diff = day && prev >= full ? sum(inMonth(spend, month, day)) - sum(inMonth(spend, prev, day)) : null;
    const cats = byCategory(mine), top = Math.max(1, ...cats.filter((c) => c.cat !== SKIP).map((c) => c.amount));
    const budget = state.budget || {}, left = (budget.total || 0) - spent;
    const daysLeft = new Date(+month.slice(0, 4), +month.slice(5), 0).getDate() - +today().slice(8, 10) + 1;
    const months = Array.from({ length: 6 }, (_, i) => shiftMonth(month, i - 5)).filter((m) => m >= full);
    const totals = months.map((m) => sum(inMonth(spend, m))), most = Math.max(1, ...totals);
    const monthButton = (m) => `<button data-act="month" data-month="${m}">${monthName(m)} 보기</button>`;
    return `<h1>${monthName(month)} 쓴 돈 <span class="num">${won(spent)}</span></h1>
      <p class="mute">${state.incomes ? `수입 ${won(earned)}, 수입에서 지출을 빼면 <b>${won(earned - spent)}</b>` : '수입은 뱅크샐러드 파일을 다시 올리면 채워져요.'}
      ${diff === null ? '' : `<br>${pastMonth ? '전달' : `지난달 ${day}일까지`}보다 ${won(Math.abs(diff))} ${diff > 0 ? '더' : '덜'} 썼어요.`}
      ${!pastMonth && last ? `<br>파일은 ${md(last)} 결제까지 있어요.` : ''}</p>${demoBanner()}
      <div class="actions"><button class="main" data-act="add-entry">직접 기록</button><button data-act="budget">예산</button>${month > start.slice(0, 7) ? monthButton(prev) : ''}${pastMonth ? monthButton(shiftMonth(month, 1)) : ''}</div>
      ${budget.total ? `<section class="panel"><div class="row"><span>한 달 예산 <span class="mute">${won(budget.total)}</span></span><b class="num ${left < 0 ? 'warn' : ''}">${left < 0 ? `${won(-left)} 넘음` : `${won(left)} 남음`}</b></div>
        ${meter(spent, budget.total, left < 0)}${!pastMonth && left > 0 ? `<p class="mute">오늘부터 하루 ${won(Math.floor(left / daysLeft))}씩 쓸 수 있어요.</p>` : ''}</section>` : ''}
      <h2>어디에 썼나</h2>
      ${cats.length ? `<ul class="list panel">${cats.map((c) => {
        const limit = budget.cats?.[c.cat], rest = limit - c.amount;
        return `<li><button class="entry" data-act="entries" data-kind="spend" data-cat="${esc(c.cat)}"><div class="row"><span>${esc(c.cat)} <span class="mute">${c.count}건${c.cat === SKIP || spent <= 0 ? '' : ` · ${Math.round((c.amount / spent) * 100)}%`}</span></span><span class="num">${won(c.amount)}</span></div>
          ${c.cat === SKIP ? '' : meter(c.amount, top, rest < 0)}${limit ? `<span class="${rest < 0 ? 'warn' : 'mute'}">예산 ${won(limit)}${rest < 0 ? `보다 ${won(-rest)} 더 썼어요` : ` 중 ${won(rest)} 남음`}</span>` : ''}</button></li>`;
      }).join('')}</ul>` : `<p class="panel">${monthName(month)} 지출이 아직 없어요.${pastMonth ? '' : ' 파일을 새로 올리거나 직접 기록해 보세요.'}</p>`}
      <div class="actions"><button data-act="entries" data-kind="spend" data-cat="">전체 지출 내역</button>${state.incomes?.length ? '<button data-act="entries" data-kind="income" data-cat="">수입 내역</button>' : ''}</div>
      ${months.length > 1 ? `<h2>달마다 쓴 돈</h2><ul class="list panel months">${months.map((m, i) => `<li><button class="entry" data-act="month" data-month="${m}" ${m === month ? 'aria-current="true"' : ''}><span>${+m.slice(5)}월</span>${meter(totals[i], most)}<span class="num">${won(totals[i])}</span></button></li>`).join('')}</ul>` : ''}
      <p class="mute">카드대금과 내 계좌 사이의 이체는 두 번 세지 않게 뺐어요. 취소한 결제도 빠져요.</p>`;
  },

  pick() {
    const names = [...new Set(state.cards.flatMap((c) => c.benefits.map((b) => b.keywords[0])).filter((k) => k && k !== '*'))];
    return `<h1>어떤 카드로 결제할까요?</h1>${demoBanner()}
      <label>가맹점이나 업종<input id="q" value="${esc(query)}" placeholder="스타벅스, 주유, 마트" enterkeyhint="done" autocomplete="off"></label>
      <label>결제 금액<input id="amt" value="${esc(amountText)}" placeholder="비워 두면 1만원으로 계산" inputmode="decimal" autocomplete="off"></label>
      <div class="actions">${names.map((n) => `<button data-act="quick" data-q="${esc(n)}">${esc(n)}</button>`).join('')}</div>
      <div id="result"></div>`;
  },

  dates() {
    const list = upcoming(state.cards, state.events, today());
    return `<h1>챙길 일정</h1><p class="mute">캘린더에 넣으면 7일 전과 1일 전에 아이폰이 알려 줘요.</p>${demoBanner()}
      ${list.length ? `<ul class="list panel">${list.map((x) => `<li>
        <div class="row"><b>${esc(x.title)}</b><b class="${x.days >= 0 && x.days <= 7 ? 'warn' : ''}">${dday(x.days)}</b></div>
        <div class="row"><span class="mute">${esc(x.kind)} · ${x.guess ? `${+x.date.slice(0, 4)}년 ${+x.date.slice(5, 7)}월쯤, 발급월로 짐작` : x.date.replaceAll('-', '.')}${x.amount ? ` · ${won(x.amount)}` : ''}</span>
        ${x.event ? `<button class="link" data-act="edit-event" data-id="${esc(x.id)}">수정</button>` : ''}</div></li>`).join('')}</ul>`
        : '<p class="panel">등록한 일정이 없어요. 바우처 만료일이나 이벤트 마감일을 추가해 보세요. 연회비는 카드 정보에 발급월이나 청구월을 넣으면 자동으로 나와요.</p>'}
      <div class="actions"><button class="main" data-act="new-event">일정 추가</button>
      ${list.some((x) => x.days >= 0) ? '<button data-act="ics">캘린더에 넣기</button>' : ''}</div>`;
  },

  manage() {
    return `<h1>관리</h1>${demoBanner()}
      ${state.importedAt ? `<p class="mute">마지막으로 올린 날 ${state.importedAt.replaceAll('-', '.')} · 결제 ${state.txs.length.toLocaleString()}건</p>` : ''}
      ${importForm()}
      <h2>내 카드</h2>
      ${state.cards.length ? `<ul class="list panel">${state.cards.map((c) => `<li class="row"><span class="who">${artOf(c)}<span>${esc(c.name)}<br><span class="mute">혜택 ${c.benefits.length}개</span></span></span>
        <button data-act="edit-card" data-id="${esc(c.id)}">수정</button></li>`).join('')}</ul>` : '<p class="mute">등록한 카드가 없어요.</p>'}
      <div class="actions"><button class="main" data-act="catalog">목록에서 카드 추가</button>
      <button data-act="new-card">카드 직접 추가</button></div>
      ${unregisteredPanel()}
      <h2>백업</h2>
      <p class="mute">데이터는 이 기기에만 있어요. 폰을 바꾸거나 앱을 지우기 전에 백업하세요. 백업 파일에는 결제내역이 그대로 들어 있어요.</p>
      <div class="actions"><button data-act="backup">백업 파일 저장</button>
      <button data-act="restore">백업 불러오기</button><input type="file" id="restore" accept=".json,application/json" hidden>
      <button class="danger" data-act="wipe">모두 지우기</button></div>`;
  },
};

const dday = (n) => (n === 0 ? '오늘' : n > 0 ? `${n}일 남음` : '지남');

function render() {
  view.innerHTML = views[tab]();
  document.querySelectorAll('nav button').forEach((b) => {
    if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  if (tab === 'pick') renderResult();
}

function renderResult() {
  const box = $('#result');
  if (!state.cards.length) { box.innerHTML = '<p class="panel">먼저 관리 화면에서 카드를 등록해 주세요.</p>'; return; }
  if (!query.trim()) { box.innerHTML = ''; return; }
  const typed = parseWon(amountText);
  if (Number.isNaN(typed)) { box.innerHTML = '<p class="warn">금액은 15000이나 1만5천처럼 적어 주세요.</p>'; return; }
  const list = recommend(statuses(), query, typed || 10000, state.txs);
  box.innerHTML = `<ul class="list panel">${list.map((r, i) => `<li>
    <div class="row"><span class="who">${artOf(r.status.card)}<b class="${i ? '' : 'big'}">${esc(r.status.card.name)}</b></span><b class="num ${i ? '' : 'big'}">${r.gain ? `${won(r.gain)} 혜택` : '혜택 없음'}</b></div>
    <span class="mute">${esc(r.why)}${r.reaches ? '. 이 결제로 다음 실적 구간을 채워요' : r.fills ? `. 다음 구간까지 ${won(r.status.toNext)}` : ''}</span>
    ${typed ? `<div><button class="link" data-act="paid" data-id="${esc(r.status.card.id)}">이 카드로 결제했어요</button></div>` : ''}</li>`).join('')}</ul>
    ${typed ? '' : '<p class="mute">결제 금액을 넣으면 결제를 바로 기록할 수 있어요.</p>'}`;
}

/* ---------- 입력창 ---------- */

let edited = false; // 적던 내용이 있으면 바깥을 눌러도 닫지 않는다
function openSheet(html) {
  sheet.innerHTML = `<div class="sheet-top"><button type="button" data-act="close" aria-label="닫기">✕</button></div>${html}`;
  $('.sheet-top', sheet).prepend($('h2', sheet)); // 제목과 닫기 버튼은 스크롤해도 위에 남는다
  edited = false;
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
}

const list = (a) => (a || []).map((n) => (n % 10000 === 0 && n ? `${n / 10000}만` : n)).join(', ');

const benefitFields = (b = {}) => `<fieldset data-benefit data-id="${esc(b.id || '')}" data-group="${esc(b.group || '')}"><legend>혜택</legend>
  <label>혜택 이름<input name="bname" value="${esc(b.name)}" placeholder="카페 50% 할인" required></label>
  <label>해당 가맹점·업종<small>쉼표로 구분해요. 가맹점 이름과 뱅크샐러드 분류에서 찾아요. 모든 가맹점이면 *만 적어요.</small><textarea name="keywords" rows="2" required>${esc((b.keywords || []).join(', '))}</textarea></label>
  <div class="two">
    <label>할인 방식<select name="type"><option value="rate">비율 (%)</option><option value="flat" ${b.type === 'flat' ? 'selected' : ''}>정액 (원)</option></select></label>
    <label>할인 값<input name="value" value="${esc([b.value ?? ''].flat().join(', '))}" placeholder="구간별로 다르면 50, 70" required></label>
    <label>최소 결제금액<input name="minPay" value="${esc(b.minPay || '')}"></label>
    <label>1회 최대 할인<input name="perTx" value="${esc(b.perTx || '')}"></label>
  </div>
  <label>월 한도<small>실적 구간 순서대로 적어요. 예: 5천, 1만. 비우면 한도 없음</small><input name="caps" value="${esc(list(b.caps))}"></label>
  <label>월 최대 횟수<input name="maxCount" value="${esc(b.maxCount || '')}" inputmode="numeric"></label>
  <label class="check"><input type="checkbox" name="noCount" ${b.noCount ? 'checked' : ''}>할인받은 결제는 실적에서 빠져요</label>
  <label class="check"><input type="checkbox" name="noPerf" ${b.noPerf ? 'checked' : ''}>실적이 부족해도 받을 수 있어요</label>
  <label class="check"><input type="checkbox" name="stack" ${b.stack ? 'checked' : ''}>다른 혜택에 더해서 받아요</label>
  <label class="check"><input type="checkbox" name="outside" ${b.outside ? 'checked' : ''}>카드 전체 월 한도와 별개예요</label>
  <button type="button" class="danger" data-act="drop-benefit">이 혜택 빼기</button></fieldset>`;

const imagePreview = (src) => `<span class="art"><img src="${esc(src)}" alt="넣은 카드 이미지"></span><button type="button" class="danger" data-act="drop-image">이미지 빼기</button>`;

function editCard(card) {
  const methods = [...new Set([...card.methods, ...unregistered(true).map(([m]) => m)])];
  openSheet(`<form data-form="card" data-id="${esc(card.id || '')}">
    <h2>${card.id ? '카드 수정' : '카드 등록'}</h2>
    <label>카드 이름<input name="name" value="${esc(card.name)}" required></label>
    <label>카드 이미지<small>기본 이미지가 다르면 직접 넣어요. 이 기기에만 저장돼요. 카드번호가 보이는 사진은 쓰지 마세요.</small><input type="file" data-image accept="image/*"></label>
    <input type="hidden" name="image" value="${esc(card.image)}">
    <div class="actions" data-preview>${card.image ? imagePreview(card.image) : ''}</div>
    ${methods.length ? `<fieldset><legend>뱅크샐러드 결제수단</legend>${methods.map((m) => `<label class="check"><input type="checkbox" name="method" value="${esc(m)}" ${card.methods.includes(m) ? 'checked' : ''}>${esc(m)}</label>`).join('')}</fieldset>` : ''}
    <label>전월실적 구간<small>예: 30만, 60만. 조건이 없으면 비워 두세요.</small><input name="tiers" value="${esc(list(card.tiers))}"></label>
    <label>카드 전체 월 한도<small>여러 혜택을 합친 한도가 있을 때만, 구간 순서대로 적어요.</small><input name="totalCaps" value="${esc(list(card.totalCaps))}"></label>
    <label>실적에서 빠지는 항목<small>쉼표로 구분해요. 카드 설명서에 맞게 고쳐 주세요.</small><textarea name="exclude" rows="3">${esc(card.exclude.join(', '))}</textarea></label>
    <label>발급월<small>연간 실적과 발급 초기 실적 면제를 계산할 때 써요.</small><input type="month" name="issued" value="${esc(card.issued)}" placeholder="2026-11"></label>
    <label>실적 면제 종료월<small>카드사가 따로 알려 준 달이 있을 때만 넣어요. 이 달까지는 실적이 없어도 혜택을 줘요.</small><input type="month" name="graceUntil" value="${esc(card.graceUntil)}" placeholder="2027-01"></label>
    ${CATALOG.find((x) => x.key === card.catalog)?.promo ? `<label>프로모션 종료월<small>이 달이 지나면 기본 적립률로 바뀌어요. 연장되면 새 종료월로 바꾸세요.</small><input type="month" name="promoUntil" value="${esc(card.promoUntil || CATALOG.find((x) => x.key === card.catalog).promo.until)}" placeholder="2027-04"></label>` : ''}
    <div class="two"><label>연회비<input name="fee" value="${esc(card.fee || '')}"></label>
    <label>연회비 청구월<small>비우면 발급월로 짐작해요.</small><input type="number" name="feeMonth" min="1" max="12" value="${esc(card.feeMonth || '')}"></label></div>
    <div id="benefits">${card.benefits.map(benefitFields).join('')}</div>
    <button type="button" data-act="add-benefit">혜택 추가</button>
    <label>참고사항<textarea name="note" rows="4">${esc(card.note)}</textarea></label>
    <p class="warn" data-error></p>
    <div class="actions"><button class="main">저장</button><button type="button" data-act="close">취소</button>
    ${card.id ? '<button type="button" class="danger" data-act="delete-card">카드 삭제</button>' : ''}</div></form>`);
}

function editEvent(e = {}) {
  openSheet(`<form data-form="event" data-id="${esc(e.id || '')}"><h2>일정 ${e.id ? '수정' : '추가'}</h2>
    <label>내용<input name="title" value="${esc(e.title)}" required placeholder="호텔 바우처 만료"></label>
    <label>종류<select name="kind">${['이벤트', '바우처', '기타'].map((k) => `<option ${k === e.kind ? 'selected' : ''}>${k}</option>`).join('')}</select></label>
    <label>마감일<input type="date" name="date" value="${esc(e.date)}" required></label>
    <div class="actions"><button class="main">저장</button><button type="button" data-act="close">취소</button>
    ${e.id ? '<button type="button" class="danger" data-act="delete-event">삭제</button>' : ''}</div></form>`);
}

function openCatalog() {
  if (state.demo) return toast('예시를 먼저 지워 주세요.');
  const have = new Set(state.cards.map((c) => c.catalog)), pre = suggested();
  openSheet(`<form data-form="catalog"><h2>내 카드 고르기</h2>
    <p class="mute">2026년 12월 26일에 확인한 조건이에요. 추가한 뒤에 고칠 수 있어요.${pre.size ? ' 올린 내역에 있는 카드는 미리 체크해 뒀어요.' : ''}</p>
    ${CATALOG.map((c) => `<label class="check"><input type="checkbox" name="key" value="${c.key}" ${have.has(c.key) ? 'disabled' : pre.has(c.key) ? 'checked' : ''}>
      ${artOf(c)}<span>${esc(c.name)}<small>${have.has(c.key) ? '이미 추가했어요' : c.fee ? `연회비 ${won(c.fee)}` : '연회비 없음'}</small></span></label>
      ${have.has(c.key) ? '' : `<label data-issued ${pre.has(c.key) ? '' : 'hidden'}>발급월 <small>모르면 비워 두세요.</small><input type="month" name="issued-${c.key}" placeholder="2026-11"></label>`}`).join('')}
    <div class="actions"><button class="main">추가</button><button type="button" data-act="close">취소</button></div></form>`);
}

function openLink(method) {
  const have = new Set(state.cards.map((c) => c.catalog));
  const option = (value, name, hint) => `<label class="check"><input type="radio" name="to" value="${esc(value)}" required><span>${esc(name)}<small>${hint}</small></span></label>`;
  openSheet(`<form data-form="link" data-method="${esc(method)}"><h2>어떤 카드인가요?</h2><p>${esc(method)}</p>
    ${state.cards.map((c) => option(`card:${c.id}`, c.name, '이미 추가한 카드에 연결')).join('')}
    ${CATALOG.filter((c) => !have.has(c.key)).map((c) => option(`catalog:${c.key}`, c.name, '혜택 조건을 자동으로 채워요')).join('')}
    ${option('new', '목록에 없는 카드', '조건을 직접 입력해요')}
    <div class="actions"><button class="main">다음</button><button type="button" data-act="close">취소</button></div></form>`);
}

/** 뱅크샐러드의 결제수단 이름이 카드 이름과 맞으면 자동으로 연결한다. */
const linkMethods = (cards, methods) => cards.map((c) => ({
  ...c, methods: [...c.methods, ...methods.filter((m) => cards.find((x) => matchesAlias(x, m)) === c)],
}));

function openSms() {
  if (state.demo) return toast('예시를 먼저 지워 주세요.');
  if (!state.cards.length) return toast('관리 화면에서 카드를 먼저 등록해 주세요.');
  openSheet(`<form data-form="sms"><h2>결제 문자 붙여넣기</h2>
    <label>카드 승인 문자<small>여러 개를 한 번에 붙여넣어도 돼요.</small><textarea name="text" rows="8" required></textarea></label>
    <div id="sms-found"></div>
    <div class="actions"><button class="main">기록하기</button><button type="button" data-act="close">취소</button></div></form>`);
}

function renderSms(text) {
  const { items, failed } = parseSms(text, today());
  $('#sms-found').innerHTML = items.map((x, i) => {
    const known = state.cards.find((c) => x.tag && c.smsTags?.includes(x.tag));
    return `<fieldset><legend>${esc(x.name)}</legend><p class="num">${md(x.date)} ${x.time} · ${x.amount < 0 ? '취소 ' : ''}${won(Math.abs(x.amount))}</p>
      <label>${esc(x.tag || '카드')}<select name="card${i}" required>${known ? '' : '<option value="">어떤 카드인지 골라 주세요</option>'}
      ${state.cards.map((c) => `<option value="${esc(c.id)}" ${c === known ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label></fieldset>`;
  }).join('') + (failed ? `<p class="warn">${failed}건은 승인 문자로 읽지 못했어요.</p>` : '');
}

function openReport(id) {
  const card = state.cards.find((c) => c.id === id), m = pastMonth || thisMonth();
  openSheet(`<form data-form="report" data-id="${esc(id)}"><h2>실적 맞추기</h2>
    <p>${esc(card.name)}</p>
    <p class="mute">카드사 앱에 나온 실적 인정 금액을 넣으면 그 금액으로 계산해요. 이후 결제는 자동으로 더해요. 비우면 내역으로 계산해요.</p>
    ${[m, shiftMonth(m, -1)].map((x) => `<label>${monthName(x)} 실적<input name="${x}" value="${card.reported?.[x]?.amount ?? ''}" placeholder="비워 두면 내역으로 계산" inputmode="numeric" autocomplete="off"></label>`).join('')}
    <p class="warn" data-error></p>
    <div class="actions"><button class="main">저장</button><button type="button" data-act="close">취소</button></div></form>`);
}

function showTxs(id) {
  const month = pastMonth || thisMonth(), when = pastMonth ? monthName(month) : '이번 달';
  const s = statuses(month).find((x) => x.card.id === id);
  const counts = (t) => countsForPerformance(s.card, t, state.overrides);
  const out = s.txs.filter((t) => !counts(t));
  const byMethod = new Map(s.card.methods.map((m) => [m, 0]));
  for (const t of s.txs.filter((x) => !x.transfer)) {
    const m = t.method || '직접 기록';
    byMethod.set(m, (byMethod.get(m) ?? 0) + t.amount);
  }
  openSheet(`<h2>${esc(s.card.name)} ${when} 내역</h2>
    ${s.card.reported?.[month] ? '<p class="warn">카드사 앱 금액으로 맞춘 달이에요. 금액을 넣기 전의 결제는 체크를 바꿔도 실적이 그대로예요.</p>' : ''}
    <p class="mute">연결된 결제수단: ${[...byMethod].map(([m, n]) => `${esc(m)} ${won(n)}`).join(' / ') || '없음'}</p>
    ${out.length ? `<p><b>실적에서 뺀 결제 ${out.length}건, ${won(out.reduce((n, t) => n + t.amount, 0))}</b>을 맨 위에 모았어요.</p>` : ''}
    <p class="mute">체크한 결제만 실적에 들어가요. 카드사 앱과 다르면 직접 바꾸세요. 초록색은 계산된 혜택이에요.</p>
    ${s.txs.length ? [...out.toReversed(), ...s.txs.filter(counts).toReversed()].map((t) => `<label class="check"><input type="checkbox" data-tx="${esc(txKey(t))}" ${counts(t) ? 'checked' : ''}>
      <span>${esc(t.name)}<small>${md(t.date)} · ${won(t.amount)} · ${t.manual ? '직접 기록' : esc(t.cat)}</small>
      ${t.fx ? `<small>${esc(t.fx)} 결제, 원화는 어림한 금액이에요</small>` : ''}${t.transfer ? '<small class="warn">뱅크샐러드가 이체로 분류했어요. 카드 결제가 맞으면 체크하세요.</small>' : ''}
      ${(s.gainsByTx.get(t) || []).map((g) => `<small class="gain">${esc(g.name)} ${won(g.got)}</small>`).join('')}</span></label>
      ${t.manual ? `<button class="link danger" data-act="drop-tx" data-tx-id="${esc(t.id)}" data-id="${esc(id)}">이 기록 지우기</button>` : ''}`).join('') : `<p>${when} 결제가 없어요.</p>`}
    <div class="actions"><button data-act="close">닫기</button></div>`);
}

/* ---------- 가계부 입력창 ---------- */

const meter = (v, max, over) => `<div class="bar ${over ? 'over' : ''}"><i style="width:${Math.max(0, Math.min(100, (v / max) * 100))}%"></i></div>`;
let listing = { kind: 'spend', cat: '' }; // 마지막으로 연 내역 목록. 분류를 고친 뒤 여기로 돌아온다

function openEntries() {
  const { kind, cat } = listing, month = pastMonth || thisMonth();
  openSheet(`<h2>${monthName(month)} ${esc(cat) || (kind === 'income' ? '수입' : '지출')}</h2>
    <p class="mute">누르면 분류를 바꿀 수 있어요.</p>
    <input id="find" type="search" placeholder="가게 이름이나 분류로 찾기" aria-label="내역 찾기" autocomplete="off">
    <div id="found"></div><div class="actions"><button data-act="close">닫기</button></div>`);
  renderEntries('');
}

function renderEntries(text) {
  const { kind, cat } = listing, q = text.trim().toLowerCase();
  const found = inMonth(entries(state)[kind], pastMonth || thisMonth())
    .filter((t) => (!cat || t.label === cat) && (!q || `${t.name} ${t.label}`.toLowerCase().includes(q))).toReversed();
  const from = (t) => t.method || state.cards.find((c) => c.id === t.cardId)?.name || '현금·기타';
  $('#found').innerHTML = found.length ? `<p>${found.length}건, <b>${won(sum(found))}</b></p><ul class="list panel">${found.map((t) => `<li><button class="entry" data-act="entry" data-key="${esc(t.key)}">
    <div class="row"><span>${esc(t.name)}</span><span class="num">${won(t.amount)}</span></div>
    <span class="mute">${md(t.date)} · ${esc(t.label)} · ${esc(from(t))}${t.manual ? ' · 직접 기록' : ''}</span></button></li>`).join('')}</ul>` : '<p>내역이 없어요.</p>';
}

/** 기본 분류에 지금 쓰고 있는 분류를 더한다. */
const catNames = (kind) => [...new Set([...(kind === 'income' ? INCOME_CATS : SPEND_CATS), ...entries(state)[kind].map((t) => t.label)])].filter((c) => c !== SKIP);
const catOptions = (kind, now) => catNames(kind).map((c) => `<option ${c === now ? 'selected' : ''}>${esc(c)}</option>`).join('');

function openEntry(key) {
  const all = entries(state)[listing.kind], t = all.find((x) => x.key === key), same = all.filter((x) => x.name === t.name);
  openSheet(`<form data-form="entry" data-key="${esc(key)}"><h2>분류 바꾸기</h2>
    <p><b>${esc(t.name)}</b><br>${md(t.date)} ${esc(t.time)} · ${won(t.amount)}</p>
    <label>분류<select name="cat">${catOptions(listing.kind, t.label)}<option ${t.label === SKIP ? 'selected' : ''}>${SKIP}</option></select></label>
    <label>새 분류 만들기<small>목록에 없을 때만 적어요.</small><input name="fresh" maxlength="20" autocomplete="off"></label>
    <label class="check"><input type="checkbox" name="all" ${new Set(same.map((x) => x.label)).size === 1 ? 'checked' : ''}><span>이 가게는 모두 이 분류로<small>지금까지 ${same.length}건과 앞으로 올릴 내역에도 적용해요.</small></span></label>
    <p class="mute">가계부에서만 바뀌고 카드 실적과 혜택 계산은 그대로예요. "${SKIP}"는 돌려받은 돈처럼 내 지출이 아닌 것에 쓰세요.</p>
    <div class="actions"><button class="main">저장</button><button type="button" data-act="back-entries">목록으로</button>
    ${t.manual ? `<button type="button" class="danger" data-act="drop-entry" data-id="${esc(t.id)}">기록 삭제</button>` : ''}</div></form>`);
}

function openAdd() {
  if (state.demo) return toast('예시를 먼저 지워 주세요.');
  const date = pastMonth ? `${pastMonth}-01` : today();
  openSheet(`<form data-form="add"><h2>직접 기록</h2>
    <p class="mute">현금처럼 뱅크샐러드에 없는 것만 적으면 돼요.</p>
    <fieldset><legend>종류</legend><label class="check"><input type="radio" name="kind" value="spend" checked>지출</label><label class="check"><input type="radio" name="kind" value="income">수입</label></fieldset>
    <label>금액<input name="amount" inputmode="decimal" placeholder="15000이나 1만5천" required autocomplete="off"></label>
    <label>내용<input name="name" placeholder="시장, 축의금, 용돈" required maxlength="40" autocomplete="off"></label>
    <label>날짜<input type="date" name="date" value="${date}" max="${today()}" required></label>
    <label data-spend>분류<select name="spendCat">${catOptions('spend', '미분류')}</select></label>
    <label data-spend>결제 방법<small>카드를 고르면 그 카드 실적에도 들어가고, 나중에 올린 파일에 그 기간이 있으면 파일 내용으로 바뀌어요.</small><select name="card"><option value="">현금·기타</option>${state.cards.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select></label>
    <p class="mute">수입의 분류는 저장한 뒤 수입 내역에서 바꿀 수 있어요.</p>
    <p class="warn" data-error></p>
    <div class="actions"><button class="main">저장</button><button type="button" data-act="close">취소</button></div></form>`);
}

function openBudget() {
  const { spend } = entries(state), months = [1, 2, 3].map((n) => shiftMonth(thisMonth(), -n)).filter((m) => inMonth(spend, m).length);
  const recent = months.flatMap((m) => inMonth(spend, m)), avg = (n) => (months.length ? `최근 ${months.length}달 평균 ${won(Math.max(0, n) / months.length)}` : '');
  const used = new Map(byCategory(recent).map((c) => [c.cat, c.amount])), b = state.budget || {};
  openSheet(`<form data-form="budget"><h2>한 달 예산</h2><p class="mute">비워 두면 예산 없이 쓴 돈만 보여요.</p>
    <label>전체<small>${avg(sum(recent))}</small><input name="total" value="${b.total || ''}" placeholder="예: 300만" autocomplete="off"></label>
    ${catNames('spend').sort((x, y) => (used.get(y) || 0) - (used.get(x) || 0)).map((c) => `<label>${esc(c)}<small>${avg(used.get(c) || 0)}</small><input name="cat:${esc(c)}" value="${b.cats?.[c] || ''}" autocomplete="off"></label>`).join('')}
    <p class="warn" data-error></p>
    <div class="actions"><button class="main">저장</button><button type="button" data-act="close">취소</button></div></form>`);
}

/* ---------- 저장 ---------- */

class InputError extends Error {}
function showError(form, message) {
  const box = $('[data-error]', form);
  box.textContent = message;
  box.scrollIntoView({ block: 'center' });
}
const money = (s, label) => {
  const n = parseWon(s);
  if (Number.isNaN(n)) throw new InputError(`${label}: 금액을 읽지 못했어요. 300000이나 30만처럼 적어 주세요.`);
  return n;
};
const moneyList = (s, label) => {
  const a = parseWonList(s);
  if (a.some(Number.isNaN)) throw new InputError(`${label}: 금액을 읽지 못했어요. 30만, 60만처럼 적어 주세요.`);
  return a;
};

const monthOf = (v) => (/^\d{4}-(0[1-9]|1[0-2])$/.test(v) ? v : '');

function readCard(form) {
  const f = new FormData(form);
  const tiers = moneyList(f.get('tiers'), '전월실적 구간');
  if (tiers.some((t, i) => i && t <= tiers[i - 1])) throw new InputError('전월실적 구간은 작은 금액부터 적어 주세요.');
  return {
    ...state.cards.find((c) => c.id === form.dataset.id), // 화면에 없는 정보(문자 표시, 목록 번호)는 그대로 둔다
    id: form.dataset.id || newId(), name: f.get('name').trim(), note: f.get('note').trim(),
    methods: f.getAll('method'), tiers, totalCaps: moneyList(f.get('totalCaps'), '카드 전체 월 한도'),
    exclude: words(f.get('exclude')), graceUntil: monthOf(f.get('graceUntil')), issued: monthOf(f.get('issued')),
    promoUntil: monthOf(f.get('promoUntil') || ''), image: f.get('image') || '', fee: money(f.get('fee'), '연회비'), feeMonth: +f.get('feeMonth') || null,
    benefits: [...form.querySelectorAll('[data-benefit]')].map((box) => {
      const g = (n) => $(`[name=${n}]`, box);
      const name = g('bname').value.trim(), type = g('type').value;
      const values = type === 'rate' ? g('value').value.split(/[,/\s%]+/).filter(Boolean).map(Number) : moneyList(g('value').value, name);
      const value = values.length > 1 ? values : values[0];
      if (!values.length || values.some((v) => !(v > 0) || (type === 'rate' && v > 100))) throw new InputError(`${name}: 할인 값을 확인해 주세요.`);
      const keywords = words(g('keywords').value);
      if (!keywords.length) throw new InputError(`${name}: 해당 가맹점이나 업종을 적어 주세요.`);
      return {
        id: box.dataset.id || newId(), name, type, value, keywords,
        minPay: money(g('minPay').value, name), perTx: money(g('perTx').value, name), caps: moneyList(g('caps').value, name),
        maxCount: parseInt(g('maxCount').value, 10) || null, noCount: g('noCount').checked, noPerf: g('noPerf').checked, outside: g('outside').checked,
        stack: g('stack').checked, group: box.dataset.group || '',
      };
    }),
  };
}

const blankCard = (method) => ({ name: method || '', methods: method ? [method] : [], tiers: [], totalCaps: [], exclude: words(DEFAULT_EXCLUDE), benefits: [] });

function addFromCatalog(keys, issuedOf, method) {
  const picked = CATALOG.filter((c) => keys.includes(c.key));
  const added = picked.map(({ key, events, art, promo, ...c }) => ({
    ...structuredClone(c), id: newId(), catalog: key, methods: method ? [method] : [], graceUntil: '', issued: issuedOf(key), feeMonth: null,
    benefits: c.benefits.map((b) => ({ ...structuredClone(b), id: newId() })),
  }));
  const events = picked.flatMap((c) => c.events || []).filter((e) => !state.events.some((x) => x.title === e.title));
  const cards = linkMethods([...state.cards, ...added], unregistered().map(([m]) => m).filter((m) => m !== method));
  return save({ cards, events: [...state.events, ...events.map((e) => ({ ...e, id: newId() }))] });
}

const upsert = (arr, item) => (arr.some((x) => x.id === item.id) ? arr.map((x) => (x.id === item.id ? item : x)) : [...arr, item]);

async function shareFile(name, type, text) {
  const file = new File([text], name, { type });
  if (navigator.maxTouchPoints > 0 && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

const forms = {
  entry(form) {
    const all = entries(state)[listing.kind], t = all.find((x) => x.key === form.dataset.key);
    const cat = form.fresh.value.trim() || form.cat.value;
    if (save({ cats: setCategory(state.cats, t, cat, form.all.checked, all.filter((x) => x.name === t.name)) })) openEntries();
  },
  add(form) {
    try {
      const f = new FormData(form), amount = money(f.get('amount'), '금액'), income = f.get('kind') === 'income', now = new Date();
      if (!amount) throw new InputError('금액을 적어 주세요.');
      const date = f.get('date'), time = date === today() ? `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}` : '12:00';
      const item = { id: newId(), manual: true, date, time, name: f.get('name').trim(), cat: income ? '미분류' : f.get('spendCat'), sub: '', amount, method: '' };
      const sorted = (list) => list.sort((a, b) => (a.date + a.time < b.date + b.time ? -1 : 1));
      if (!save(income ? { incomes: sorted([...(state.incomes || []), item]) } : { txs: sorted([...state.txs, { ...item, cardId: f.get('card') }]) })) return;
      sheet.close();
      toast(`${income ? '수입' : '지출'} ${won(amount)}을 기록했어요.`);
    } catch (e) {
      if (!(e instanceof InputError)) throw e;
      showError(form, e.message);
    }
  },
  budget(form) {
    try {
      const cats = {};
      let total = null;
      for (const [name, v] of new FormData(form)) {
        const n = money(v, name === 'total' ? '전체' : name.slice(4));
        if (name === 'total') total = n;
        else if (n) cats[name.slice(4)] = n;
      }
      if (save({ budget: { total, cats } })) sheet.close();
    } catch (e) {
      if (!(e instanceof InputError)) throw e;
      showError(form, e.message);
    }
  },
  async import(form) {
    const button = $('button', form), file = form.file.files[0];
    button.disabled = true;
    button.textContent = '읽는 중';
    try {
      const { txs: read, incomes, foreign } = await importFile(await file.arrayBuffer(), form.password.value);
      const isCard = (m) => state.cards.some((c) => c.methods.includes(m) || matchesAlias(c, m)) || CATALOG.some((c) => matchesAlias(c, m));
      const txs = read.filter((t) => !t.transfer || isCard(t.method));
      if (!txs.length) throw new Error('파일에 지출 내역이 없어요.');
      const base = state.demo ? { ...EMPTY, demo: false } : {};
      const old = state.demo ? [] : state.txs, seen = new Set(old.map((t) => t.method));
      const fresh = [...new Set(txs.map((t) => t.method))].filter((m) => m && !seen.has(m) && !state.cards.some((c) => c.methods.includes(m)));
      const cards = state.demo ? [] : linkMethods(state.cards, fresh);
      if (!save({ ...base, cards, txs: mergeImport(old, txs, cards), incomes: mergeIncomes(state.demo ? [] : state.incomes || [], incomes, txs), importedAt: today() })) return;
      if (tab !== 'ledger') tab = 'home';
      pastMonth = '';
      render();
      scrollTo(0, 0);
      toast(`결제 ${txs.length.toLocaleString()}건을 읽었어요.${foreign ? ` 환율을 모르는 외화 ${foreign}건은 뺐어요.` : ''}`);
      if (suggested().size) openCatalog();
    } catch (e) {
      toast(e.message);
      if (e instanceof PasswordError) form.password.focus();
    } finally {
      button.disabled = false;
      button.textContent = '올리기';
    }
  },
  catalog(form) {
    const f = new FormData(form), keys = f.getAll('key');
    if (!keys.length) return toast('추가할 카드를 골라 주세요.');
    if (addFromCatalog(keys, (key) => monthOf(f.get(`issued-${key}`)))) {
      sheet.close();
      toast(`카드 ${keys.length}장을 추가했어요.`);
    }
  },
  link(form) {
    const { method } = form.dataset, to = form.to.value;
    if (to === 'new') return editCard(blankCard(method));
    const [kind, id] = to.split(':');
    const ok = kind === 'catalog' ? addFromCatalog([id], () => '', method)
      : save({ cards: state.cards.map((c) => (c.id === id ? { ...c, methods: [...c.methods, method] } : c)) });
    if (ok) { sheet.close(); toast('카드를 연결했어요.'); }
  },
  card(form) {
    try {
      const card = readCard(form);
      if (save({ cards: upsert(state.cards, card) })) sheet.close();
    } catch (e) {
      if (!(e instanceof InputError)) throw e;
      showError(form, e.message);
    }
  },
  sms(form) {
    const { items } = parseSms(form.text.value, today());
    if (!items.length) return toast('읽을 수 있는 승인 문자가 없어요.');
    const txs = [...state.txs], tags = {};
    let added = 0;
    items.forEach(({ tag, ...x }, i) => {
      const card = state.cards.find((c) => c.id === form[`card${i}`].value);
      if (tag) tags[tag] = card.id;
      if (alreadyLogged(card, txs, x)) return;
      txs.push({ ...x, ...describePlace(x.name, state.txs), id: newId(), manual: true, sms: true, cardId: card.id, method: '' });
      added++;
    });
    txs.sort((a, b) => (a.date + a.time < b.date + b.time ? -1 : 1));
    // 문자의 카드 표시를 카드에 기억해 두고 다음부터 자동으로 고른다.
    const cards = state.cards.map((c) => ({
      ...c, smsTags: [...(c.smsTags || []).filter((t) => !(t in tags)), ...Object.keys(tags).filter((t) => tags[t] === c.id)],
    }));
    if (!save({ txs, cards })) return;
    sheet.close();
    const skipped = items.length - added;
    toast(`${added}건을 기록했어요.${skipped ? ` 이미 있는 ${skipped}건은 뺐어요.` : ''}`);
  },
  yearly(form) {
    try {
      const f = new FormData(form);
      const cards = state.cards.map((c) => ({ ...c, extra: money(f.get(c.id), c.name) || 0 }));
      if (save({ cards })) openYearly();
    } catch (e) {
      if (!(e instanceof InputError)) throw e;
      showError(form, e.message);
    }
  },
  report(form) {
    const card = state.cards.find((c) => c.id === form.dataset.id), reported = { ...card.reported }, d = new Date();
    const at = `${today()}${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    try {
      for (const [m, v] of new FormData(form)) {
        const amount = money(v, `${monthName(m)} 실적`);
        if (amount === null) delete reported[m];
        else if (reported[m]?.amount !== amount || form.elements[m].dataset.touched) reported[m] = { amount, at };
      }
    } catch (e) {
      if (!(e instanceof InputError)) throw e;
      showError(form, e.message);
      return;
    }
    if (save({ cards: upsert(state.cards, { ...card, reported }) })) sheet.close();
  },
  event(form) {
    const f = new FormData(form);
    const item = { id: form.dataset.id || newId(), title: f.get('title').trim(), kind: f.get('kind'), date: f.get('date') };
    if (save({ events: upsert(state.events, item) })) sheet.close();
  },
};

const acts = {
  tab: (b) => { tab = b.dataset.tab; pastMonth = ''; render(); scrollTo(0, 0); },
  month: (b) => { pastMonth = b.dataset.month < thisMonth() ? b.dataset.month : ''; render(); scrollTo(0, 0); },
  report: (b) => openReport(b.dataset.id),
  yearly: openYearly,
  hide: (b) => save({ hidden: [...state.hidden, b.dataset.method] }),
  unhide: () => save({ hidden: [] }),
  demo: () => save(demoState(today())),
  'clear-demo': () => save({ ...EMPTY, demo: false }),
  quick: (b) => { query = b.dataset.q; $('#q').value = query; renderResult(); },
  txs: (b) => showTxs(b.dataset.id),
  sms: openSms,
  entries: (b) => { listing = { kind: b.dataset.kind, cat: b.dataset.cat }; openEntries(); },
  entry: (b) => openEntry(b.dataset.key),
  'back-entries': openEntries,
  'drop-entry': (b) => {
    const keep = (t) => t.id !== b.dataset.id;
    if (confirm('이 기록을 지울까요?') && save({ txs: state.txs.filter(keep), incomes: state.incomes && state.incomes.filter(keep) })) openEntries();
  },
  'add-entry': openAdd,
  budget: openBudget,
  catalog: openCatalog,
  paid: (b) => {
    const card = state.cards.find((c) => c.id === b.dataset.id), now = new Date();
    const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const tx = { ...describePlace(query, state.txs), id: newId(), manual: true, cardId: card.id, method: '', date: today(), time, amount: parseWon(amountText) };
    query = ''; amountText = '';
    if (save({ txs: [...state.txs, tx] })) toast(`${card.name}에 ${won(tx.amount)}을 기록했어요.`);
  },
  'drop-tx': (b) => { if (save({ txs: state.txs.filter((t) => t.id !== b.dataset.txId) })) showTxs(b.dataset.id); },
  'edit-card': (b) => editCard(state.cards.find((c) => c.id === b.dataset.id)),
  'new-card': (b) => editCard(blankCard(b.dataset.method)),
  'link-method': (b) => openLink(b.dataset.method),
  'add-benefit': () => $('#benefits').insertAdjacentHTML('beforeend', benefitFields()),
  'drop-image': (b) => { b.form.elements.image.value = ''; $('[data-image]', b.form).value = ''; $('[data-preview]', b.form).innerHTML = ''; },
  'drop-benefit': (b) => b.closest('fieldset').remove(),
  'delete-card': (b) => {
    if (confirm('이 카드와 혜택 설정을 삭제할까요?') && save({ cards: state.cards.filter((c) => c.id !== b.form.dataset.id) })) sheet.close();
  },
  'new-event': () => editEvent(),
  'edit-event': (b) => editEvent(state.events.find((e) => e.id === b.dataset.id)),
  'delete-event': (b) => { if (save({ events: state.events.filter((e) => e.id !== b.form.dataset.id) })) sheet.close(); },
  close: () => sheet.close(),
  ics: () => shareFile('card-benefits.ics', 'text/calendar',
    toIcs(upcoming(state.cards, state.events, today()).filter((x) => x.days >= 0), new Date().toISOString().replace(/[-:]|\.\d+/g, ''))),
  backup: () => shareFile(`card-benefits-${today()}.json`, 'application/json', JSON.stringify(state)),
  restore: () => $('#restore').click(),
  wipe: () => { if (confirm('카드, 결제내역, 일정을 이 기기에서 모두 지울까요? 되돌릴 수 없어요.')) save({ ...EMPTY, demo: false }); },
};

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (b) acts[b.dataset.act](b);
});
sheet.addEventListener('input', (e) => { e.target.dataset.touched = '1'; if (!e.target.dataset.tx && e.target.id !== 'find' && !['catalog', 'link'].includes(e.target.form?.dataset.form)) edited = true; });
sheet.addEventListener('click', (e) => {
  const r = sheet.getBoundingClientRect();
  const outside = e.target === sheet && (e.clientY < r.top || e.clientY > r.bottom || e.clientX < r.left || e.clientX > r.right);
  if (outside && !edited) sheet.close();
});
document.addEventListener('submit', (e) => {
  e.preventDefault();
  forms[e.target.dataset.form](e.target);
});
document.addEventListener('input', (e) => {
  if (e.target.form?.dataset.form === 'sms' && e.target.name === 'text') { renderSms(e.target.value); return; }
  if (e.target.id === 'find') { renderEntries(e.target.value); return; }
  if (e.target.id === 'q') query = e.target.value;
  else if (e.target.id === 'amt') amountText = e.target.value;
  else return;
  renderResult();
});
document.addEventListener('change', async (e) => {
  if (e.target.form?.dataset.form === 'catalog' && e.target.name === 'key') {
    e.target.closest('label').nextElementSibling.hidden = !e.target.checked;
  } else if (e.target.matches('[data-image]') && e.target.files[0]) {
    const { form } = e.target, submit = $('button.main', form);
    submit.disabled = true;
    try {
      const src = await shrinkImage(e.target.files[0]);
      form.elements.image.value = src;
      $('[data-preview]', form).innerHTML = imagePreview(src);
    } catch {
      toast('이미지를 읽지 못했어요. 다른 그림으로 해 보세요.');
    } finally {
      submit.disabled = false;
    }
  } else if (e.target.dataset.tx) {
    save({ overrides: { ...state.overrides, [e.target.dataset.tx]: e.target.checked } });
  } else if (e.target.id === 'restore' && e.target.files[0]) {
    try {
      const data = JSON.parse(await e.target.files[0].text());
      if (data.v !== 1 || ![data.cards, data.txs, data.events].every(Array.isArray)) throw new Error();
      if (confirm('지금 데이터를 백업 내용으로 바꿀까요?') && save({ ...EMPTY, demo: false, ...data, cards: data.cards.map(fixOldCard) })) toast('백업을 불러왔어요.');
    } catch {
      toast('이 앱의 백업 파일이 아니에요.');
    }
  }
});
document.addEventListener('visibilitychange', () => { if (!document.hidden && !sheet.open && tab === 'home') render(); });

render();
navigator.storage?.persist?.();
navigator.serviceWorker?.register('sw.js').catch(() => {}); // 실패해도 오프라인 기능만 빠진다
