'use strict';
const { app, safeStorage } = require('electron');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { tr } = require('./i18n');

// 세션 목록(호스트, 사용자명, 호스트 키 지문 포함) 전체를 macOS Keychain 키로 암호화해 저장한다.
let data = null;
const file = () => path.join(app.getPath('userData'), 'sessions.enc');
const legacyFile = () => path.join(app.getPath('userData'), 'sessions.json'); // 0.1.0 의 평문 파일

function requireEncryption() {
  if (!safeStorage.isEncryptionAvailable()) throw new Error(tr`이 Mac에서 Keychain 암호화를 쓸 수 없습니다`);
}

// 자주 쓰는 명령의 처음 예시. 한 번 채운 뒤에는 사용자가 고치거나 지운 대로 둔다.
// {file}: SFTP 패널에서 고른 파일, {dir}: SFTP 패널의 현재 폴더
const DEFAULT_SNIPPETS = [
  { name: '다른 서버로 파일 보내기', command: 'scp {file} 사용자@서버:/경로/' },
  { name: '다른 서버로 폴더 보내기', command: 'scp -r {file} 사용자@서버:/경로/' },
  { name: '다른 서버에서 파일 가져오기', command: 'scp 사용자@서버:/경로/파일 {dir}/' },
  { name: '폴더 동기화 (rsync)', command: 'rsync -avz --progress {file} 사용자@서버:/경로/' },
  { name: '디스크 사용량', command: 'df -h' },
];

function normalize(d) {
  d.sessions ||= [];
  d.folders ||= [];
  d.knownHosts ||= {};
  if (!Array.isArray(d.snippets)) d.snippets = DEFAULT_SNIPPETS.map((s) => ({ id: crypto.randomUUID(), ...s }));
  if (!Array.isArray(d.deploys)) d.deploys = [];
  d.settings ||= {};
  if (!Array.isArray(d.runs)) d.runs = [];
  return d;
}

// 읽을 수 없으면 예외를 던진다. 빈 상태로 시작해 기존 파일을 덮어쓰는 일이 없게 하기 위해서다.
function load() {
  if (data) return data;
  requireEncryption();
  const f = file();
  if (fs.existsSync(f)) {
    try {
      data = normalize(JSON.parse(safeStorage.decryptString(fs.readFileSync(f))));
    } catch (e) {
      throw new Error(tr`저장된 세션 파일을 복호화할 수 없습니다 (${e.message})`);
    }
    return data;
  }
  const old = legacyFile();
  if (fs.existsSync(old)) {
    data = normalize(JSON.parse(fs.readFileSync(old, 'utf8')));
    save();
    fs.unlinkSync(old);
    return data;
  }
  data = normalize({});
  return data;
}

function save() {
  requireEncryption();
  const f = file();
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = `${f}.tmp`;
  fs.writeFileSync(tmp, safeStorage.encryptString(JSON.stringify(data)), { mode: 0o600 });
  fs.renameSync(tmp, f);
}

// 복호화할 수 없는 파일을 옆으로 옮겨 두고 빈 상태로 시작한다.
function resetWithBackup() {
  const stamp = Date.now();
  for (const f of [file(), legacyFile()]) if (fs.existsSync(f)) fs.renameSync(f, `${f}.unreadable-${stamp}`);
  data = normalize({});
}

const str = (v, max) => String(v ?? '').trim().slice(0, max);
const normFolder = (p) => String(p ?? '').split('/').map((s) => s.trim()).filter(Boolean).join('/');

function enc(plain) {
  requireEncryption();
  return safeStorage.encryptString(plain).toString('base64');
}

function getSecret(session, kind) {
  const v = session?.secret?.[kind];
  if (!v) return null;
  try {
    return safeStorage.decryptString(Buffer.from(v, 'base64'));
  } catch {
    return null;
  }
}

