// 뱅크샐러드 내보내기 파일(zip 또는 xlsx)을 브라우저 안에서 읽는다. 외부 라이브러리와 통신 없음.

export class PasswordError extends Error {}

const td = new TextDecoder();
const u16 = (b, o) => b[o] | (b[o + 1] << 8);
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

const CRC = Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
const crcStep = (c, byte) => (CRC[(c ^ byte) & 255] ^ (c >>> 8)) >>> 0;
const crc32 = (b) => {
  let c = 0xffffffff;
  for (const x of b) c = crcStep(c, x);
  return (c ^ 0xffffffff) >>> 0;
};

function listEntries(b) {
  let end = b.length - 22;
  while (end >= 0 && u32(b, end) !== 0x06054b50) end--;
  if (end < 0) throw new Error('압축 파일이 손상된 것 같아요.');
  const entries = [];
  let p = u32(b, end + 16);
  for (let i = 0; i < u16(b, end + 10); i++) {
    if (u32(b, p) !== 0x02014b50) throw new Error('압축 파일이 손상된 것 같아요.');
    const nameLen = u16(b, p + 28), extraLen = u16(b, p + 30);
    const e = {
      flags: u16(b, p + 8), method: u16(b, p + 10), modTime: u16(b, p + 12), crc: u32(b, p + 16),
      size: u32(b, p + 20), offset: u32(b, p + 42),
      name: td.decode(b.subarray(p + 46, p + 46 + nameLen)),
    };
    for (let x = p + 46 + nameLen, stop = x + extraLen; x + 4 <= stop; x += 4 + u16(b, x + 2)) {
      if (u16(b, x) === 0x9901) e.aes = { version: u16(b, x + 4), strength: b[x + 8], method: u16(b, x + 9) };
    }
    entries.push(e);
    p += 46 + nameLen + extraLen + u16(b, p + 32);
  }
  return entries;
}

function zipCrypto(data, password, check) {
  let k0 = 0x12345678, k1 = 0x23456789, k2 = 0x34567890;
  const update = (c) => {
    k0 = crcStep(k0, c);
    k1 = (Math.imul((k1 + (k0 & 255)) | 0, 134775813) + 1) >>> 0;
    k2 = crcStep(k2, k1 >>> 24);
  };
  new TextEncoder().encode(password).forEach(update);
  const out = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i++) {
    const t = (k2 | 2) & 0xffff;
    out[i] = data[i] ^ ((Math.imul(t, t ^ 1) >>> 8) & 255);
    update(out[i]);
  }
  if (out[11] !== check) throw new PasswordError('비밀번호가 맞지 않아요.');
  return out.subarray(12);
}

