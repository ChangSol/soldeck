'use strict';
const { StringDecoder } = require('string_decoder');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { Client, utils } = require('ssh2');
const { tr } = require('./i18n');

// log(paneId, text): 앱이 서버에 보낸 요청(SFTP 동작, 위치 조회 명령)을 화면의 기록 창에 남긴다. 디스크에는 쓰지 않는다.
// deps: { log(paneId, text) (선택), getSession(id), getSecret(session, kind), getLoginSteps(session) -> [{ wait, send, masked }], verifyHost(session, keyBuffer) -> Promise<bool>, prompt(text, secret) -> Promise<string|null> }
let deps = null;
const conns = new Map();

function init(d) {
  deps = d;
}

function log(paneId, text) {
  deps.log?.(paneId, text);
}

const expand = (p) => (p.startsWith('~') ? path.join(os.homedir(), p.slice(1)) : p);

// 언어를 바꾼 뒤에도 맞는 문구가 나오도록, 쓸 때마다 만든다.
const netErrors = () => ({
  ECONNREFUSED: tr`연결이 거부되었습니다 (포트를 확인하세요)`,
  ENOTFOUND: tr`호스트를 찾을 수 없습니다`,
  EAI_AGAIN: tr`호스트 이름을 확인할 수 없습니다 (DNS)`,
  EHOSTUNREACH: tr`호스트에 도달할 수 없습니다`,
  ENETUNREACH: tr`네트워크에 연결할 수 없습니다`,
  ETIMEDOUT: tr`연결 시간이 초과되었습니다`,
  ECONNRESET: tr`상대가 연결을 끊었습니다`,
});

// 바깥쪽 점프 호스트부터 최종 대상까지 순서대로 돌려준다.
function buildChain(sessionId) {
  const chain = [];
  const seen = new Set();
  for (let id = sessionId; id; ) {
    if (seen.has(id)) throw new Error(tr`점프 호스트 설정이 순환합니다`);
    seen.add(id);
    const s = deps.getSession(id);
    if (!s) throw new Error(tr`세션을 찾을 수 없습니다`);
    chain.unshift(s);
    id = s.jumpId;
  }
  return chain;
}

// 접속할 때 물어본 값은 앱이 켜져 있는 동안만 메모리에 두어, 같은 세션을 여러 창으로 열 때 다시 묻지 않는다.
const remembered = new Map();
const asking = new Map();
function askSecret(key, text) {
  if (remembered.has(key)) return Promise.resolve(remembered.get(key));
  if (!asking.has(key)) {
    asking.set(key, Promise.resolve(deps.prompt(text, true)).finally(() => asking.delete(key)));
  }
  return asking.get(key);
}

function defaultKey() {
  for (const name of ['id_ed25519', 'id_ecdsa', 'id_rsa']) {
    try {
      const data = fs.readFileSync(path.join(os.homedir(), '.ssh', name));
      if (!(utils.parseKey(data) instanceof Error)) return data;
    } catch {}
  }
  return null;
}

// 구형 알고리즘(SHA-1 기반)은 세션에서 "구형 서버 호환"을 켠 경우에만 허용한다.
const STRICT_ALGORITHMS = {
  serverHostKey: { remove: ['ssh-rsa'] },
  hmac: { remove: ['hmac-sha1', 'hmac-sha1-etm@openssh.com'] },
};

// -> { cfg, memo: [key, value] | null }
async function authConfig(s) {
  const label = `${s.user}@${s.host}`;
  if (s.auth === 'agent') {
    const cfg = {};
    if (process.env.SSH_AUTH_SOCK) cfg.agent = process.env.SSH_AUTH_SOCK;
    const key = defaultKey();
    if (key) cfg.privateKey = key;
    if (!cfg.agent && !cfg.privateKey) throw new Error(tr`SSH agent 도, ~/.ssh 의 기본 키도 찾을 수 없습니다`);
    return { cfg, memo: null };
  }
  if (s.auth === 'key') {
    if (!s.keyPath) throw new Error(tr`${label}: 키 파일 경로가 없습니다`);
    let privateKey;
    try {
      privateKey = fs.readFileSync(expand(s.keyPath));
    } catch (e) {
      throw new Error(tr`키 파일을 열 수 없습니다: ${s.keyPath} (${e.code || e.message})`);
    }
    let passphrase = deps.getSecret(s, 'passphrase') || undefined;
    let memo = null;
    let parsed = utils.parseKey(privateKey, passphrase);
    if (parsed instanceof Error && !passphrase && /passphrase|encrypted/i.test(parsed.message)) {
      const key = `${s.id}:passphrase`;
      passphrase = await askSecret(key, tr`${label} 키 암호(passphrase)`);
      if (passphrase == null) throw new Error(tr`취소되었습니다`);
      parsed = utils.parseKey(privateKey, passphrase);
      if (parsed instanceof Error) remembered.delete(key);
      else memo = [key, passphrase];
    }
    if (parsed instanceof Error) throw new Error(tr`키 파일을 읽을 수 없습니다: ${parsed.message}`);
    return { cfg: { privateKey, passphrase }, memo };
  }
  let password = deps.getSecret(s, 'password');
  let memo = null;
  if (password == null) {
    const key = `${s.id}:password`;
    password = await askSecret(key, tr`${label} 비밀번호`);
    if (password == null) throw new Error(tr`취소되었습니다`);
    memo = [key, password];
  }
  return { cfg: { password }, memo };
}

