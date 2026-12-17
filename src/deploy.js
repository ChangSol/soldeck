'use strict';
const path = require('path');
const { tr } = require('./i18n');

// 작업(파일을 올리고 명령을 차례로 입력): 저장된 단계를 대상 서버마다 되풀이할 입력 목록으로 바꾼다. Electron 에 의존하지 않는다.
// {file}: 접속한 서버에 올라간 파일의 경로, {name}: 파일 이름, {host}: 대상 서버
const TIMEOUT = 15 * 60 * 1000; // 앞 명령(파일 복사, 배포 스크립트)이 끝나기를 기다리는 최대 시간
const OUTPUT_WAIT = 10 * 60 * 1000; // 모든 단계를 입력한 뒤, 마지막 명령의 출력을 실행 기록에 더 받아 적는 최대 시간
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
const quote = (p) => (/^[\w./@:+-]+$/.test(p) ? p : `'${p.replace(/'/g, `'\\''`)}'`);

// steps: [{ wait, send, masked, hold, expect }] (비밀값은 복호화된 상태) -> runAuto 에 넘길 단계 목록
function plan(steps, hosts, remoteFile) {
  // 파일 이름에 제어 문자(줄바꿈, Ctrl+C 등)가 있으면 터미널에 넣는 순간 따옴표를 벗어나 명령으로 실행될 수 있다.
  // remoteFile 이 없으면 파일을 올리지 않는 작업이다 ({file}, {name} 은 저장할 때 이미 막는다).
  if (remoteFile != null && CONTROL.test(remoteFile)) throw new Error(tr`파일 이름이나 경로에 제어 문자가 들어 있어 실행하지 않았습니다`);
  const targets = hosts.length ? hosts : [''];
  const fill = (text, host) => (remoteFile == null ? text : text
    .replaceAll('{file}', () => quote(remoteFile))
    .replaceAll('{name}', () => quote(path.posix.basename(remoteFile))))
    .replaceAll('{host}', () => host);
  const out = [];
  targets.forEach((host, n) => steps.forEach((st, i) => {
    const step = { ...st, wait: fill(st.wait || '', host), key: i, host };
    if (!st.masked && st.send != null) step.send = fill(st.send, host);
    if (i === 0 && host) step.note = `${host} (${n + 1}/${targets.length})`;
    out.push(step);
  }));
  return out;
}

// 받아 적은 터미널 출력을 읽을 수 있는 글로 바꾼다: 색, 커서 이동 같은 제어 순서를 빼고,
// 같은 줄을 덮어쓴 것(진행률 표시)은 마지막 모습만 남긴다.
const ANSI = /\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-_]/g;
function cleanOutput(raw) {
  return String(raw).replace(ANSI, '').replace(/\r\n/g, '\n').split('\n').map((line) => {
    let s = line.split('\r').reverse().find((part) => part !== '') ?? '';
    while (/[^\x08]\x08/.test(s)) s = s.replace(/[^\x08]\x08/, '');
    return s.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '');
  }).join('\n');
}

// 이번 실행에 쓴 비밀값이 출력에 섞여 있으면 가린다 (서버가 입력을 되돌려 찍는 경우에 대비).
// 너무 짧은 값은 평범한 글자와 구별할 수 없어 가리지 않는다.
function scrub(text, secrets) {
  let out = text;
  const values = [...new Set(secrets)].filter((v) => typeof v === 'string' && v.length >= 3).sort((a, b) => b.length - a.length);
  for (const v of values) out = out.split(v).join(tr`(비밀값)`);
  return out;
}

// 시작 전에 확인받을 내용. 비밀값은 보여 주지 않는다.
function summary(dp, localFile) {
  const lines = [
    localFile ? tr`파일: ${localFile}` : null,
    localFile ? tr`올릴 곳: 접속한 서버의 ${dp.remoteDir || tr`홈 폴더`} (같은 이름이 있으면 덮어씁니다)` : null,
    dp.hosts.length ? tr`반복할 서버 (${dp.hosts.length}대, 차례로): ${dp.hosts.join(', ')}` : null,
    '',
    dp.hosts.length > 1 ? tr`서버마다 터미널에 입력할 내용:` : tr`터미널에 입력할 내용:`,
    ...dp.steps.map((st, i) => `  ${i + 1}. ${st.expect ? tr`(출력에 "${st.wait}" 가 나오는지 확인)` : st.masked ? (st.ask ? tr`(비밀값, 그때 물어봄)` : tr`(비밀값)`) : st.send}${st.hold ? tr`   <- 입력만 하고 Enter 는 직접` : ''}`),
    '',
    tr`터미널이 접속한 서버의 셸 프롬프트에 있어야 합니다. 진행 중에 키를 누르면 남은 단계를 중단합니다.`,
  ];
  return lines.filter((l) => l != null).join('\n');
}

module.exports = { plan, summary, cleanOutput, scrub, TIMEOUT, OUTPUT_WAIT };
