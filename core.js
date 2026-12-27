// 실적, 혜택 한도, 카드 추천 계산. 화면과 저장소를 모르는 순수 함수만 둔다.

const norm = (s) => String(s ?? '').toLowerCase().replace(/\s+/g, '');
export const words = (s) => String(s ?? '').split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
/** CU, FLO처럼 짧은 영문은 다른 단어 속에서 걸리지 않게 앞뒤가 영문이 아닐 때만 맞는 것으로 본다. */
const hits = (list, text) => list.some((w) => {
  const k = norm(w);
  return /^[a-z]{1,3}$/.test(k) ? new RegExp(`(?<![a-z])${k}(?![a-z])`).test(text) : text.includes(k);
});
export const matchesAlias = (card, method) => hits(card.aliases || [], norm(method));
/** 카드사가 해외 가맹점을 "SHENZHEN CN"처럼 나라 코드로 끝나게 적는 것을 이용한다. */
const abroad = (name) => !/[가-힣]/.test(name) && /\s(?!KR$)[A-Z]{2}$/.test(String(name).trim());
const txText = (t) => norm(`${t.name}|${t.cat}|${t.sub}${abroad(t.name) ? '|해외' : ''}`).replace('지에스(gs)25', 'gs25');

export const txKey = (t) => [t.date, t.time, t.name, t.amount, t.method].join('|');

export const belongsTo = (card, t) => t.cardId === card.id || card.methods.includes(t.method);

/** 문자로 온 결제가 파일이나 버튼으로 이미 들어와 있는지 본다. 문자끼리는 시각까지 같아야 같은 결제다. */
export const alreadyLogged = (card, txs, x) => txs.some((t) => belongsTo(card, t)
  && t.date === x.date && t.amount === x.amount && (!t.sms || (t.time === x.time && t.name === x.name)));

export function parseWon(s) {
  const v = String(s ?? '').replace(/[,\s원]/g, '');
  if (!v) return null;
  const m = v.match(/^(?:(\d+(?:\.\d+)?)만)?(?:(\d+(?:\.\d+)?)천)?(\d+)?$/);
  if (!m) return NaN;
  return Math.round((+m[1] || 0) * 10000 + (+m[2] || 0) * 1000 + (+m[3] || 0));
}
export const parseWonList = (s) => String(s ?? '').split(/[,/]\s*(?!\d{3}(?!\d))|\s+/).filter(Boolean).map(parseWon);

export function shiftMonth(month, n) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

const DAYS_60 = 60 * 864e5;
const soonAfter = (paid, refund) => paid.date <= refund.date && Date.parse(refund.date) - Date.parse(paid.date) <= DAYS_60;

/** 취소 건은 같은 가맹점, 같은 금액의 앞선 결제와 짝지어 함께 지운다. 이름이 다르게 찍히면 60일 안의 같은 금액과 짝짓는다. 짝이 없으면 그대로 둔다. */
export function netCancellations(txs, pairs = []) {
  const out = [];
  for (const t of txs) {
    if (t.amount < 0) {
      const i = out.findLastIndex((o) => o.amount === -t.amount && o.name === t.name);
      if (i >= 0) { pairs.push({ paid: out.splice(i, 1)[0], refund: t }); continue; }
    } else {
      // 택시 선승인처럼 같은 날 취소가 파일에 먼저 적힌 경우
      const i = out.findIndex((o) => o.amount < 0 && o.amount === -t.amount && o.name === t.name && o.date === t.date);
      if (i >= 0) { out.splice(i, 1); continue; }
    }
    out.push(t);
  }
  for (const refund of out.filter((t) => t.amount < 0)) {
    const paid = out.findLast((o) => o.amount === -refund.amount && soonAfter(o, refund));
    if (!paid) continue;
    out.splice(out.indexOf(paid), 1);
    out.splice(out.indexOf(refund), 1);
    pairs.push({ paid, refund });
  }
  return out;
}

