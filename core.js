// 실적, 혜택 한도, 카드 추천 계산. 화면과 저장소를 모르는 순수 함수만 둔다.

const norm = (s) => String(s ?? '').toLowerCase().replace(/\s+/g, '');
export const words = (s) => String(s ?? '').split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
const hits = (list, text) => list.some((w) => text.includes(norm(w)));
const txText = (t) => norm(`${t.name}|${t.cat}|${t.sub}`);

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

/** 취소 건은 같은 가맹점, 같은 금액의 앞선 결제와 짝지어 함께 지운다. 짝이 없으면 그대로 둔다. */
export function netCancellations(txs) {
  const out = [];
  for (const t of txs) {
    if (t.amount < 0) {
      const i = out.findLastIndex((o) => o.amount === -t.amount && o.name === t.name);
      if (i >= 0) { out.splice(i, 1); continue; }
    }
    out.push(t);
  }
  return out;
}

const matchBenefit = (card, text, amount) =>
  card.benefits.find((b) => amount >= (b.minPay || 0) && hits(b.keywords, text));

function rawBenefit(b, amount) {
  const v = b.type === 'flat' ? Math.min(b.value, amount) : Math.floor((amount * b.value) / 100);
  return b.perTx ? Math.min(v, b.perTx) : v;
}

const capAt = (caps, tier) => (caps?.length ? caps[Math.min(Math.max(tier, 0), caps.length - 1)] : Infinity);

export function countsForPerformance(card, t, overrides = {}) {
  const forced = overrides[txKey(t)];
  if (forced !== undefined) return forced;
  if (hits(card.exclude, txText(t))) return false;
  return !matchBenefit(card, txText(t), t.amount)?.noCount;
}

export function cardStatus(card, allTxs, month, overrides = {}) {
  const mine = netCancellations(allTxs
    .filter((t) => belongsTo(card, t))
    .sort((a, b) => (a.date + a.time < b.date + b.time ? -1 : 1)));
  const inMonth = (m) => mine.filter((t) => t.date.startsWith(m));
  const spent = (m) => inMonth(m).reduce((s, t) => s + (countsForPerformance(card, t, overrides) ? t.amount : 0), 0);

  const txs = inMonth(month);
  const prev = spent(shiftMonth(month, -1)), now = spent(month);
  const tierOf = (v) => card.tiers.findLastIndex((min) => v >= min);
  const free = !card.tiers.length || (card.graceUntil && month <= card.graceUntil);
  const tier = free ? Math.max(0, tierOf(prev)) : tierOf(prev);
  const usable = (b) => tier >= 0 || b.noPerf;

  const usage = card.benefits.map((b) => ({ benefit: b, active: usable(b), cap: usable(b) ? capAt(b.caps, tier) : 0, used: 0, count: 0 }));
  const totalCap = capAt(card.totalCaps, tier);
  let totalUsed = 0;
  for (const t of txs) {
    if (t.amount <= 0) continue;
    const b = matchBenefit(card, txText(t), t.amount);
    const u = b && usage[card.benefits.indexOf(b)];
    if (!u?.active || (b.maxCount && u.count >= b.maxCount)) continue;
    const got = Math.min(rawBenefit(b, t.amount), u.cap - u.used, totalCap - totalUsed);
    if (got <= 0) continue;
    u.used += got; u.count++; totalUsed += got;
  }
  const nextMin = card.tiers.find((min) => now < min) ?? null;
  return { card, txs, prev, now, tier, free, usage, totalCap, totalUsed, nextMin, toNext: nextMin === null ? 0 : nextMin - now, nextTier: tierOf(now) };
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
    const matched = s.card.benefits.find((b) => hits(b.keywords, text));
    const b = matchBenefit(s.card, text, amount);
    let gain = 0, why = '해당하는 혜택이 없어요';
    if (matched && !b) why = `${matched.name}: 최소 결제금액 미만이에요`;
    if (b) {
      const u = s.usage[s.card.benefits.indexOf(b)];
      const left = Math.min(u.cap - u.used, s.totalCap - s.totalUsed);
      if (!u.active) why = `${b.name}: 지난달 실적이 부족해요`;
      else if (b.maxCount && u.count >= b.maxCount) why = `${b.name}: 이번 달 횟수를 다 썼어요`;
      else if (left <= 0) why = `${b.name}: 이번 달 한도를 다 썼어요`;
      else { gain = Math.min(rawBenefit(b, amount), left); why = b.name; }
    }
    const counts = !hits(s.card.exclude, text) && !b?.noCount;
    return { status: s, gain, why, fills: counts && s.toNext > 0, reaches: counts && s.toNext > 0 && amount >= s.toNext };
  }).sort((a, b) => b.gain - a.gain || b.reaches - a.reaches || b.fills - a.fills || a.status.toNext - b.status.toNext);
}

/** 파일이 다루는 기간은 파일 내용으로 바꾼다. 파일의 마지막 결제보다 나중에 직접 기록한 결제는 남긴다. */
export function mergeImport(old, fresh) {
  if (!fresh.length) return old;
  const dates = fresh.map((t) => t.date).sort();
  const from = dates[0], to = dates.at(-1);
  const lastAt = fresh.map((t) => t.date + t.time).sort().at(-1);
  return [...old.filter((t) => t.date < from || t.date > to || (t.manual && t.date + t.time > lastAt)), ...fresh]
    .sort((a, b) => (a.date + a.time < b.date + b.time ? -1 : 1));
}

export function upcoming(cards, events, today) {
  const year = +today.slice(0, 4), out = [];
  for (const c of cards) {
    if (!c.feeMonth) continue;
    const at = (y) => {
      const last = new Date(Date.UTC(y, c.feeMonth, 0)).getUTCDate();
      return `${y}-${String(c.feeMonth).padStart(2, '0')}-${String(Math.min(c.feeDay || 1, last)).padStart(2, '0')}`;
    };
    out.push({ id: `fee-${c.id}`, kind: '연회비', title: `${c.name} 연회비`, amount: c.fee, date: at(year) >= today ? at(year) : at(year + 1) });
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
