// 카드 상품 조건 목록. 공개된 안내를 2026-12-26에 확인해 옮겼다. 혜택은 바뀔 수 있다.

const EUR = 1428; // 2026-12-24 매매기준율
const POINT = 0.02 * EUR; // ALL 리워드 1포인트 = 0.02유로
const perPoint = (points) => Math.round(((points * POINT) / 3000) * 10000) / 100; // 3,000원당 포인트를 %로
const CAP_4000P = Math.round(4000 * POINT);

const COMMON = ['상품권', '기프트카드', '선불카드', '관리비', '임대료', '국세', '지방세', '등록금', '건강보험', '국민연금', '고용보험', '산재보험',
  '전기요금', '도시가스', '수도요금', '우편요금', '과태료', '범칙금', '연회비', '수수료', '현금서비스', '카드론'];

/** 처음에 잘못 넣은 제외 항목. 사용자가 손대지 않은 카드에서만 지운다. 테슬라는 내역에 영문으로 찍혀서 함께 넣는다. */
const SAMSUNG_TOLLS = ['하이패스', '통행료', '도로공사'];
const SAMSUNG_GAS = ['SK에너지', 'GS칼텍스']; // 주유까지 충전 할인으로 계산하던 항목
const same = (a, b) => [...a].sort().join() === [...b].sort().join();
export function fixOldCard(card) {
  const now = CATALOG.find((c) => c.key === card.catalog);
  if (card.catalog === 'hyundai-zero-ed2-point' && card.benefits.length === 2 && !card.benefits.some((b) => b.keywords.includes('식사'))) {
    return { ...card, benefits: now.benefits.map((b, i) => ({ ...structuredClone(b), id: `${card.id}-${i}` })), note: now.note };
  }
  if (card.catalog === 'kb-coupang-wow' && card.note?.includes('끝나면 적립률을 고쳐야 해요')) return { ...card, note: now.note };
  if (card.catalog !== 'samsung-id-ev') return card;
  const untouched = [...COMMON, ...SAMSUNG_TOLLS, '대중교통', '지하철', '버스', '택시', '납입금'].join() === card.exclude.join();
  const benefits = card.benefits.map((b) => {
    if (!b.keywords.includes('테슬라')) return b;
    const keywords = b.keywords.includes('Tesla') ? b.keywords : [...b.keywords, 'Tesla'];
    const fresh = now.benefits[0].keywords;
    return { ...b, keywords: same(keywords, [...fresh, ...SAMSUNG_GAS]) ? [...fresh] : keywords };
  });
  return { ...card, benefits, ...(untouched && { exclude: [...now.exclude], note: now.note }) };
}