/** 일부만 환불된 결제: 이름이 이어지는 앞선 결제에서 환불액을 빼고 혜택을 계산한다. */
function partialRefunds(txs) {
  const back = new Map();
  for (const refund of txs) {
    if (refund.amount >= 0) continue;
    const name = norm(refund.name);
    const paid = txs.findLast((o) => o.amount - (back.get(o) || 0) > -refund.amount && soonAfter(o, refund)
      && (name.includes(norm(o.name)) || norm(o.name).includes(name)));
    if (paid) back.set(paid, (back.get(paid) || 0) - refund.amount);
  }
  return back;
}

/** "*"는 실적·적립 제외 항목이 아닌 모든 가맹점을 뜻한다. */
const covers = (card, b, text) => (b.keywords.includes('*') ? !hits(card.exclude, text) : hits(b.keywords, text));
const matching = (card, text, amount) => card.benefits.filter((b) => amount >= (b.minPay || 0) && covers(card, b, text));

/** 값이나 한도를 실적 구간별 목록에서 고른다. */
const byTier = (v, tier) => (Array.isArray(v) ? v[Math.min(Math.max(tier, 0), v.length - 1)] : v);

function rawBenefit(b, amount, tier) {
  const value = byTier(b.value, tier);
  const v = b.type === 'flat' ? Math.min(value, amount) : Math.floor((amount * value) / 100 + 1e-6);
  return b.perTx ? Math.min(v, b.perTx) : v;
}
const capAt = (caps, tier) => (caps?.length ? byTier(caps, tier) : Infinity);

/** 한도를 함께 쓰는 혜택(group)은 쓴 금액을 합쳐서 남은 한도를 구한다. */
const leftOf = (s, u) => u.cap - s.usage.reduce((n, x) => n + (x === u || (u.benefit.group && x.benefit.group === u.benefit.group) ? x.used : 0), 0);

/** 결제 한 건이 받는 혜택: 조건을 채운 첫 번째 기본 혜택 하나와, 더해서 받는(stack) 혜택 전부. */
function gainsFor(s, text, amount) {
  const found = matching(s.card, text, amount).map((b) => s.usage[s.card.benefits.indexOf(b)]);
  const active = found.filter((u) => u.active);
  const primary = active.find((u) => !u.benefit.stack);
  let room = s.totalCap - s.totalUsed;
  const items = active.filter((u) => u === primary || u.benefit.stack).map((u) => {
    const spent = u.benefit.maxCount && u.count >= u.benefit.maxCount;
    const left = u.benefit.outside ? leftOf(s, u) : Math.min(leftOf(s, u), room); // outside: 카드 전체 한도와 별개
    const got = spent ? 0 : Math.max(0, Math.min(rawBenefit(u.benefit, amount, s.tier), left));
    if (!u.benefit.outside) room -= got;
    return { u, got, why: spent ? '이번 달 횟수를 다 썼어요' : left <= 0 ? '이번 달 한도를 다 썼어요' : '' };
  });
  return { items, locked: found.find((u) => !u.active) };
}

export function countsForPerformance(card, t, overrides = {}) {
  const forced = overrides[txKey(t)];
  if (forced !== undefined) return forced;
  if (t.transfer) return false; // 뱅크샐러드가 이체로 분류한 카드 결제는 직접 체크해야 센다
  if (hits(card.exclude, txText(t))) return false;
  return !matching(card, txText(t), t.amount).some((b) => b.noCount);
}

/** 발급월부터 1년 단위로 채우는 연간 실적. */
function annualProgress(card, mine, month, overrides) {
  if (!card.annual?.length || !card.issued || card.issued > month) return null;
  let from = card.issued;
  while (shiftMonth(from, 12) <= month) from = shiftMonth(from, 12);
  const txs = mine.filter((t) => t.date.slice(0, 7) >= from && t.date.slice(0, 7) <= month);
  const spent = txs.reduce((n, t) => n + (countsForPerformance(card, t, overrides) ? t.amount : 0), 0);
  return { from, to: shiftMonth(from, 11), spent, next: card.annual.find((a) => spent < a.min) ?? null, done: card.annual.filter((a) => spent >= a.min) };
}