// 접속 후 자동 입력 단계. 비밀값은 암호화해 enc 에 두고, 값을 비워 보내면 같은 id 의 기존 값을 유지한다.
const MAX_STEPS = 20;
// deploy: 작업의 단계. "Enter 직접"(hold)과 "매번 묻기"(ask, 값을 저장하지 않음)를 쓸 수 있다.
function normSteps(input, prev, deploy = false) {
  if (!Array.isArray(input)) return prev?.steps || [];
  if (input.length > MAX_STEPS) throw new Error(tr`자동 입력은 ${MAX_STEPS}단계까지 넣을 수 있습니다`);
  const out = [];
  for (const raw of input) {
    const old = prev?.steps?.find((p) => p.id === raw?.id);
    // 편집 창에서 복사한 단계: 저장된 비밀값은 화면에 없으므로, 원본 단계의 암호문을 그대로 이어받는다.
    const src = prev?.steps?.find((p) => p.id === raw?.copyOf);
    const send = String(raw?.send ?? '').replace(/[\r\n]+/g, '').slice(0, 2000);
    const step = { id: old ? old.id : crypto.randomUUID(), wait: str(raw?.wait, 200), send: '', masked: !!raw?.masked };
    // 출력 확인(작업 전용): 보내는 것 없이, 앞 명령의 출력에 그 문구가 나오는지만 본다.
    if (deploy && raw?.expect) {
      if (!step.wait) throw new Error(tr`출력 확인 단계에는 찾을 문구를 적으세요 (예: 기동 완료)`);
      if (!out.length) throw new Error(tr`출력 확인은 첫 단계로 둘 수 없습니다. 출력을 낼 명령 뒤에 두세요`);
      out.push({ id: step.id, wait: step.wait, send: '', masked: false, expect: true });
      continue;
    }
    if (step.masked) {
      if (deploy && raw?.ask) step.ask = true;
      else if (send) step.enc = enc(send);
      else if (old?.masked && old.enc) step.enc = old.enc;
      else if (src?.masked && src.enc) step.enc = src.enc;
      else throw new Error(tr`비밀값 단계에 보낼 값을 입력하세요`);
    } else {
      if (!step.wait && !send) continue;
      step.send = send;
      if (deploy && raw?.hold && send) step.hold = true;
    }
    out.push(step);
  }
  return out;
}

// -> [{ wait, send, masked, hold, ask }]. 복호화할 수 없는 비밀값과 매번 묻는 비밀값은 send 가 null 이다.
function plainSteps(steps) {
  return (steps || []).map((st) => {
    if (!st.masked) return { wait: st.wait, send: st.send, masked: false, hold: !!st.hold, expect: !!st.expect };
    if (st.ask) return { wait: st.wait, send: null, masked: true, hold: false, ask: true };
    let send = null;
    try {
      send = safeStorage.decryptString(Buffer.from(st.enc, 'base64'));
    } catch {}
    return { wait: st.wait, send, masked: true, hold: false };
  });
}
const getLoginSteps = (session) => plainSteps(session?.steps);
const getDeploySteps = (dp) => plainSteps(dp?.steps);
// 화면으로 보낼 때는 암호화된 값도 빼고, 값이 있는지만 알린다.
const publicSteps = (steps) => (steps || []).map(({ enc: saved, ...st }) => ({ ...st, hasValue: !!saved }));

function allFolders() {
  const d = load();
  const set = new Set();
  for (const f of [...d.folders, ...d.sessions.map((s) => s.folder)]) {
    const parts = normFolder(f).split('/').filter(Boolean);
    for (let i = 1; i <= parts.length; i++) set.add(parts.slice(0, i).join('/'));
  }
  return [...set].sort((a, b) => a.localeCompare(b));
}

function publicState() {
  const d = load();
  return {
    sessions: d.sessions.map(({ secret, steps, ...s }) => ({
      ...s,
      hasPassword: !!secret?.password,
      hasPassphrase: !!secret?.passphrase,
      steps: publicSteps(steps),
    })),
    folders: allFolders(),
    snippets: d.snippets,
    lang: getLang(),
    deploys: d.deploys.map(({ steps, lastFile, ...dp }) => ({ ...dp, steps: publicSteps(steps) })),
  };
}

const getSession = (id) => load().sessions.find((s) => s.id === id) || null;