async function zipAes(data, password, strength) {
  const keyLen = 8 + strength * 8, saltLen = keyLen / 2;
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-1', salt: data.slice(0, saltLen), iterations: 1000 }, base, (keyLen * 2 + 2) * 8));
  if (bits[keyLen * 2] !== data[saltLen] || bits[keyLen * 2 + 1] !== data[saltLen + 1]) {
    throw new PasswordError('비밀번호가 맞지 않아요.');
  }
  const body = data.slice(saltLen + 2, data.length - 10);
  const mac = await crypto.subtle.importKey('raw', bits.slice(keyLen, keyLen * 2), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', mac, body));
  if (data.slice(-10).some((x, i) => x !== sig[i])) throw new PasswordError('비밀번호가 맞지 않거나 파일이 손상됐어요.');
  // zip은 카운터를 리틀엔디언으로 세지만 WebCrypto는 빅엔디언이라 블록마다 카운터를 직접 준다.
  const key = await crypto.subtle.importKey('raw', bits.slice(0, keyLen), 'AES-CTR', false, ['encrypt']);
  const out = new Uint8Array(body.length);
  const BATCH = 512, blocks = Math.ceil(body.length / 16);
  for (let start = 0; start < blocks; start += BATCH) {
    const jobs = [];
    for (let n = start; n < Math.min(start + BATCH, blocks); n++) {
      const counter = new Uint8Array(16);
      new DataView(counter.buffer).setUint32(0, n + 1, true);
      jobs.push(crypto.subtle.encrypt({ name: 'AES-CTR', counter, length: 128 }, key, body.subarray(n * 16, n * 16 + 16))
        .then((r) => out.set(new Uint8Array(r), n * 16)));
    }
    await Promise.all(jobs);
  }
  return out;
}

async function extract(b, e, password) {
  const start = e.offset + 30 + u16(b, e.offset + 26) + u16(b, e.offset + 28);
  let data = b.subarray(start, start + e.size), method = e.method;
  if (e.flags & 1) {
    if (!password) throw new PasswordError('파일 비밀번호를 입력해 주세요.');
    if (e.aes) {
      data = await zipAes(data, password, e.aes.strength);
      method = e.aes.method;
    } else {
      data = zipCrypto(data, password, e.flags & 8 ? e.modTime >>> 8 : e.crc >>> 24);
    }
  }
  if (method === 8) {
    try {
      const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      data = new Uint8Array(await new Response(stream).arrayBuffer());
    } catch {
      throw e.flags & 1 ? new PasswordError('비밀번호가 맞지 않아요.') : new Error('압축을 풀지 못했어요.');
    }
  } else if (method !== 0) {
    throw new Error('지원하지 않는 압축 방식이에요.');
  }
  if (!(e.aes && e.aes.version === 2) && crc32(data) !== e.crc) {
    throw e.flags & 1 ? new PasswordError('비밀번호가 맞지 않아요.') : new Error('파일이 손상된 것 같아요.');
  }
  return data;
}

const tags = (node, name) => [...node.getElementsByTagNameNS('*', name)];
const colIndex = (ref) => [...ref.replace(/\d/g, '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
const richText = (node) => tags(node, 't').filter((t) => t.parentNode.localName !== 'rPh').map((t) => t.textContent).join('');

async function readSheets(b, entries, password) {
  const xml = async (e) => new DOMParser().parseFromString(td.decode(await extract(b, e, password)), 'application/xml');
  const shared = entries.find((e) => e.name.toLowerCase() === 'xl/sharedstrings.xml');
  const strings = shared ? tags(await xml(shared), 'si').map(richText) : [];
  const sheets = [];
  for (const e of entries.filter((x) => /^xl\/worksheets\/[^/]+\.xml$/i.test(x.name))) {
    sheets.push(tags(await xml(e), 'row').map((row) => {
      const cells = [];
      tags(row, 'c').forEach((c) => {
        const ref = c.getAttribute('r'), type = c.getAttribute('t');
        const v = tags(c, 'v')[0]?.textContent ?? '';
        const value = type === 's' ? strings[+v] ?? ''
          : type === 'inlineStr' ? richText(c)
          : type === 'str' || type === 'e' || type === 'd' ? v
          : v === '' ? '' : Number(v);
        cells[ref ? colIndex(ref) : cells.length] = value;
      });
      return cells;
    }));
  }
  return sheets;
}

const pad = (n) => String(n).padStart(2, '0');

function toDate(v) {
  if (typeof v === 'number') {
    const d = new Date(Math.round((v - 25569) * 864e5));
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  }
  const m = String(v ?? '').match(/(\d{4})\D+(\d{1,2})\D+(\d{1,2})/);
  return m ? `${m[1]}-${pad(m[2])}-${pad(m[3])}` : '';
}

function toTime(v) {
  if (typeof v === 'number') {
    const min = Math.round((v % 1) * 1440) % 1440;
    return `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
  }
  const m = String(v ?? '').match(/(\d{1,2}):(\d{2})/);
  return m ? `${pad(m[1])}:${m[2]}` : '';
}

/** 원화로 어림할 때 쓰는 2026-12-24 매매기준율. 표에 없는 통화는 읽지 않는다. */
const WON_PER = { USD: 1338.2, EUR: 1428.39, JPY: 8.2679, CNY: 199.35 };

export function rowsToTransactions(sheets) {
  const need = ['날짜', '내용', '금액', '결제수단'];
  for (const rows of sheets) {
    const h = rows.findIndex((r) => need.every((n) => Array.from(r).some((c) => String(c ?? '').trim() === n)));
    if (h < 0) continue;
    const head = Array.from(rows[h], (c) => String(c ?? '').trim());
    const at = (row, name) => { const i = head.indexOf(name); return i < 0 ? '' : row[i] ?? ''; };
    const text = (row, name) => String(at(row, name)).trim();
    const txs = [], incomes = [];
    let foreign = 0;
    for (const row of rows.slice(h + 1)) {
      const date = toDate(at(row, '날짜'));
      const raw = at(row, '금액');
      const amount = typeof raw === 'number' ? raw : Number(String(raw).replace(/[,\s원]/g, '') || NaN);
      if (!date || !Number.isFinite(amount) || amount === 0) continue;
      const kind = text(row, '타입');
      if (head.includes('타입') && !['지출', '이체', '수입'].includes(kind)) continue;
      const currency = text(row, '화폐').toUpperCase(), abroad = currency && currency !== 'KRW' && currency !== '원';
      if (abroad && !WON_PER[currency]) { foreign++; continue; }
      (kind === '수입' ? incomes : txs).push({
        date, time: toTime(at(row, '시간') === '' ? at(row, '날짜') : at(row, '시간')),
        name: text(row, '내용'), cat: text(row, '대분류'), sub: abroad ? `${text(row, '소분류')} 해외` : text(row, '소분류'),
        method: text(row, '결제수단'), amount: abroad ? Math.round(amount * WON_PER[currency]) : amount,
        ...(abroad && { fx: `${currency} ${Math.abs(amount)}` }), ...(kind === '이체' && { transfer: true }),
      });
    }
    // 앱 내부에서는 쓴 돈을 양수, 취소를 음수로 통일한다.
    const spend = txs.filter((t) => !t.transfer);
    const sign = spend.filter((t) => t.amount < 0).length >= spend.length / 2 ? -1 : 1;
    txs.forEach((t) => { t.amount *= sign; });
    return { txs: txs.filter((t) => !t.transfer || t.amount > 0), incomes, foreign };
  }
  throw new Error('"가계부 내역" 표를 찾지 못했어요. 날짜, 내용, 금액, 결제수단 열이 있는 파일인지 확인해 주세요.');
}

export async function importFile(buffer, password = '') {
  const b = new Uint8Array(buffer);
  if (u32(b, 0) === 0xe011cfd0) {
    throw new Error('엑셀 자체에 암호가 걸린 파일이에요. 엑셀에서 암호를 해제해 저장한 뒤 올려 주세요.');
  }
  if (u16(b, 0) !== 0x4b50) throw new Error('뱅크샐러드에서 받은 zip 또는 xlsx 파일을 올려 주세요.');
  const entries = listEntries(b);
  if (entries.some((e) => e.name === 'xl/workbook.xml')) {
    return rowsToTransactions(await readSheets(b, entries, password));
  }
  const inner = entries.find((e) => /\.xlsx$/i.test(e.name));
  if (!inner) throw new Error('압축 파일 안에 엑셀(xlsx) 파일이 없어요.');
  return importFile((await extract(b, inner, password)).slice().buffer, password);
}