/** 프로모션이 끝난 달부터 기본 혜택으로 바꾼다. 사용자가 값을 고친 혜택은 건드리지 않는다. */
export function afterPromo(card, product, month) {
  const until = card.promoUntil || product?.promo?.until;
  if (!product?.promo || month <= until) return card;
  const terms = (b) => JSON.stringify([b.value, b.caps]);
  const benefits = card.benefits.flatMap((b) => {
    const next = product.promo.after[b.name], was = product.benefits.find((x) => x.name === b.name);
    if (next === undefined || !was || terms(was) !== terms(b)) return [b];
    return next ? [{ ...b, ...next }] : [];
  });
  return { ...card, benefits, promoEnded: until };
}

export function cardStatus(card, allTxs, month, overrides = {}) {
  const pairs = [];
  const mine = netCancellations(allTxs
    .filter((t) => belongsTo(card, t))
    .sort((a, b) => (a.date + a.time < b.date + b.time ? -1 : 1)), pairs);
  const refunded = partialRefunds(mine);
  const inMonth = (m) => mine.filter((t) => t.date.startsWith(m));
  // 카드사 앱에서 본 실적을 넣은 달은 그 금액에, 넣은 뒤의 결제만 더하고 넣은 뒤의 취소는 뺀다.
  const spent = (m) => {
    const r = card.reported?.[m];
    const undone = r ? pairs.reduce((n, { paid, refund }) => n + (paid.date.startsWith(m) && paid.date + paid.time <= r.at && refund.date + refund.time > r.at
      && countsForPerformance(card, paid, overrides) ? paid.amount : 0), 0) : 0;
    return inMonth(m).reduce((s, t) => s + (countsForPerformance(card, t, overrides) && !(r && t.date + t.time <= r.at) ? t.amount : 0), (r?.amount ?? 0) - undone);
  };

  const txs = inMonth(month);
  const prev = spent(shiftMonth(month, -1)), now = spent(month);
  const tierOf = (v) => card.tiers.findLastIndex((min) => v >= min);
  const graceUntil = card.graceUntil || (card.issued && card.graceMonths ? shiftMonth(card.issued, card.graceMonths) : '');
  const free = !card.tiers.length || month <= graceUntil;
  const tier = free ? Math.max(0, tierOf(prev)) : tierOf(prev);
  const usable = (b) => tier >= 0 || b.noPerf;

  const usage = card.benefits.map((b) => ({ benefit: b, active: usable(b), cap: usable(b) ? capAt(b.caps, tier) : 0, used: 0, count: 0 }));
  const s = { card, tier, usage, totalCap: capAt(card.totalCaps, tier), totalUsed: 0, gainsByTx: new Map() };
  for (const t of txs) {
    if (t.amount <= 0 || (t.transfer && !overrides[txKey(t)])) continue;
    for (const { u, got } of gainsFor(s, txText(t), t.amount - (refunded.get(t) || 0)).items) {
      if (!got) continue;
      u.used += got; u.count++;
      s.gainsByTx.set(t, [...(s.gainsByTx.get(t) || []), { name: u.benefit.name, got }]);
      if (!u.benefit.outside) s.totalUsed += got;
    }
  }
  const nextMin = card.tiers.find((min) => now < min) ?? null;
  for (const u of usage) {
    const own = leftOf(s, u);
    u.spent = u.cap - own;
    u.left = u.benefit.outside ? own : Math.min(own, s.totalCap - s.totalUsed);
  }
  return { ...s, txs, prev, now, free, gained: usage.reduce((n, u) => n + u.used, 0), annual: annualProgress(card, mine, month, overrides), nextMin, toNext: nextMin === null ? 0 : nextMin - now, nextTier: tierOf(now) };
}

/** 검색어가 상호여도 업종 혜택을 찾도록 과거 결제의 분류를 함께 쓴다. */
export function describePlace(query, txs) {
  const q = norm(query);
  const seen = txs.findLast((t) => q && norm(t.name).includes(q));
  return { name: query.trim(), cat: seen?.cat ?? '', sub: seen?.sub ?? '' };
}