function saveSession(input) {
  const d = load();
  const prev = input.id ? getSession(input.id) : null;
  const s = {
    id: prev ? prev.id : crypto.randomUUID(),
    name: str(input.name, 100),
    host: str(input.host, 255),
    port: Number(input.port) || 22,
    user: str(input.user, 100),
    auth: ['password', 'key', 'agent'].includes(input.auth) ? input.auth : 'password',
    keyPath: str(input.keyPath, 1024),
    folder: normFolder(input.folder),
    jumpId: input.jumpId || null,
    legacy: !!input.legacy,
    secret: { ...(prev?.secret || {}) },
    steps: normSteps(input.steps, prev),
  };
  if (!s.host) throw new Error(tr`호스트를 입력하세요`);
  if (!s.user) throw new Error(tr`사용자를 입력하세요`);
  if (!Number.isInteger(s.port) || s.port < 1 || s.port > 65535) throw new Error(tr`포트는 1~65535 사이여야 합니다`);
  if (s.auth === 'key' && !s.keyPath) throw new Error(tr`키 파일을 지정하세요`);
  if (!s.name) s.name = s.host;

  if (s.jumpId) {
    for (let id = s.jumpId, n = 0; id; n++) {
      if (id === s.id || n > 20) throw new Error(tr`점프 호스트 설정이 순환합니다`);
      const j = getSession(id);
      if (!j) throw new Error(tr`점프 호스트 세션을 찾을 수 없습니다`);
      id = j.jumpId;
    }
  }

  if (typeof input.password === 'string' && input.password !== '') s.secret.password = enc(input.password);
  if (input.clearPassword) delete s.secret.password;
  if (typeof input.passphrase === 'string' && input.passphrase !== '') s.secret.passphrase = enc(input.passphrase);
  if (input.clearPassphrase) delete s.secret.passphrase;

  if (prev) d.sessions[d.sessions.indexOf(prev)] = s;
  else d.sessions.push(s);
  save();
  return s;
}

function duplicateSession(id) {
  const d = load();
  const src = getSession(id);
  if (!src) throw new Error(tr`세션을 찾을 수 없습니다`);
  d.sessions.push({ ...src, secret: { ...src.secret }, steps: (src.steps || []).map((st) => ({ ...st })), id: crypto.randomUUID(), name: tr`${src.name} (복사)` });
  save();
}

function deleteSession(id) {
  const d = load();
  d.sessions = d.sessions.filter((s) => s.id !== id);
  for (const s of d.sessions) if (s.jumpId === id) s.jumpId = null;
  for (const dp of d.deploys) if (dp.sessionId === id) dp.sessionId = null;
  save();
}

function addFolder(p) {
  const d = load();
  const f = normFolder(p);
  if (!f) throw new Error(tr`폴더 이름을 입력하세요`);
  if (!d.folders.includes(f)) d.folders.push(f);
  save();
}

// 폴더와 하위 폴더를 지우고, 안에 있던 세션은 상위 폴더로 옮긴다.
function deleteFolder(p) {
  const d = load();
  const f = normFolder(p);
  if (!f) return;
  const parent = f.includes('/') ? f.slice(0, f.lastIndexOf('/')) : '';
  const inside = (x) => x === f || String(x || '').startsWith(`${f}/`);
  d.folders = d.folders.filter((x) => !inside(x));
  for (const s of d.sessions) if (inside(s.folder)) s.folder = parent;
  save();
}