export const CATALOG = [
  {
    key: 'woori-all-infinite', name: 'ALL 우리카드 Infinite', aliases: ['ALL우리카드'],
    art: { bg: 'linear-gradient(135deg,#14213f,#2f4678)', fg: '#e9d9ae', label: 'ALL',
      img: 'https://static.toss.im/assets/credit-card/25082002.png' },
    tiers: [500000], totalCaps: [], fee: 500000, graceMonths: 1,
    annual: [{ min: 10000000, reward: '다음 해 14,000포인트', value: Math.round(14000 * POINT) }, { min: 20000000, reward: '보너스 5,000포인트', value: Math.round(5000 * POINT) }],
    exclude: [...COMMON, '보육료', '유치원', '교통카드', '고속버스'],
    benefits: [
      { name: '아코르 호텔 5포인트', type: 'rate', value: perPoint(5), caps: [CAP_4000P], group: 'special',
        keywords: ['아코르', '앰배서더', '노보텔', '소피텔', '페어몬트', '이비스', '머큐어', '스위소텔'] },
      { name: '해외 3포인트', type: 'rate', value: perPoint(3), caps: [CAP_4000P], group: 'special', keywords: ['해외'] },
      { name: '국내 기본 1.3포인트', type: 'rate', value: perPoint(1.3), noPerf: true, keywords: ['*'] },
    ],
    note: `3,000원당 쌓이는 포인트를 1포인트 약 ${Math.round(POINT)}원(1유로 ${EUR.toLocaleString()}원)으로 계산했어요. 특별 적립은 월 4,000포인트까지예요.
전월실적 50만원이면 공항라운지 월 2회(연 10회), 인천공항 리무진 월 1회(연 4회), 골프 월 1회(연 4회)를 쓸 수 있어요.
2년 차부터 14,000포인트를 받으려면 전년도에 1,000만원, 보너스 5,000포인트까지 받으려면 2,000만원을 써야 해요.
출처: 토스 카드라운지. 우리카드 공식 페이지에서는 연회비만 확인했어요.`,
  },
  {
    key: 'samsung-id-ev', name: '삼성 iD EV 카드', aliases: ['iDEV', '후불하이패스'],
    art: { bg: 'linear-gradient(135deg,#1c6fd0,#38c1b4)', fg: '#ffffff', label: 'iD EV',
      img: 'https://static.toss.im/assets/credit-card/1797.png' },
    tiers: [300000, 600000], totalCaps: [], fee: 15000, graceMonths: 1,
    exclude: [...COMMON, '대중교통', '지하철', '버스', '택시', '납입금'],
    benefits: [
      { name: '전기차 충전', type: 'rate', value: [50, 70], caps: [20000, 30000],
        keywords: ['전기차', '환경부', '환경협회', '파워큐브', '테슬라', 'Tesla', '차지비', '지커넥트', '지에스커넥트', '일렉링크', '채비', '이피트', 'E-pit', '소프트베리', '에버온', '에스트래픽'] },
      { name: '하이패스·주차·대리 10%', type: 'rate', value: 10, caps: [5000], keywords: ['하이패스', '통행료', '도로공사', '케이엠파크', '카카오T대리', '대리운전'] },
      { name: '배달앱 10%', type: 'rate', value: 10, caps: [5000, 10000], keywords: ['배달의민족', '배민', '우아한형제들', '쿠팡이츠'] },
      { name: '스트리밍 20%', type: 'rate', value: 20, caps: [5000], keywords: ['넷플릭스', '웨이브', '티빙', '왓챠', '멜론', 'FLO'] },
      { name: '해외 1%', type: 'rate', value: 1, noPerf: true, keywords: ['해외'] },
    ],
    note: `하이패스 할인은 삼성후불하이패스카드로 낸 통행료에 적용돼서 두 카드를 하나로 묶었어요. 통행료는 실적에 넣어요. 2026년 12월 삼성카드 앱의 실적인정금액과 비교해 고친 기준이에요.
아파트 관리비에 포함된 충전요금은 할인되지 않아요. 배달과 스트리밍은 공식 앱이나 사이트에서 이 카드로 직접 결제해야 해요.
현대해상 다이렉트 자동차보험은 30만원 이상 결제하면 연 1회 3만원을 할인해 줘요.
출처: 토스 카드라운지, 아정당, 혜택창고. 삼성카드 공식 안내로는 확인하지 못했어요.`,
  },
  {
    key: 'kb-coupang-wow', name: '쿠팡 와우카드', aliases: ['와우카드'],
    art: { bg: 'linear-gradient(135deg,#b3262b,#5b1a4b)', fg: '#ffffff', label: 'WOW',
      img: 'https://d1c5n4ri2guedi.cloudfront.net/card/2609/card_img/51053/2609card_5.png' },
    tiers: [], totalCaps: [], fee: 20000, exclude: COMMON,
    benefits: [
      { name: '쿠팡·쿠팡이츠·쿠팡플레이 3.5%', type: 'rate', value: 3.5, caps: [35000], keywords: ['쿠팡'] },
      { name: '카페 추가 1%', type: 'rate', value: 1, caps: [10000], stack: true, keywords: ['카페', '스타벅스', '투썸', '메가엠지씨', '메가MGC', '메가커피'] },
      { name: '편의점 추가 1%', type: 'rate', value: 1, caps: [10000], stack: true, keywords: ['편의점', 'GS25', '지에스25', 'CU', '씨유', '세븐일레븐', '이마트24'] },
      { name: '해외 추가 1%', type: 'rate', value: 1, caps: [10000], stack: true, keywords: ['해외'] },
      { name: '모든 가맹점 1%', type: 'rate', value: 1, caps: [10000], keywords: ['*'] },
    ],
    events: [{ kind: '이벤트', title: '쿠팡 와우카드 적립 프로모션 종료', date: '2027-04-30' }],
    promo: { until: '2027-04', after: { // 끝난 뒤의 기본 적립. null이면 없어지는 혜택
      '쿠팡·쿠팡이츠·쿠팡플레이 3.5%': { name: '쿠팡·쿠팡이츠·쿠팡플레이 2%', value: 2, caps: [20000] },
      '카페 추가 1%': null, '편의점 추가 1%': null, '해외 추가 1%': null,
      '모든 가맹점 1%': { name: '모든 가맹점 0.2%', value: 0.2, caps: [2000] },
    } },
    note: `2026.11.1부터 2027.4.30까지는 프로모션 적립률이에요. 끝나면 기본 적립률(쿠팡 2% 월 2만원, 그 외 0.2% 월 2천원)로 자동으로 바뀌어요. 연장되면 혜택 수정에서 프로모션 종료월을 바꾸세요.
카페와 편의점 추가 적립은 매장에서 실물카드, KB Pay, 삼성페이로 결제할 때만 돼요. 네이버페이 등 다른 간편결제나 키오스크, 앱 결제는 실제보다 많이 계산될 수 있어요.
적립에서 빠지는 항목은 확인하지 못해서 일반적인 기준을 넣었어요.
출처: KB국민카드 이벤트 페이지, KB의 생각(2026.11.16).`,
  },
  {
    key: 'shinhan-narasarang-2026', name: '신한 나라사랑 체크', aliases: ['나라사랑'],
    art: { bg: 'linear-gradient(135deg,#4d5f3a,#8a9a62)', fg: '#ffffff', label: '나라사랑',
      img: 'https://www.shinhancard.com/pconts/images/contents/card/narasarang_front.png' },
    tiers: [100000, 200000, 500000, 700000, 1000000], totalCaps: [5000, 20000, 30000, 40000, 50000], fee: 0, graceMonths: 1,
    exclude: [...COMMON, '수신료', '납입금'],
    benefits: [
      { name: '군마트 20% (3만원 이상)', type: 'rate', value: 20, minPay: 30000, caps: [100000], group: 'px', noPerf: true, outside: true, keywords: ['군마트', '국군복지단', 'P.X.'] },
      { name: '군마트 20% (3만원 미만)', type: 'rate', value: 20, perTx: 1000, caps: [100000], group: 'px', noPerf: true, outside: true, keywords: ['군마트', '국군복지단', 'P.X.'] },
      { name: '고속버스·철도 10%', type: 'rate', value: 10, caps: [3000], keywords: ['고속버스', 'KTX', '코레일', '한국철도공사'] },
      { name: '카카오T 택시 10%', type: 'rate', value: 10, caps: [2000], keywords: ['카카오T', '카카오모빌리티'] },
      { name: '버스·지하철 20%', type: 'rate', value: 20, caps: [5000], keywords: ['지하철', '시내버스', '대중교통', '후불교통', '티머니'] },
      { name: '편의점 20%', type: 'rate', value: 20, perTx: 1000, maxCount: 5, caps: [5000], keywords: ['GS25', '지에스25', 'CU', '씨유'] },
      { name: '커피 5%', type: 'rate', value: 5, perTx: 2000, maxCount: 3, caps: [6000], keywords: ['스타벅스', '이디야', '메가엠지씨', '메가MGC', '메가커피', '폴바셋', '컴포즈', '매머드', '빽다방'] },
      { name: '배달의민족 5%', type: 'rate', value: 5, perTx: 1000, maxCount: 5, caps: [5000], keywords: ['배달의민족', '배민', '우아한형제들'] },
      { name: 'OTT 10%', type: 'rate', value: 10, caps: [5000], keywords: ['넷플릭스', '티빙', '유튜브', 'YouTube'] },
      { name: '무신사·29CM 10%', type: 'rate', value: 10, caps: [6000], keywords: ['무신사', '29CM'] },
      { name: '휴대폰 요금 5%', type: 'rate', value: 5, maxCount: 1, caps: [5000], keywords: ['휴대폰', '통신요금', 'SK텔레콤', 'SKT', 'KT', 'LG유플러스', '엘지유플러스'] },
      { name: '알라딘·YES24 5%', type: 'rate', value: 5, caps: [6000], keywords: ['알라딘', 'YES24', '예스24'] },
      { name: '해외 1%', type: 'rate', value: 1, noPerf: true, outside: true, keywords: ['해외'] },
    ],
    note: `2026년에 새로 나온 나라사랑카드 조건이에요. 예전 카드에는 맞지 않을 수 있어요.
편의점, 커피, 배달은 하루 한도가 있어요. 같은 날 여러 번 쓰면 실제보다 많이 계산될 수 있어요.
편의점과 커피는 매장 결제만 되고, 네이버페이나 카카오페이, 키오스크 결제는 캐시백에서 빠져요. 휴대폰 요금은 자동이체만 돼요.
전월실적 10만원이면 CGV 2D 영화를 월 1회 6,000원에, 30만원이면 에버랜드와 롯데월드를 반값에 볼 수 있어요.
출처: 신한은행 안내 글(2026.10.16), 카드픽(2026.11.10).`,
  },
  {
    key: 'hyundai-zero-ed2-point', name: '현대카드ZERO Edition2(포인트형)', aliases: ['ZERO Edition2(포인트형', 'ZERO MOBILE Edition2(포인트형'],
    art: { bg: 'linear-gradient(135deg,#f4f4f2,#c9cbc9)', fg: '#2b2d2c', label: 'ZERO',
      img: 'https://www.hyundaicard.com/img/com/card/card_ZROE2_h.png' },
    tiers: [], totalCaps: [], fee: 10000,
    exclude: [...COMMON, '관세', '상하수도', '납입금', '통행료', '도로공사', '하이패스', '고속버스'],
    benefits: [
      { name: '그 외 마트 1% M포인트', type: 'rate', value: 0.67, keywords: ['코스트코', '트레이더스', '컬리', '하나로마트', '농협', '에브리데이', '익스프레스', '롯데슈퍼'] },
      { name: '생활 필수 2.5% M포인트', type: 'rate', value: 1.67,
        keywords: ['삼성페이', '네이버페이', '카카오페이', '스마일페이', 'Apple Pay', '애플페이', 'SSG페이', '쿠페이', '쿠팡', '11pay', '이마트', '홈플러스', '롯데마트',
          'CU', '씨유', 'GS25', '지에스25', '세븐일레븐', '식사', '한식', '중식', '일식', '양식', '아시아음식', '뷔페', '고기', '치킨', '피자', '패스트푸드', '음식점',
          '스타벅스', '폴바셋', '투썸', '커피빈', '이디야', '시내버스', '지하철', '택시', '대중교통'] },
      { name: '모든 가맹점 1% M포인트', type: 'rate', value: 0.67, keywords: ['*'] },
    ],
    note: `1 M포인트를 3분의 2원으로 계산했어요(H-Coin으로 바꿔 카드대금에 쓸 때 기준). 제휴 가맹점이나 M몰에서는 1원으로 쓸 수 있어서 가치가 더 커요.
전월실적 조건과 적립 한도가 없어요. 무이자할부로 낸 금액은 적립되지 않아요.
일반음식점은 뱅크샐러드 분류로 찾아서 실제와 다를 수 있어요. 간편결제는 온라인 결제만 2.5%예요.
GS칼텍스 주유는 리터당 60 M포인트인데, 내역에 주유량이 없어서 1%로 계산해요.
이름에 MOBILE이 붙은 카드는 2.5% 적립 대상이 달라요. 그 카드라면 혜택을 고쳐야 해요.
출처: 현대카드 공식 가이드북(2026.3.30).`,
  },
  {
    key: 'lotte-loca-split', name: 'LOCA 나누기 카드', aliases: ['LOCA나누기'],
    art: { bg: 'linear-gradient(135deg,#2a2a2e,#6b6b74)', fg: '#ffffff', label: 'LOCA',
      img: 'https://static.toss.im/assets/credit-card/1475.png' },
    tiers: [], totalCaps: [], fee: 20000, exclude: COMMON, benefits: [],
    note: `할인이나 적립은 없고, 일시불을 이자 없이 나눠 내는 카드예요. 3만원 이상은 3개월, 30만원 이상은 3개월이나 6개월로 나눌 수 있어요.
결제일 2영업일 전까지 롯데카드 앱에서 신청해야 해요. 신청하지 않으면 그대로 일시불이에요.
출처: 토스 카드라운지. 롯데카드 공식 안내로는 확인하지 못했어요.`,
  },
];