function tcpConnect(host, port) {
  return new Promise((resolve, reject) => {
    const sock = net.connect({ host, port });
    const timer = setTimeout(() => {
      sock.destroy();
      reject(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' }));
    }, 15000);
    sock.on('error', () => {}); // ssh2 가 리스너를 붙이기 전의 오류로 프로세스가 죽지 않게 한다
    sock.once('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    sock.once('connect', () => {
      clearTimeout(timer);
      sock.setNoDelay(true);
      resolve(sock);
    });
  });
}

async function connectOne(s, viaSock) {
  const label = `${s.user}@${s.host}`;
  const { cfg: auth, memo } = await authConfig(s);
  let sock = viaSock;
  if (!sock) {
    try {
      sock = await tcpConnect(s.host, s.port);
    } catch (e) {
      throw new Error(`${s.host}:${s.port} ${netErrors()[e.code] || e.message}`);
    }
  }
  return new Promise((resolve, reject) => {
    const c = new Client();
    let settled = false;
    const fail = (e) => {
      if (settled) return;
      settled = true;
      c.end();
      if (!viaSock) sock.destroy();
      let msg = netErrors()[e.code] || e.message;
      if (/All configured authentication methods failed/i.test(e.message)) {
        msg = tr`인증에 실패했습니다`;
        if (memo) remembered.delete(memo[0]);
      } else if (/Timed out while waiting for handshake/i.test(e.message)) {
        msg = tr`응답 시간이 초과되었습니다`;
      } else if (/no matching/i.test(e.message) && !s.legacy) {
        msg = tr`${e.message}\r\n서버가 구형 알고리즘만 지원하는 것 같습니다. 세션 편집에서 "구형 서버 호환"을 켜면 접속할 수 있습니다`;
      }
      reject(new Error(`${label}: ${msg}`));
    };
    c.on('ready', () => {
      settled = true;
      if (memo) remembered.set(memo[0], memo[1]);
      resolve(c);
    });
    c.on('error', fail);
    c.on('close', () => fail(new Error(tr`연결이 닫혔습니다`)));
    c.on('keyboard-interactive', (_name, _instr, _lang, prompts, finish) => {
      (async () => {
        const answers = [];
        for (const p of prompts) {
          if (auth.password != null && /pass|암호/i.test(p.prompt)) answers.push(auth.password);
          else answers.push((await deps.prompt(`${label}: ${p.prompt}`, !p.echo)) ?? '');
        }
        finish(answers);
      })().catch(() => finish([]));
    });
    try {
      c.connect({
        sock,
        username: s.user,
        // 호스트 키 확인이나 OTP 입력을 기다리는 시간도 포함되므로 넉넉히 둔다. TCP 연결 자체는 위에서 15초로 제한한다.
        readyTimeout: 120000,
        keepaliveInterval: 30000,
        keepaliveCountMax: 3,
        tryKeyboard: true,
        algorithms: s.legacy ? undefined : STRICT_ALGORITHMS,
        hostVerifier: (key, verify) => {
          deps.verifyHost(s, key).then(verify, () => verify(false));
        },
        ...auth,
      });
    } catch (e) {
      fail(e);
    }
  });
}

