// 카드 승인 문자를 읽는다. 아는 조각(카드, 이름, 금액, 날짜, 누적)을 걷어내고 남은 줄을 가맹점으로 본다.

const TAG = /([가-힣A-Za-z]+)\s*[([]?([\d*]{4})[)\]]?\s*(?=승인|취소|거절)/;
const TOTAL = /(?:누적|잔액|한도|잔여)[^\d\n]*[\d,]+\s*원?/g;
const AMOUNT = /([\d,]+)\s*원/;
const WHEN = /(\d{1,2})[/.](\d{1,2})\s+(\d{1,2}):(\d{2})/;
const NOISE = [/(?:승인\s*)?(?:취소|거절)|승인/g, /[가-힣]\*+[가-힣]*\s*님?/g, /일시불|\d+\s*개월(?:\s*할부)?|할부/g];

function parseOne(text, today) {
  const body = text.replace(TOTAL, '\n');
  const amount = body.match(AMOUNT), when = body.match(WHEN), tag = body.match(TAG);
  if (!amount || !when || /거절/.test(body) || !/승인|취소/.test(body)) return null;
  const rest = [TAG, AMOUNT, WHEN, ...NOISE].reduce((s, re) => s.replace(re, '\n'), body);
  const name = rest.split('\n').map((s) => s.trim()).find((s) => /[가-힣A-Za-z0-9]/.test(s)) ?? '가맹점 미확인';
  const [, m, d, h, min] = when.map((x) => x.padStart(2, '0'));
  const year = +today.slice(0, 4) - (`${m}-${d}` > today.slice(5) ? 1 : 0); // 문자에는 연도가 없다
  const value = Number(amount[1].replaceAll(',', ''));
  return {
    tag: tag ? `${tag[1]}(${tag[2]})` : '', name, date: `${year}-${m}-${d}`, time: `${h}:${min}`,
    amount: /취소/.test(body) ? -value : value,
  };
}

/** 여러 건을 한 번에 붙여넣으면 "[Web발신]"을 기준으로 나눈다. */
export function parseSms(text, today) {
  const parts = text.replace(/\r/g, '').split(/\[Web\s*발신\]/i).filter((s) => s.trim());
  const items = parts.map((p) => parseOne(p, today));
  return { items: items.filter(Boolean), failed: items.filter((x) => !x).length };
}
