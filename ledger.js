// 가계부 계산. 카드 혜택 계산에는 영향을 주지 않는다. 화면과 저장소를 모르는 순수 함수만 둔다.
import { netCancellations, txKey } from './core.js';

export const SKIP = '합계에서 빼기';
export const SPEND_CATS = ['식사', '카페/간식', '술/유흥', '생활', '의복/미용', '주거/통신', '의료/건강', '문화/여가', '교통', '자동차', '여행/숙박', '교육', '경조사', '미분류'];
export const INCOME_CATS = ['급여', '금융수입', '앱테크', '용돈', '기타 수입', '미분류'];

const order = (a, b) => (a.date + a.time < b.date + b.time ? -1 : 1);
const nameKey = (t) => `${t.income ? 'in' : 'out'}|${t.name}`;
export const entryKey = (t) => `${t.income ? 'in' : 'out'}|${t.id || txKey(t)}`;

/** 직접 고른 분류가 있으면 그것을, 없으면 뱅크샐러드 분류를 쓴다. */
const labelOf = (cats, t) => cats?.one?.[entryKey(t)] ?? cats?.name?.[nameKey(t)] ?? (t.cat || '미분류');

const cache = new WeakMap(); // 저장할 때마다 state가 새로 만들어져서 그때만 다시 계산한다

/** 지출과 수입 목록. 이체는 빼고, 취소한 결제는 결제와 함께 지운다. */
export function entries(state) {
  if (cache.has(state)) return cache.get(state);
  const groups = new Map();
  for (const t of state.txs) {
    if (t.transfer && !state.overrides[txKey(t)]) continue;
    const k = t.method || t.cardId || '';
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(t);
  }
  const label = (t) => ({ ...t, label: labelOf(state.cats, t), key: entryKey(t) });
  const out = {
    spend: [...groups.values()].flatMap((g) => netCancellations(g.sort(order))).sort(order).map(label),
    income: (state.incomes || []).map((t) => label({ ...t, income: true })).sort(order),
  };
  cache.set(state, out);
  return out;
}

export const inMonth = (list, month, lastDay = 31) => list.filter((t) => t.date.startsWith(month) && +t.date.slice(8, 10) <= lastDay);
export const sum = (list) => list.reduce((n, t) => n + (t.label === SKIP ? 0 : t.amount), 0);

export function byCategory(list) {
  const map = new Map();
  for (const t of list) {
    const c = map.get(t.label) || { cat: t.label, amount: 0, count: 0 };
    c.amount += t.amount;
    c.count++;
    map.set(t.label, c);
  }
  return [...map.values()].sort((a, b) => (a.cat === SKIP) - (b.cat === SKIP) || b.amount - a.amount);
}

/** 분류를 바꾼다. 같은 이름에 모두 적용하면 하나씩 바꿔 둔 것은 지운다. */
export function setCategory(cats, entry, cat, all, same) {
  const one = { ...cats?.one }, name = { ...cats?.name };
  if (all) {
    name[nameKey(entry)] = cat;
    for (const t of same) delete one[t.key];
  } else {
    one[entry.key] = cat;
  }
  return { one, name };
}

/** 파일이 다루는 기간의 수입은 파일 내용으로 바꾸고, 직접 적은 수입은 남긴다. */
export function mergeIncomes(old, fresh, txs) {
  const dates = [...fresh, ...txs].map((t) => t.date).sort();
  return [...old.filter((t) => t.manual || t.date < dates[0] || t.date > dates.at(-1)), ...fresh].sort(order);
}