export function recommend(statuses, query, amount, txs) {
  const text = txText(describePlace(query, txs));
  return statuses.map((s) => {
    const { items, locked } = gainsFor(s, text, amount);
    const gain = items.reduce((n, x) => n + x.got, 0);
    const low = s.card.benefits.find((b) => covers(s.card, b, text) && amount < (b.minPay || 0));
    const why = [
      ...items.map((x) => (x.why ? `${x.u.benefit.name}: ${x.why}` : x.u.benefit.name)),
      ...(locked ? [`${locked.benefit.name}: ${s.gap ? '지난달 실적을 확인해야 알 수 있어요' : '지난달 실적이 부족해요'}`] : []),
      ...(!items.length && !locked && low ? [`${low.name}: 최소 결제금액 미만이에요`] : []),
    ].join(' + ') || '해당하는 혜택이 없어요';
    const counts = !hits(s.card.exclude, text) && !matching(s.card, text, amount).some((b) => b.noCount);
    return { status: s, gain, why, fills: counts && s.toNext > 0, reaches: counts && s.toNext > 0 && amount >= s.toNext };
  }).sort((a, b) => b.gain - a.gain || b.reaches - a.reaches || b.fills - a.fills || a.status.toNext - b.status.toNext);
}

/** 파일이 다루는 기간은 파일 내용으로 바꾼다. 직접 기록한 결제는 그 카드의 파일 속 마지막 결제보다 나중이거나, 파일에 그 카드가 없으면 남긴다. */
export function mergeImport(old, fresh, cards = []) {
  if (!fresh.length) return old;
  const dates = fresh.map((t) => t.date).sort();
  const from = dates[0], to = dates.at(-1);
  const lastAt = (id) => {
    const methods = cards.find((c) => c.id === id)?.methods ?? [];
    return fresh.filter((t) => methods.includes(t.method)).map((t) => t.date + t.time).sort().at(-1) ?? '';
  };
  return [...old.filter((t) => t.date < from || t.date > to || (t.manual && t.date + t.time > lastAt(t.cardId))), ...fresh]
    .sort((a, b) => (a.date + a.time < b.date + b.time ? -1 : 1));
}

export function upcoming(cards, events, today) {
  const year = +today.slice(0, 4), out = [];
  for (const c of cards) {
    const guess = !c.feeMonth && c.fee > 0 && !!c.issued; // 청구월을 모르면 발급월로 짐작한다
    const month = guess ? +c.issued.slice(5, 7) : c.feeMonth;
    if (!month) continue;
    const at = (y) => {
      const last = new Date(Date.UTC(y, month, 0)).getUTCDate();
      return `${y}-${String(month).padStart(2, '0')}-${String(Math.min(c.feeDay || 1, last)).padStart(2, '0')}`;
    };
    out.push({ id: `fee-${c.id}`, kind: '연회비', title: `${c.name} 연회비${guess ? ' (예상)' : ''}`, guess, amount: c.fee, date: at(year) >= today ? at(year) : at(year + 1) });
  }
  for (const e of events) out.push({ ...e, kind: e.kind || '이벤트', event: true });
  return out
    .map((x) => ({ ...x, days: Math.round((Date.parse(x.date) - Date.parse(today)) / 864e5) }))
    .sort((a, b) => a.days - b.days);
}

export function toIcs(items, stamp) {
  const e = (s) => String(s).replace(/\\/g, '\\\\').replace(/([,;])/g, '\\$1').replace(/\r?\n/g, '\\n');
  const compact = (d) => d.replaceAll('-', '');
  const next = (d) => new Date(Date.parse(d) + 864e5).toISOString().slice(0, 10);
  const alarm = (days) => ['BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:카드 혜택 알림', `TRIGGER:-P${days}D`, 'END:VALARM'];
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//card-benefits//KO',
    ...items.flatMap((x) => ['BEGIN:VEVENT', `UID:${x.id}-${x.date}@card-benefits`, `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${compact(x.date)}`, `DTEND;VALUE=DATE:${compact(next(x.date))}`,
      `SUMMARY:${e(`[${x.kind}] ${x.title}`)}`, ...alarm(7), ...alarm(1), 'END:VEVENT']),
    'END:VCALENDAR', ''].join('\r\n');
}