// ---- 자주 쓰는 명령 ----
const MAX_SNIPPETS = 100;
function saveSnippet(input) {
  const d = load();
  const prev = d.snippets.find((s) => s.id === input?.id);
  const command = String(input?.command ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').trim().slice(0, 2000);
  if (!command) throw new Error(tr`명령을 입력하세요`);
  const sn = { id: prev ? prev.id : crypto.randomUUID(), name: str(input.name, 60) || command.slice(0, 40), command };
  if (prev) d.snippets[d.snippets.indexOf(prev)] = sn;
  else if (d.snippets.length >= MAX_SNIPPETS) throw new Error(tr`명령은 ${MAX_SNIPPETS}개까지 저장할 수 있습니다`);
  else d.snippets.push(sn);
  save();
}

function deleteSnippet(id) {
  const d = load();
  d.snippets = d.snippets.filter((s) => s.id !== id);
  save();
}

const getSnippet = (id) => load().snippets.find((s) => s.id === id) || null;

// ---- 작업 (파일을 올리고 명령을 차례로 입력. 배포가 대표적인 쓰임새라 코드에서는 deploy 라고 부른다) ----
// 파일을 접속한 서버(베스천)에 올린 뒤, 대상 서버마다 같은 단계를 터미널에 입력한다.
const MAX_DEPLOYS = 50;
const MAX_HOSTS = 20;
// 대상 서버 이름은 명령에 그대로 들어가므로, 옵션(-o...)이나 셸 문법으로 읽힐 수 있는 글자를 받지 않는다.
const HOST = /^[A-Za-z0-9][\w.-]*(@[A-Za-z0-9][\w.-]*)?$/;
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
function saveDeploy(input) {
  const d = load();
  const prev = d.deploys.find((x) => x.id === input?.id);
  const hosts = [...new Set(String(input?.hosts ?? '').split(/[\s,]+/).filter(Boolean))];
  if (hosts.length > MAX_HOSTS) throw new Error(tr`반복할 서버는 ${MAX_HOSTS}대까지 넣을 수 있습니다`);
  const bad = hosts.find((x) => x.length > 255 || !HOST.test(x));
  if (bad) throw new Error(tr`반복할 서버 이름에 쓸 수 없는 글자가 있습니다: ${bad.slice(0, 40)}`);
  const remoteDir = str(input?.remoteDir, 1024);
  if (CONTROL.test(remoteDir)) throw new Error(tr`올릴 폴더 경로에 제어 문자가 들어 있습니다`);
  const steps = normSteps(input?.steps, prev, true);
  if (!steps.length) throw new Error(tr`입력할 단계를 하나 이상 넣으세요`);
  // 문구 없이 콜론으로 끝나는 줄마다 보내면, 배포 스크립트의 다른 물음에 비밀번호가 들어가 화면과 로그에 남을 수 있다.
  if (steps.some((st) => st.masked && !st.wait)) throw new Error(tr`비밀값 단계에는 "기다릴 문구"를 적으세요 (예: [sudo]). 그 문구가 나온 물음에만 보냅니다`);
  // 파일을 올리지 않는 작업 (명령만 차례로 입력). 따로 끄지 않으면 올린다.
  const upload = input?.upload !== false;
  if (!upload && steps.some((st) => /\{(file|name)\}/.test(`${st.wait}${st.send}`))) throw new Error(tr`{file}, {name} 을 쓰려면 "내 Mac 의 파일 올리기"를 켜세요`);
  if (!hosts.length && steps.some((st) => `${st.wait}${st.send}`.includes('{host}'))) throw new Error(tr`{host} 를 쓰려면 "반복할 서버"를 적으세요`);
  // 실행할 세션 (선택). 지정하면 작업을 누를 때 그 세션에 접속부터 한다.
  // 접속 후 자동 입력으로 터미널이 다른 서버로 넘어가는 세션은 받지 않는다 (파일은 처음 서버에, 명령은 넘어간 서버에 들어가 어긋난다).
  const session = input?.sessionId ? getSession(input.sessionId) : null;
  if (input?.sessionId && !session) throw new Error(tr`작업에 지정한 세션을 찾을 수 없습니다`);
  if (session?.steps?.length) throw new Error(tr`"접속 후 자동 입력"이 있는 세션은 작업에 지정할 수 없습니다. 터미널이 다른 서버로 넘어가면 파일과 명령이 어긋납니다`);
  const dp = { id: prev ? prev.id : crypto.randomUUID(), name: str(input?.name, 60) || tr`작업`, sessionId: session ? session.id : null, upload, remoteDir, hosts, steps, lastFile: prev?.lastFile || '' };
  if (prev) d.deploys[d.deploys.indexOf(prev)] = dp;
  else if (d.deploys.length >= MAX_DEPLOYS) throw new Error(tr`작업은 ${MAX_DEPLOYS}개까지 저장할 수 있습니다`);
  else d.deploys.push(dp);
  save();
}

// ---- 작업 실행 기록 ----
// 언제 어떤 작업을 돌렸고 어떻게 끝났는지를 남긴다 (다른 데이터와 같이 암호화해 저장). 명령의 출력이나 비밀값은 남기지 않는다.
const MAX_RUNS = 300;
const RESULTS = ['done', 'stopped', 'rejected', 'timeout', 'nomatch', 'error', 'upload'];
function addDeployRun(run) {
  const d = load();
  d.runs.push({
    id: String(run.id), name: str(run.name, 60), at: Number(run.at) || Date.now(), ms: Math.max(0, Number(run.ms) || 0),
    file: str(run.file, 255), hosts: (run.hosts || []).map((x) => str(x, 255)).slice(0, MAX_HOSTS),
    result: RESULTS.includes(run.result) ? run.result : 'error', step: Number(run.step) || 0, total: Number(run.total) || 0,
    error: str(run.error, 300),
  });
  if (d.runs.length > MAX_RUNS) d.runs.splice(0, d.runs.length - MAX_RUNS);
  save();
}
const getDeployRuns = (id) => load().runs.filter((r) => r.id === id);
function clearDeployRuns(id) {
  const d = load();
  d.runs = d.runs.filter((r) => r.id !== id);
  save();
}

// 작업 복제. 저장된 비밀값(암호문)도 그대로 이어받는다. 실행 기록과 마지막 파일은 옮기지 않는다.
function duplicateDeploy(id) {
  const d = load();
  const src = getDeploy(id);
  if (!src) throw new Error(tr`작업을 찾을 수 없습니다`);
  if (d.deploys.length >= MAX_DEPLOYS) throw new Error(tr`작업은 ${MAX_DEPLOYS}개까지 저장할 수 있습니다`);
  const copy = { ...src, hosts: [...src.hosts], steps: src.steps.map((st) => ({ ...st, id: crypto.randomUUID() })), id: crypto.randomUUID(), name: str(tr`${src.name} (복사)`, 60), lastFile: '' };
  d.deploys.splice(d.deploys.indexOf(src) + 1, 0, copy);
  save();
  return copy;
}

// 내보내기용: 작업 설정만 뽑는다. 비밀값은 암호문도 넣지 않고, 실행할 세션은 이름만 넣는다 (가져올 때 같은 이름의 세션에 잇는다).
function exportDeploys(ids) {
  const d = load();
  const pick = Array.isArray(ids) ? d.deploys.filter((dp) => ids.includes(dp.id)) : d.deploys;
  return pick.map((dp) => ({
    name: dp.name,
    session: getSession(dp.sessionId)?.name || '',
    upload: dp.upload !== false,
    remoteDir: dp.remoteDir || '',
    hosts: [...dp.hosts],
    steps: dp.steps.map((st) => {
      const kind = st.expect ? 'expect' : st.masked ? (st.ask ? 'ask' : 'secret') : (st.hold ? 'hold' : 'cmd');
      return { kind, send: kind === 'cmd' || kind === 'hold' ? st.send : '', wait: st.wait || '' };
    }),
  }));
}

function deleteDeploy(id) {
  const d = load();
  d.deploys = d.deploys.filter((x) => x.id !== id);
  d.runs = d.runs.filter((r) => r.id !== id);
  save();
}

const getDeploy = (id) => load().deploys.find((x) => x.id === id) || null;

// 마지막에 고른 로컬 파일을 기억해, 다음 실행 때 파일 선택 창이 그 자리에서 열리게 한다.
function setDeployFile(id, file) {
  const dp = getDeploy(id);
  if (!dp || dp.lastFile === file) return;
  dp.lastFile = file;
  save();
}

// 화면 언어 (ko 가 기본)
const getLang = () => (load().settings.lang === 'en' ? 'en' : 'ko');
function setLang(lang) {
  load().settings.lang = lang === 'en' ? 'en' : 'ko';
  save();
}

const getKnownHost = (id) => load().knownHosts[id] || null;
function setKnownHost(id, fp) {
  load().knownHosts[id] = fp;
  save();
}

module.exports = {
  load, resetWithBackup, publicState, getSession, getSecret, getLoginSteps, saveSession, duplicateSession, deleteSession,
  addFolder, deleteFolder, saveSnippet, deleteSnippet, getSnippet, getKnownHost, setKnownHost,
  saveDeploy, duplicateDeploy, exportDeploys, deleteDeploy, getDeploy, getDeploySteps, setDeployFile, getLang, setLang, addDeployRun, getDeployRuns, clearDeployRuns,
};