// ---- 접속 후 자동 입력 ----
// 셸이 열린 뒤 단계별로 한 줄씩 입력한다. 기다릴 문구는 출력의 마지막 줄에서만 찾고,
// 출력이 잠깐 멈춘 뒤에 보낸다 (방금 보낸 명령의 에코나 배너 속 문구에 반응해 비밀값을 보내지 않기 위해서다).
// 기다릴 문구가 없는 단계: 명령은 출력이 멈추면 보내고, 비밀값은 마지막 줄이 입력 요청처럼 콜론으로 끝날 때만 보낸다
// (비밀번호를 묻지 않았는데 보내면 셸에 그대로 찍히고 명령 기록에 남는다).
const ASKING = /[:\uff1a]$/;
const STEP_TIMEOUT = 30000;
const STEP_QUIET = 400;
const STEP_REJECT_WATCH = 10000; // 마지막 비밀값을 보낸 뒤 거부 여부를 지켜보는 시간
const ANSI = /\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-_]/g;
// 터미널이 서버 질의에 스스로 답하는 응답(커서 위치, 장치 속성, 포커스)은 사용자 입력으로 치지 않는다.
const TERM_REPLY = /^(?:\x1b\[[?>]?[\d;]*[cRn]|\x1b\[[IO]|\x1b[\]P][^\x07\x1b]*(?:\x07|\x1b\\))+$/;

// 작업(파일 올리고 명령 실행)처럼 이미 열린 셸에서 돌릴 때(opts.promptOnly)는 규칙이 조금 다르다.
// - 기다릴 문구가 없는 명령은 마지막 줄이 셸 프롬프트로 끝날 때 보낸다 (scp 진행률처럼 출력이 이어지는 동안에는 보내지 않는다).
// - 비밀값을 묻지 않고 다음 단계의 차례가 오면(sudo 가 비밀번호를 다시 묻지 않는 경우 등) 그 비밀값 단계는 건너뛴다.
// - hold 단계는 입력만 해 두고, 사용자가 Enter 를 누르면 이어 간다.
// - expect 단계("출력 확인")는 아무것도 보내지 않는다. 앞 명령을 보낸 뒤의 출력 어디에든 그 문구가 나오면 다음으로 넘어간다
//   (마지막 줄만 보는 "기다릴 문구"와 달리, 문구 바로 뒤에 셸 프롬프트가 나와도 잡는다. 예: 재기동 스크립트의 "기동 완료").
//   문구 없이 앞 명령을 보낼 때의 프롬프트 줄이 그대로 다시 나오면, 명령이 끝났는데 문구가 없었던 것이므로 멈춘다 ('nomatch').
const PROMPT = /[$#%>]$/;

// opts.ask(step) -> Promise<string|null>: 저장하지 않은 비밀값(step.ask)을 그 물음이 나왔을 때 사용자에게 받아 온다.
// opts.onProgress({ step, total, host, state: 'wait' | 'ask' | 'hold' } | null): 지금 몇 번째 단계인지 알린다. 끝나면 null.
// opts: { tag, timeout, promptOnly, seed, doneText, ask, onProgress } -> Promise<'done' | 'stopped' | 'rejected' | 'timeout' | 'nomatch' | 'error'>
function runSteps(entry, steps, cb, opts = {}) {
  const tag = opts.tag || tr`자동 입력`;
  let buf = opts.seed || '';
  let fresh = false; // 이번 단계를 기다리기 시작한 뒤 출력이 있었는지
  let stopped = false;
  let sentAll = false; // 모든 단계를 보내고 마지막 비밀값의 거부 여부만 지켜보는 중
  let wake = () => {};
  // 출력 확인(expect)용: 마지막으로 보낸 입력 뒤에 나온 출력. 보낸 명령이 되돌아 찍히는 첫 줄(에코)은 빼서, 명령 글자에 반응하지 않게 한다.
  let out = '';
  let inEcho = false;
  let watch = ''; // 지금 찾는 문구 (소문자)
  let hit = false;
  let shell = ''; // 마지막으로 명령을 보낼 때의 프롬프트 줄
  const sent = () => { out = ''; inEcho = true; };
  const say = (text) => cb.onStatus(`\r\n\x1b[33m[${tag}] ${text}`);
  // 기록 창에 남길 내용 (앱이 대신 입력한 것). 비밀값은 값 대신 "(비밀값)"이라고만 남긴다.
  const note = (text) => {
    try {
      opts.log?.(text);
    } catch {}
  };
  const at = (i) => `${i + 1}/${steps.length}${steps[i].host ? ` ${steps[i].host}` : ''}`;
  const report = (i, state) => {
    try {
      opts.onProgress?.(i == null ? null : { step: i + 1, total: steps.length, host: steps[i].host || '', state });
    } catch {}
  };
  const auto = {
    holding: false,
    feed(d) {
      const text = d.toString();
      buf = (buf + text).slice(-4000);
      let add = text;
      if (inEcho) {
        const nl = add.search(/[\r\n]/);
        add = nl < 0 ? '' : add.slice(nl + 1);
        if (nl >= 0) inEcho = false;
      }
      if (add) {
        // 잘라 내기 전에 확인한다 (출력이 한꺼번에 많이 와도 문구를 놓치지 않게).
        const joined = out + add;
        if (watch && !hit && joined.replace(ANSI, '').toLowerCase().includes(watch)) hit = true;
        out = joined.slice(-4000);
      }
      fresh = true;
      wake();
    },
    stop(reason) {
      if (stopped) return;
      stopped = true;
      if (reason && !sentAll) say(reason);
      wake();
    },
    resume() {
      auto.holding = false;
      wake();
    },
  };
  entry.auto = auto;

  const lastLine = () => buf.replace(ANSI, '').split(/[\r\n]/).pop().trim().toLowerCase();
  // 비밀값을 보낸 직후 같은 프롬프트 줄이 그대로 다시 나오면 값이 거부된 것으로 본다 (틀린 값을 다음 단계에서 또 보내 계정이 잠기지 않게 한다).
  let asked = '';
  const matches = (step, line) => {
    if (step.wait) return line.includes(step.wait.toLowerCase());
    if (step.masked) return ASKING.test(line);
    return opts.promptOnly ? PROMPT.test(line) : fresh;
  };
  // 지금 단계(i) 대신 뒤 단계의 차례가 왔으면 그 번호를 돌려준다. 건너뛸 수 있는 것은 비밀값 단계뿐이다.
  const skipTo = (i, line) => {
    if (!opts.promptOnly) return -1;
    for (let j = i; j < steps.length && steps[j].masked; j++) {
      if (j + 1 === steps.length) return PROMPT.test(line) ? j + 1 : -1;
      const next = steps[j + 1];
      // 다음이 출력 확인이면, 그 문구가 이미 나왔거나 명령이 끝나 셸로 돌아왔을 때 넘어간다.
      if (next.expect ? (seen(next.wait) || (shell && line === shell)) : matches(next, line)) return j + 1;
    }
    return -1;
  };
  const seen = (text) => out.replace(ANSI, '').toLowerCase().includes(text.toLowerCase());
  // 출력 확인 단계. -> 'ok' | 'nomatch' | 'timeout' | 'stopped' | 'rejected'
  const expectFor = (step, limit) => new Promise((resolve) => {
    let quiet = null;
    const finish = (result) => {
      clearTimeout(deadline);
      clearTimeout(quiet);
      wake = () => {};
      watch = '';
      resolve(result);
    };
    const deadline = setTimeout(() => finish('timeout'), limit);
    watch = step.wait.toLowerCase();
    hit = seen(step.wait);
    wake = () => {
      clearTimeout(quiet);
      if (stopped || entry.closed) return finish('stopped');
      if (hit) return finish('ok');
      const line = lastLine();
      if (asked && line === asked) quiet = setTimeout(() => finish('rejected'), STEP_QUIET);
      else if (shell && line === shell) quiet = setTimeout(() => finish(hit ? 'ok' : 'nomatch'), STEP_QUIET);
    };
    wake();
  });
  // step 이 없으면 거부 여부만 지켜본다. -> 'ok' | 'timeout' | 'stopped' | 'rejected' | 건너뛸 단계 번호
  const waitFor = (step, limit, i) => new Promise((resolve) => {
    let quiet = null;
    const finish = (result) => {
      clearTimeout(deadline);
      clearTimeout(quiet);
      wake = () => {};
      resolve(result);
    };
    const deadline = setTimeout(() => finish('timeout'), limit);
    wake = () => {
      clearTimeout(quiet);
      if (stopped || entry.closed) return finish('stopped');
      const line = lastLine();
      if (asked && line === asked) quiet = setTimeout(() => finish('rejected'), STEP_QUIET);
      else if (step && matches(step, line)) quiet = setTimeout(() => finish('ok'), STEP_QUIET);
      else if (step) {
        const j = skipTo(i, line);
        if (j >= 0) quiet = setTimeout(() => finish(j), STEP_QUIET);
      }
    };
    wake();
  });
  // 입력만 해 둔 명령을 사용자가 실행(Enter)할 때까지 기다린다.
  const held = () => new Promise((resolve) => {
    auto.holding = true;
    wake = () => {
      if (!stopped && !entry.closed && auto.holding) return;
      wake = () => {};
      auto.holding = false;
      resolve();
    };
  });

  return (async () => {
    for (let i = 0; i <= steps.length; i++) {
      const step = steps[i];
      sentAll = !step;
      if (sentAll && !asked) break;
      if (step?.note) say(step.note);
      if (step?.expect) {
        report(i, 'expect');
        const limit = opts.timeout || STEP_TIMEOUT;
        const result = await expectFor(step, limit);
        if (result === 'stopped') return 'stopped';
        if (result === 'rejected') {
          say(tr`${i}단계의 비밀값이 거부된 것 같습니다 (같은 입력 요청이 다시 나왔습니다). 남은 단계를 중단했습니다. 값이 바뀌었다면 편집에서 고치세요`);
          return 'rejected';
        }
        if (result === 'timeout') {
          say(tr`${i + 1}단계 중단: 출력에 "${step.wait}" 문구가 ${limit / 1000}초 안에 나오지 않았습니다`);
          return 'timeout';
        }
        if (result === 'nomatch') {
          say(tr`${i + 1}단계 중단: 명령이 끝나 셸로 돌아왔지만 출력에 "${step.wait}" 문구가 없었습니다. 남은 단계를 중단했습니다`);
          return 'nomatch';
        }
        note(tr`${at(i)} 확인: "${step.wait}" 나옴`);
        say(tr`출력에서 "${step.wait}" 확인`);
        asked = '';
        continue;
      }
      if (step) report(i, 'wait');
      // 앞 명령이 끝나기를 기다리는 단계는 오래 걸릴 수 있다 (파일 복사, 배포 스크립트).
      const limit = !step ? STEP_REJECT_WATCH : (opts.timeout && i > 0 ? opts.timeout : STEP_TIMEOUT);
      const result = await waitFor(step, limit, i);
      if (result === 'stopped') return 'stopped';
      if (result === 'rejected') {
        say(tr`${i}단계의 비밀값이 거부된 것 같습니다 (같은 입력 요청이 다시 나왔습니다). 남은 단계를 중단했습니다. 값이 바뀌었다면 편집에서 고치세요`);
        return 'rejected';
      }
      if (!step) break;
      if (result === 'timeout') {
        const what = step.wait ? tr`마지막 줄에 "${step.wait}" 문구가` : step.masked ? tr`비밀값을 묻는 입력 요청(콜론으로 끝나는 줄)이`
          : opts.promptOnly ? tr`셸 프롬프트($, #, %, > 로 끝나는 줄)가` : tr`출력이`;
        say(tr`${i + 1}단계 중단: ${what} ${limit / 1000}초 안에 나오지 않았습니다`);
        return 'timeout';
      }
      if (typeof result === 'number') {
        for (let k = i; k < result; k++) note(tr`${at(k)} 건너뜀 (서버가 묻지 않음)`);
        i = result - 1;
        continue;
      }
      let value = step.send;
      if (step.ask && opts.ask) {
        const line = lastLine();
        report(i, 'ask');
        value = await opts.ask(step);
        if (stopped || entry.closed) return 'stopped';
        if (!value) {
          say(tr`${i + 1}단계 중단: 비밀값 입력을 취소했습니다`);
          return 'stopped';
        }
        // 입력하는 사이 물음이 사라졌으면(시간 초과 등) 셸에 비밀값이 찍히지 않게 보내지 않는다.
        if (lastLine() !== line) {
          say(tr`${i + 1}단계 중단: 입력하는 사이 서버의 물음이 바뀌어 비밀값을 보내지 않았습니다`);
          return 'stopped';
        }
      }
      if (value == null) {
        say(tr`${i + 1}단계 중단: 저장된 비밀값을 읽을 수 없습니다`);
        return 'error';
      }
      asked = step.masked ? lastLine() : '';
      if (!step.masked) shell = lastLine();
      buf = '';
      fresh = false;
      sent();
      const shown = step.masked ? tr`(비밀값)` : value;
      if (step.hold && !step.masked) {
        note(tr`${at(i)} 입력만 함 (Enter 대기): ${shown}`);
        say(tr`다음 명령을 입력해 두었습니다. 확인하고 Enter 를 누르면 실행하고 이어 갑니다 (Ctrl+C 를 누르면 중단)`);
        entry.stream.write(value);
        report(i, 'hold');
        await held();
        if (stopped || entry.closed) return 'stopped';
        note(tr`${at(i)} Enter 로 실행`);
        buf = '';
      } else {
        note(tr`${at(i)} 입력: ${shown}`);
        entry.stream.write(`${value}\r`);
      }
    }
    sentAll = true;
    if (opts.doneText) say(opts.doneText);
    return 'done';
  })().then((result) => {
    note({ done: tr`끝: 모든 단계 입력`, stopped: tr`끝: 중단됨`, rejected: tr`끝: 비밀값이 거부되어 중단`, timeout: tr`끝: 기다리던 문구가 나오지 않아 중단`, nomatch: tr`끝: 확인할 문구가 나오지 않아 중단`, error: tr`끝: 오류로 중단` }[result] || result);
    return result;
  }).finally(() => {
    stopped = true;
    report(null);
    if (entry.auto === auto) entry.auto = null;
  });
}

function teardown(entry) {
  entry.closed = true;
  entry.auto?.stop();
  for (const tap of entry.taps || []) tap(null); // 받아 적던 쪽에 닫혔음을 알린다
  for (const c of [...entry.clients].reverse()) {
    try {
      c.end();
    } catch {}
  }
}

async function open(paneId, sessionId, cols, rows, cb) {
  close(paneId);
  const entry = { clients: [], stream: null, sftp: null, auto: null, closed: false, cb, tail: '', taps: new Set() };
  conns.set(paneId, entry);
  try {
    const chain = buildChain(sessionId);
    let sock;
    for (let i = 0; i < chain.length; i++) {
      const s = chain[i];
      const last = i === chain.length - 1;
      cb.onStatus(tr`${last ? '' : tr`[점프] `}${s.user}@${s.host}:${s.port} 연결 중...`);
      const c = await connectOne(s, sock);
      if (entry.closed) {
        c.end();
        throw new Error(tr`취소되었습니다`);
      }
      entry.clients.push(c);
      if (!last) {
        const n = chain[i + 1];
        sock = await new Promise((res, rej) =>
          c.forwardOut('127.0.0.1', 0, n.host, n.port, (e, st) => (e ? rej(new Error(tr`점프 실패 (${n.host}:${n.port}): ${e.message}`)) : res(st))));
      }
    }
    const client = entry.clients.at(-1);
    const env = { LANG: process.env.LANG || 'en_US.UTF-8' };
    const stream = await new Promise((res, rej) =>
      client.shell({ term: 'xterm-256color', cols, rows }, { env }, (e, st) => (e ? rej(e) : res(st))));
    if (entry.closed) throw new Error(tr`취소되었습니다`);
    entry.stream = stream;
    const end = () => {
      if (entry.closed) return;
      teardown(entry);
      if (conns.get(paneId) === entry) conns.delete(paneId);
      cb.onClose();
    };
    const steps = deps.getLoginSteps(chain.at(-1));
    if (steps.length) runSteps(entry, steps, cb, { onProgress: cb.onAuto, log: (text) => log(paneId, tr`자동 입력 ${text}`) });
    const onData = (d) => {
      cb.onData(d);
      // 작업을 시작할 때 지금 셸 프롬프트가 떠 있는지 보려고 출력의 끝부분만 메모리에 둔다.
      entry.tail = (entry.tail + d.toString()).slice(-2000);
      entry.auto?.feed(d);
      for (const tap of entry.taps) tap(d);
    };
    stream.on('data', onData);
    stream.stderr.on('data', onData);
    stream.on('close', end);
    for (const c of entry.clients) c.on('close', end);
  } catch (e) {
    teardown(entry);
    if (conns.get(paneId) === entry) conns.delete(paneId);
    throw e;
  }
}

function write(paneId, data) {
  const entry = conns.get(paneId);
  if (!entry?.stream) return;
  // 사용자가 직접 입력하기 시작하면 남은 자동 입력은 하지 않는다.
  // 입력해 둔 명령의 실행을 기다리는 중이면, Enter 로 이어 가고 Ctrl+C / Ctrl+D 로 중단한다.
  const text = data.toString('latin1');
  if (entry.auto && !TERM_REPLY.test(text)) {
    if (!entry.auto.holding || /[\x03\x04]/.test(text)) entry.auto.stop(tr`직접 입력이 있어 남은 단계를 중단했습니다`);
    else if (text.includes('\r')) entry.auto.resume();
  }
  entry.stream.write(data);
}

function resize(paneId, cols, rows) {
  conns.get(paneId)?.stream?.setWindow(rows, cols, 0, 0);
}

function close(paneId) {
  const entry = conns.get(paneId);
  if (!entry) return;
  conns.delete(paneId);
  teardown(entry);
}

function closeAll() {
  for (const id of [...conns.keys()]) close(id);
}

// ---- 터미널의 현재 폴더 ----
// 같은 접속의 별도 명령 통로에서, 터미널 셸(또는 그 위에서 실행 중인 프로그램)의 작업 폴더를 읽는다.
// 터미널에는 아무것도 입력하지 않는다. 읽을 수 없으면(다른 계정으로 전환한 경우 등) null.
//
// 서버마다 사정이 달라 아래를 견디게 짰다 (Ubuntu 컨테이너의 sshd 로 하나씩 재현해 확인, 2026-12):
// - 접속할 때 안내문을 찍는 서버: 결과 줄 앞에 표식(SOLDECK_CWD=)을 붙여 그 줄만 읽는다.
// - ps 가 없는 서버: Linux 에서는 /proc 만 읽는다. /proc 가 없는 곳(macOS)에서만 ps, lsof 를 쓴다.
// - 로그인 셸이 csh 계열인 서버: 따옴표 안에 줄바꿈이 있으면 오류가 나므로 한 줄로 보낸다.
// - 세션 녹화처럼 셸을 감싸는 프로그램이 있는 서버: 감싼 프로그램 밑에서 다른 터미널을 쓰는 프로세스를 찾아 내려간다.
// 작은따옴표는 쓰지 않는다 (전체를 작은따옴표로 감싸 보낸다). 느낌표 뒤에 글자가 오는 표현도 쓰지 않는다 (csh 가 명령 기록으로 바꾸려 한다).
const CWD_MARK = 'SOLDECK_CWD=';
const CWD_SCRIPT = [
  // 닫는 괄호는 변수에 담아 쓴다 (macOS 의 오래된 bash 는 $( ) 안의 닫는 괄호를 명령의 끝으로 잘못 읽는다).
  'me=$PPID; t=; ty=; fg=; d=; rp=")";',
  'if [ -r /proc/$$/stat ]; then',
  // 프로세스마다 "번호 부모 터미널 앞쪽그룹" 한 줄씩 (stat 의 이름 칸에는 공백이 있을 수 있어 닫는 괄호 뒤부터 읽는다)
  '  L=$(for f in /proc/[0-9]*/stat; do read -r s < "$f" || continue; p=${f#/proc/}; p=${p%/stat}; s=${s##*$rp }; set -- $s; echo "$p $2 $5 $6"; done 2>/dev/null);',
  // 이 접속(부모 sshd)이 띄운, 터미널이 있는 프로세스 = 터미널 셸
  '  r=$(echo "$L" | while read p pp y g; do if [ "$pp" = "$me" ] && [ "$y" != 0 ]; then echo "$p $y $g"; break; fi; done); set -- $r; t=$1; ty=$2; fg=$3;',
  // 그 밑(3대까지)에 다른 터미널을 쓰는 프로세스가 있으면 그쪽이 실제 셸이다. 4번까지 내려간다.
  '  n=0; while [ -n "$t" ] && [ $n -lt 4 ]; do n=$((n+1)); fr=" $t "; hit=; k=0;',
  '    while [ -z "$hit" ] && [ $k -lt 3 ] && [ "$fr" != " " ]; do k=$((k+1));',
  '      hit=$(echo "$L" | while read p pp y g; do case "$fr" in (*" $pp "*) if [ "$y" != 0 ] && [ "$y" != "$ty" ]; then echo "$p $y $g"; break; fi;; esac; done);',
  '      fr=" $(echo "$L" | while read p pp y g; do case "$fr" in (*" $pp "*) printf "%s " "$p";; esac; done)";',
  '    done;',
  '    [ -n "$hit" ] || break; set -- $hit; t=$1; ty=$2; fg=$3;',
  '  done;',
  '  for p in $fg $t; do [ "$p" -gt 0 ] 2>/dev/null || continue; d=$(readlink "/proc/$p/cwd" 2>/dev/null); [ -z "$d" ] || break; done;',
  'else',
  '  t=$(ps -A -o pid=,ppid=,tty= 2>/dev/null | while read a b c; do if [ "$b" = "$me" ] && [ "$c" != "?" ] && [ "$c" != "??" ]; then echo "$a"; break; fi; done);',
  '  if [ -n "$t" ]; then fg=$(ps -o tpgid= -p "$t" 2>/dev/null | tr -d " "); for p in $fg $t; do d=$(lsof -a -d cwd -p "$p" -Fn 2>/dev/null | sed -n "s/^n//p" | head -n 1); [ -z "$d" ] || break; done; fi;',
  'fi;',
  `if [ -z "$t" ]; then echo "${CWD_MARK}-noshell"; elif [ -z "$d" ]; then echo "${CWD_MARK}-nocwd"; else printf "%s%s\\n" "${CWD_MARK}" "$d"; fi`,
];
const CWD_COMMAND = `exec /bin/sh -c '${CWD_SCRIPT.map((l) => l.trim()).join(' ')}'`;

function cwd(paneId) {
  const entry = conns.get(paneId);
  if (!entry?.stream) return Promise.resolve(null);
  entry.cwd ||= new Promise((resolve) => {
    let out = '';
    let err = '';
    let stream = null;
    const timer = setTimeout(() => { stream?.close(); resolve(null); }, 5000);
    // 명령 전문은 창마다 처음 한 번만 남기고, 그 뒤로는 결과만 남긴다.
    if (!entry.cwdLogged) {
      entry.cwdLogged = true;
      log(paneId, tr`exec (터미널 위치 조회에 쓰는 명령 전문)\n${CWD_SCRIPT.map((l) => `    ${l}`).join('\n')}`);
    }
    entry.clients.at(-1).exec(CWD_COMMAND, (e, st) => {
      if (e) { clearTimeout(timer); log(paneId, tr`exec 터미널 위치 조회 -> 실패: ${e.message}`); return resolve(null); }
      stream = st;
      st.on('data', (d) => { if (out.length < 65536) out += d; });
      st.stderr.on('data', (d) => { if (err.length < 400) err += d; });
      st.on('close', () => {
        clearTimeout(timer);
        // 안내문 같은 다른 출력이 섞여도 표식이 붙은 마지막 줄만 본다.
        const line = out.split('\n').reverse().find((l) => l.startsWith(CWD_MARK));
        const dir = line ? line.slice(CWD_MARK.length).replace(/\r$/, '') : '';
        const ok = dir.startsWith('/') && dir.length < 4096;
        let seen = dir;
        if (!ok) {
          const why = dir === '-noshell' ? tr`터미널 셸을 찾지 못했습니다`
            : dir === '-nocwd' ? tr`셸의 위치를 읽을 권한이 없습니다`
              : tr`서버가 조회 명령을 실행하지 못했습니다${err.trim() ? `: ${err.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 120)}` : ''}`;
          seen = tr`알 수 없음 (${why})`;
        }
        // Enter 마다 조회하므로, 결과가 바뀌었을 때만 기록한다.
        if (seen !== entry.cwdSeen) log(paneId, tr`exec 터미널 위치 조회 -> ${seen}`);
        entry.cwdSeen = seen;
        resolve(ok ? dir : null);
      });
    });
  }).finally(() => { entry.cwd = null; });
  return entry.cwd;
}

// ---- 열린 터미널에 단계 입력 (작업) ----
function checkAuto(paneId) {
  const entry = conns.get(paneId);
  if (!entry?.stream) throw new Error(tr`연결되지 않은 세션입니다`);
  if (entry.auto) throw new Error(tr`자동 입력이 아직 진행 중입니다`);
  return entry;
}

// 터미널에 직접 친 것과 같은 통로로 단계를 차례로 입력한다. 끝난 이유를 돌려준다.
async function runAuto(paneId, steps, opts) {
  const entry = checkAuto(paneId);
  const label = `${opts.tag || ''}${opts.name ? ` "${opts.name}"` : ''}`.trim();
  return runSteps(entry, steps, entry.cb, { ...opts, promptOnly: true, seed: entry.tail, log: (text) => log(paneId, `${label} ${text}`.trim()) });
}

// ---- 터미널 출력 받아 적기 (작업 실행 기록용) ----
// 지금부터 이 터미널에 나오는 출력을 메모리에 받아 적는다. 터미널에는 아무것도 보내지 않는다.
// 너무 길면 앞부분 조금과 끝부분을 남기고 가운데를 버린다.
// finish(waitMs): 마지막 명령의 출력이 끝날 때까지 더 받은 뒤 받아 적은 글을 돌려준다. 끝났다고 보는 때는
// 프롬프트로 끝난 줄에서 출력이 잠깐 멈췄을 때, 프롬프트가 아니어도 출력이 한동안 없을 때, waitMs 가 지났을 때,
// 연결이 닫히거나 다른 자동 입력이 시작됐을 때다.
const CAPTURE_HEAD = 64 * 1024;
const CAPTURE_TAIL = 960 * 1024;
const CAPTURE_QUIET = 1500;
const CAPTURE_IDLE = 15000;
function startCapture(paneId) {
  const entry = conns.get(paneId);
  if (!entry?.stream) return null;
  const decoder = new StringDecoder('utf8');
  let head = '';
  let body = '';
  let cut = false;
  let wake = () => {};
  const tap = (d) => {
    if (d) {
      body += decoder.write(d);
      if (body.length > CAPTURE_HEAD + CAPTURE_TAIL) {
        if (!cut) {
          head = body.slice(0, CAPTURE_HEAD);
          cut = true;
        }
        body = body.slice(-CAPTURE_TAIL);
      }
    }
    wake();
  };
  entry.taps.add(tap);
  const text = () => {
    entry.taps.delete(tap);
    return cut ? `${head}\n\n${tr`... (가운데 생략) ...`}\n\n${body}` : body;
  };
  return {
    cancel: () => { entry.taps.delete(tap); },
    finish: (waitMs) => new Promise((resolve) => {
      let quiet = null;
      let idle = null;
      const done = () => {
        clearTimeout(quiet);
        clearTimeout(idle);
        clearTimeout(deadline);
        wake = () => {};
        resolve(text());
      };
      const deadline = setTimeout(done, waitMs);
      wake = () => {
        clearTimeout(quiet);
        clearTimeout(idle);
        if (entry.closed || entry.auto) return done();
        quiet = setTimeout(() => {
          if (PROMPT.test(body.slice(-2000).replace(ANSI, '').split(/[\r\n]/).pop().trim())) done();
        }, CAPTURE_QUIET);
        idle = setTimeout(done, CAPTURE_IDLE);
      };
      wake();
    }),
  };
}

// 진행 중인 자동 입력(접속 후 자동 입력, 작업)을 사용자가 멈춘다.
function stopAuto(paneId) {
  conns.get(paneId)?.auto?.stop(tr`남은 단계를 중단했습니다`);
}

const count = () => [...conns.values()].filter((e) => e.stream).length;

function getSftp(paneId) {
  const entry = conns.get(paneId);
  if (!entry?.stream) return Promise.reject(new Error(tr`연결되지 않은 세션입니다`));
  if (!entry.sftp) log(paneId, tr`subsystem sftp (SFTP 통로 열기)`);
  entry.sftp ||= new Promise((res, rej) => entry.clients.at(-1).sftp((e, s) => (e ? rej(e) : res(s)))).catch((e) => {
    entry.sftp = null;
    throw new Error(tr`SFTP를 열 수 없습니다: ${e.message}`);
  });
  return entry.sftp;
}

module.exports = { init, open, write, resize, close, closeAll, count, getSftp, cwd, log, checkAuto, runAuto, stopAuto, startCapture };
