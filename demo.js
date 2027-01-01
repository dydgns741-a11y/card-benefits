// 둘러보기용 가상 데이터. 실제 카드 상품의 혜택이 아니다.
import { shiftMonth } from './core.js';

export function demoState(today) {
  const month = today.slice(0, 7), prev = shiftMonth(month, -1);
  const day = (d) => `${month}-${String(Math.min(d, +today.slice(8, 10))).padStart(2, '0')}`;
  const tx = (date, name, cat, amount, method) => ({ date, time: '12:00', name, cat, sub: '', amount, method });
  const A = '예시 생활카드', B = '예시 주유카드';
  const base = { totalCaps: [], graceUntil: '', exclude: ['관리비', '상품권'] };
  return {
    v: 1, demo: true, importedAt: today, overrides: {},
    cards: [
      { ...base, id: 'demo-a', name: A, methods: [A], tiers: [300000, 600000], fee: 15000, feeMonth: +shiftMonth(month, 1).slice(5),
        benefits: [
          { id: 'a1', name: '카페 50% 할인', keywords: ['카페', '스타벅스'], type: 'rate', value: 50, caps: [5000, 10000] },
          { id: 'a2', name: '마트 10% 할인', keywords: ['마트', '이마트'], type: 'rate', value: 10, minPay: 30000, caps: [10000, 20000] },
        ] },
      { ...base, id: 'demo-b', name: B, methods: [B], tiers: [400000], fee: 20000, feeMonth: 6,
        benefits: [{ id: 'b1', name: '주유 5% 할인', keywords: ['주유', '충전소'], type: 'rate', value: 5, caps: [15000] }] },
    ],
    events: [{ id: 'demo-e', kind: '바우처', title: '예시 영화 쿠폰 만료', date: new Date(Date.parse(today) + 6 * 864e5).toISOString().slice(0, 10) }],
    incomes: [{ ...tx(`${month}-01`, '예시 회사', '급여', 2500000, '예시 통장') }, { ...tx(`${prev}-01`, '예시 회사', '급여', 2500000, '예시 통장') }],
    txs: [
      tx(`${prev}-05`, '이마트', '식비', 210000, A), tx(`${prev}-17`, '온라인몰', '쇼핑', 160000, A),
      tx(`${prev}-20`, '예시주유소', '자동차', 120000, B),
      tx(day(2), '스타벅스', '카페', 6800, A), tx(day(4), '이마트', '식비', 74000, A),
      tx(day(6), '아파트관리비', '주거', 182000, A), tx(day(8), '예시주유소', '자동차', 70000, B),
      tx(day(10), '온라인몰', '쇼핑', 139000, A),
    ],
  };
}
