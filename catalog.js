// 카드 상품 조건 목록. 공개된 안내를 2026-12-26에 확인해 옮겼다. 혜택은 바뀔 수 있다.

const EUR = 1428; // 2026-12-24 매매기준율
const POINT = 0.02 * EUR; // ALL 리워드 1포인트 = 0.02유로
const perPoint = (points) => Math.round(((points * POINT) / 3000) * 10000) / 100; // 3,000원당 포인트를 %로
const CAP_4000P = Math.round(4000 * POINT);

const COMMON = ['상품권', '기프트카드', '선불카드', '관리비', '임대료', '국세', '지방세', '등록금', '건강보험', '국민연금', '고용보험', '산재보험',
  '전기요금', '도시가스', '수도요금', '우편요금', '과태료', '범칙금', '연회비', '수수료', '현금서비스', '카드론'];

export const CATALOG = [
  {
    key: 'woori-all-infinite', name: 'ALL 우리카드 Infinite', aliases: ['ALL우리카드'],
    tiers: [500000], totalCaps: [], fee: 500000,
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
    tiers: [300000, 600000], totalCaps: [], fee: 15000,
    exclude: [...COMMON, '하이패스', '통행료', '도로공사', '대중교통', '지하철', '버스', '택시', '납입금'],
    benefits: [
      { name: '전기차 충전', type: 'rate', value: [50, 70], caps: [20000, 30000],
        keywords: ['전기차', '환경부', '환경협회', '파워큐브', '테슬라', '차지비', '지커넥트', '지에스커넥트', '일렉링크', '채비', '이피트', 'E-pit', '소프트베리', '에버온', '에스트래픽', 'SK에너지', 'GS칼텍스'] },
      { name: '하이패스·주차·대리 10%', type: 'rate', value: 10, caps: [5000], keywords: ['하이패스', '통행료', '도로공사', '케이엠파크', '카카오T대리', '대리운전'] },
      { name: '배달앱 10%', type: 'rate', value: 10, caps: [5000, 10000], keywords: ['배달의민족', '배민', '우아한형제들', '쿠팡이츠'] },
      { name: '스트리밍 20%', type: 'rate', value: 20, caps: [5000], keywords: ['넷플릭스', '웨이브', '티빙', '왓챠', '멜론', 'FLO'] },
      { name: '해외 1%', type: 'rate', value: 1, noPerf: true, keywords: ['해외'] },
    ],
    note: `하이패스 할인은 삼성후불하이패스카드로 낸 통행료에 적용돼서 두 카드를 하나로 묶었어요. 통행료는 실적에서 빠진다는 안내를 따랐어요(다르게 적은 곳도 있어요).
아파트 관리비에 포함된 충전요금은 할인되지 않아요. 배달과 스트리밍은 공식 앱이나 사이트에서 이 카드로 직접 결제해야 해요.
현대해상 다이렉트 자동차보험은 30만원 이상 결제하면 연 1회 3만원을 할인해 줘요.
출처: 토스 카드라운지, 아정당, 혜택창고. 삼성카드 공식 안내로는 확인하지 못했어요.`,
  },
  {
    key: 'kb-coupang-wow', name: '쿠팡 와우카드', aliases: ['와우카드'],
    tiers: [], totalCaps: [], fee: 20000, exclude: COMMON,
    benefits: [
      { name: '쿠팡·쿠팡이츠·쿠팡플레이 3.5%', type: 'rate', value: 3.5, caps: [35000], keywords: ['쿠팡'] },
      { name: '카페 추가 1%', type: 'rate', value: 1, caps: [10000], stack: true, keywords: ['카페', '스타벅스', '투썸', '메가엠지씨', '메가MGC', '메가커피'] },
      { name: '편의점 추가 1%', type: 'rate', value: 1, caps: [10000], stack: true, keywords: ['편의점', 'GS25', '지에스25', 'CU', '씨유', '세븐일레븐', '이마트24'] },
      { name: '해외 추가 1%', type: 'rate', value: 1, caps: [10000], stack: true, keywords: ['해외'] },
      { name: '모든 가맹점 1%', type: 'rate', value: 1, caps: [10000], keywords: ['*'] },
    ],
    events: [{ kind: '이벤트', title: '쿠팡 와우카드 적립 프로모션 종료', date: '2027-04-30' }],
    note: `2026.11.1부터 2027.4.30까지의 프로모션 조건이에요. 끝나면 적립률을 고쳐야 해요.
카페 추가 적립은 스타벅스, 투썸, 메가커피와 소상공인 카페만 돼요. 다른 프랜차이즈 카페는 실제보다 많이 계산될 수 있어요.
적립에서 빠지는 항목은 확인하지 못해서 일반적인 기준을 넣었어요.
출처: KB국민카드 이벤트 페이지, 헤럴드경제.`,
  },
  {
    key: 'lotte-loca-split', name: 'LOCA 나누기 카드', aliases: ['LOCA나누기'],
    tiers: [], totalCaps: [], fee: 20000, exclude: COMMON, benefits: [],
    note: `할인이나 적립은 없고, 일시불을 이자 없이 나눠 내는 카드예요. 3만원 이상은 3개월, 30만원 이상은 3개월이나 6개월로 나눌 수 있어요.
결제일 2영업일 전까지 롯데카드 앱에서 신청해야 해요. 신청하지 않으면 그대로 일시불이에요.
출처: 토스 카드라운지. 롯데카드 공식 안내로는 확인하지 못했어요.`,
  },
];
