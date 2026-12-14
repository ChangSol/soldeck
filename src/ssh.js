'use strict';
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
const PROMPT = /[$#%>]$/;

// opts.ask(step) -> Promise<string|null>: 저장하지 않은 비밀값(step.ask)을 그 물음이 나왔을 때 사용자에게 받아 온다.
// opts: { tag, timeout, promptOnly, seed, doneText, ask } -> Promise<'done' | 'stopped' | 'rejected' | 'timeout' | 'error'>
function runSteps(entry, steps, cb, opts = {}) {
  const tag = opts.tag || tr`자동 입력`;
  let buf = opts.seed || '';
  let fresh = false; // 이번 단계를 기다리기 시작한 뒤 출력이 있었는지
  let stopped = false;
  let sentAll = false; // 모든 단계를 보내고 마지막 비밀값의 거부 여부만 지켜보는 중
  let wake = () => {};
  const say = (text) => cb.onStatus(`\r\n\x1b[33m[${tag}] ${text}`);
  const auto = {
    holding: false,
    feed(d) {
      buf = (buf + d.toString()).slice(-4000);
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
      if (matches(steps[j + 1], line)) return j + 1;
    }
    return -1;
  };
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
        i = result - 1;
        continue;
      }
      let value = step.send;
      if (step.ask && opts.ask) {
        const line = lastLine();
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
      buf = '';
      fresh = false;
      if (step.hold && !step.masked) {
        say(tr`다음 명령을 입력해 두었습니다. 확인하고 Enter 를 누르면 실행하고 이어 갑니다 (Ctrl+C 를 누르면 중단)`);
        entry.stream.write(value);
        await held();
        if (stopped || entry.closed) return 'stopped';
        buf = '';
      } else {
        entry.stream.write(`${value}\r`);
      }
    }
    sentAll = true;
    if (opts.doneText) say(opts.doneText);
    return 'done';
  })().finally(() => {
    stopped = true;
    if (entry.auto === auto) entry.auto = null;
  });
}

function teardown(entry) {
  entry.closed = true;
  entry.auto?.stop();
  for (const c of [...entry.clients].reverse()) {
    try {
      c.end();
    } catch {}
  }
}

async function open(paneId, sessionId, cols, rows, cb) {
  close(paneId);
  const entry = { clients: [], stream: null, sftp: null, auto: null, closed: false, cb, tail: '' };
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
    if (steps.length) runSteps(entry, steps, cb);
    const onData = (d) => {
      cb.onData(d);
      // 작업을 시작할 때 지금 셸 프롬프트가 떠 있는지 보려고 출력의 끝부분만 메모리에 둔다.
      entry.tail = (entry.tail + d.toString()).slice(-2000);
      entry.auto?.feed(d);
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
const CWD_SCRIPT = [
  't=$(ps -A -o pid=,ppid=,tty= 2>/dev/null | while read a b c; do if [ "$b" = "$PPID" ] && [ "$c" != "?" ] && [ "$c" != "??" ]; then echo "$a"; break; fi; done)',
  '[ -n "$t" ] || exit 1',
  'f=$(ps -o tpgid= -p "$t" 2>/dev/null | tr -d " ")',
  'for p in $f $t; do',
  '  d=$(readlink "/proc/$p/cwd" 2>/dev/null)',
  '  [ -n "$d" ] || d=$(lsof -a -d cwd -p "$p" -Fn 2>/dev/null | sed -n "s/^n//p" | head -n 1)',
  '  if [ -n "$d" ]; then printf "%s\\n" "$d"; exit 0; fi',
  'done',
  'exit 1',
].join('\n');

function cwd(paneId) {
  const entry = conns.get(paneId);
  if (!entry?.stream) return Promise.resolve(null);
  entry.cwd ||= new Promise((resolve) => {
    let out = '';
    let stream = null;
    const timer = setTimeout(() => { stream?.close(); resolve(null); }, 5000);
    // 명령 전문은 창마다 처음 한 번만 남기고, 그 뒤로는 결과만 남긴다.
    if (!entry.cwdLogged) {
      entry.cwdLogged = true;
      log(paneId, tr`exec (터미널 위치 조회에 쓰는 명령 전문)\n${CWD_SCRIPT.split('\n').map((l) => `    ${l}`).join('\n')}`);
    }
    entry.clients.at(-1).exec(`exec /bin/sh -c '${CWD_SCRIPT}'`, (e, st) => {
      if (e) { clearTimeout(timer); log(paneId, tr`exec 터미널 위치 조회 -> 실패: ${e.message}`); return resolve(null); }
      stream = st;
      st.on('data', (d) => { out += d; });
      st.stderr.on('data', () => {});
      st.on('close', () => {
        clearTimeout(timer);
        const dir = out.split('\n')[0];
        const ok = dir.startsWith('/') && dir.length < 4096;
        // Enter 마다 조회하므로, 결과가 바뀌었을 때만 기록한다.
        const seen = ok ? dir : tr`알 수 없음`;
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
  return runSteps(entry, steps, entry.cb, { ...opts, promptOnly: true, seed: entry.tail });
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

module.exports = { init, open, write, resize, close, closeAll, count, getSftp, cwd, log, checkAuto, runAuto };
