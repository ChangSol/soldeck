'use strict';
const crypto = require('crypto');
const { tr } = require('./i18n');

// 작업 내보내기 파일. Electron 에 의존하지 않는다.
// 파일에는 작업 설정(이름, 단계, 반복할 서버, 올릴 폴더, 실행할 세션의 이름)만 넣는다. 비밀값은 어떤 형식으로도 넣지 않는다
// (비밀값 단계는 "값이 필요하다"는 표시만 남기고, 가져올 때 다시 입력받는다).
// 암호를 걸면 내용 전체를 scrypt 로 만든 키와 AES-256-GCM 으로 암호화한다. 평문 저장은 사용자가 내보낼 때마다 고른 경우에만 한다.
const KIND = 'soldeck-tasks';
const VERSION = 1;
const MAX_BYTES = 1024 * 1024;
const MAX_TASKS = 50;
const MAX_STEPS = 20;
const MAX_HOSTS = 20;
const MIN_PASS = 8;
const STEP_KINDS = ['cmd', 'hold', 'secret', 'ask', 'expect'];
// 가져올 때 파일에 적힌 값을 믿지 않도록 암호화 설정은 고정한다.
const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const AAD = Buffer.from(`${KIND}-v${VERSION}`);

// 남이 준 파일의 글자는 가져오기 전 확인 창과 터미널에서 보이는 것과 실제가 달라지지 않아야 한다.
// 제어 문자(줄 지우기, 이스케이프 등)와 글자 방향을 뒤집는 문자, 보이지 않는 문자는 받지 않는다.
const HIDDEN = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/;

const fail = (message, code) => Object.assign(new Error(message), { code });
const notOurs = () => fail(tr`SolDeck 작업 내보내기 파일이 아닙니다`, 'FORMAT');
const key = (passphrase, salt) => crypto.scryptSync(passphrase.normalize('NFKC'), salt, 32, SCRYPT);

// 받은 내용을 아는 항목만 골라 다시 만든다 (모르는 항목, 비밀값처럼 보이는 항목은 버린다).
function clean(tasks) {
  if (!Array.isArray(tasks) || !tasks.length) throw fail(tr`파일에 작업이 없습니다`, 'FORMAT');
  if (tasks.length > MAX_TASKS) throw fail(tr`파일의 작업이 너무 많습니다 (${MAX_TASKS}개까지)`, 'FORMAT');
  const text = (v, max) => {
    if (typeof v !== 'string') return '';
    if (HIDDEN.test(v)) throw fail(tr`파일에 보이지 않는 문자나 제어 문자가 들어 있어 처리하지 않았습니다`, 'FORMAT');
    return v.slice(0, max);
  };
  return tasks.map((t) => {
    if (!t || typeof t !== 'object' || !Array.isArray(t.steps) || t.steps.length > MAX_STEPS) throw notOurs();
    const hosts = Array.isArray(t.hosts) ? t.hosts : [];
    if (hosts.length > MAX_HOSTS || hosts.some((h) => typeof h !== 'string')) throw notOurs();
    return {
      name: text(t.name, 60),
      session: text(t.session, 200),
      upload: t.upload !== false,
      remoteDir: text(t.remoteDir, 1024),
      hosts: hosts.map((h) => text(h, 255)),
      steps: t.steps.map((st) => {
        if (!st || typeof st !== 'object' || !STEP_KINDS.includes(st.kind)) throw notOurs();
        const sends = st.kind === 'cmd' || st.kind === 'hold';
        return { kind: st.kind, send: sends ? text(st.send, 2000) : '', wait: text(st.wait, 200) };
      }),
    };
  });
}

// tasks -> 파일 내용. passphrase 가 없으면 평문이다.
function pack(tasks, passphrase) {
  const body = clean(tasks);
  if (!passphrase) return `${JSON.stringify({ soldeck: KIND, version: VERSION, encrypted: false, tasks: body }, null, 2)}\n`;
  if (passphrase.length < MIN_PASS) throw fail(tr`암호는 ${MIN_PASS}자 이상으로 정하세요`, 'PASSPHRASE');
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(passphrase, salt), iv);
  cipher.setAAD(AAD);
  const data = Buffer.concat([cipher.update(JSON.stringify({ tasks: body }), 'utf8'), cipher.final()]);
  const b64 = (b) => b.toString('base64');
  return `${JSON.stringify({ soldeck: KIND, version: VERSION, encrypted: true, kdf: 'scrypt', cipher: 'aes-256-gcm', salt: b64(salt), iv: b64(iv), tag: b64(cipher.getAuthTag()), data: b64(data) }, null, 2)}\n`;
}

function header(text) {
  if (typeof text !== 'string' || Buffer.byteLength(text) > MAX_BYTES) throw fail(tr`파일이 너무 큽니다`, 'FORMAT');
  let file;
  try {
    file = JSON.parse(text);
  } catch {
    throw notOurs();
  }
  if (!file || typeof file !== 'object' || file.soldeck !== KIND) throw notOurs();
  if (file.version !== VERSION) throw fail(tr`이 파일은 다른 버전의 SolDeck 에서 만든 것이라 읽을 수 없습니다 (형식 ${String(file.version).slice(0, 10)})`, 'FORMAT');
  return file;
}
const isEncrypted = (text) => header(text).encrypted === true;

// 파일 내용 -> tasks. 암호가 걸린 파일에 암호가 없거나 틀리면 code 가 'PASSPHRASE' 인 오류를 던진다.
function unpack(text, passphrase) {
  const file = header(text);
  if (file.encrypted !== true) return clean(file.tasks);
  if (!passphrase) throw fail(tr`이 파일은 암호가 걸려 있습니다`, 'PASSPHRASE');
  let body;
  try {
    const bin = (v, len) => {
      const b = Buffer.from(String(v), 'base64');
      if (len && b.length !== len) throw new Error('length');
      return b;
    };
    const decipher = crypto.createDecipheriv('aes-256-gcm', key(passphrase, bin(file.salt, 16)), bin(file.iv, 12));
    decipher.setAAD(AAD);
    decipher.setAuthTag(bin(file.tag, 16));
    body = JSON.parse(Buffer.concat([decipher.update(bin(file.data)), decipher.final()]).toString('utf8'));
  } catch {
    throw fail(tr`암호가 맞지 않거나 파일이 손상되었습니다`, 'PASSPHRASE');
  }
  return clean(body?.tasks);
}

module.exports = { pack, unpack, isEncrypted, MIN_PASS, MAX_BYTES };
