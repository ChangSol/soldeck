'use strict';
const { app, BrowserWindow, ipcMain, dialog, Menu, session, clipboard, shell, net } = require('electron');
const { fileURLToPath } = require('url');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const store = require('./src/store');
const ssh = require('./src/ssh');
const sftp = require('./src/sftp');
const sshconfig = require('./src/sshconfig');
const deploy = require('./src/deploy');
const i18n = require('./src/i18n');
const update = require('./src/update');

const { tr } = i18n;

const IMPORT_FOLDER = 'ssh-config';
const CLIP_MAX = 10 * 1024 * 1024;
const INDEX_HTML = path.join(__dirname, 'renderer', 'index.html');
let win = null;

// IPC 는 우리 창의 최상위 프레임이 앱 화면(index.html)을 띄운 상태일 때만 받는다.
function trusted(e) {
  try {
    const frame = e.senderFrame;
    return !!win && e.sender === win.webContents && frame === win.webContents.mainFrame && fileURLToPath(frame.url) === INDEX_HTML;
  } catch {
    return false;
  }
}

const send = (channel, ...args) => {
  if (win && !win.isDestroyed()) win.webContents.send(channel, ...args);
};

// ---- 렌더러에 값을 물어보는 프롬프트 (비밀번호, OTP 등) ----
let promptSeq = 0;
const pendingPrompts = new Map();
function prompt(text, secret) {
  if (!win) return Promise.resolve(null);
  return new Promise((resolve) => {
    const id = ++promptSeq;
    pendingPrompts.set(id, resolve);
    send('ui:prompt', { id, text, secret: !!secret });
  });
}

async function confirm(message, detail, okLabel = tr`확인`, type = 'question') {
  const { response } = await dialog.showMessageBox(win, {
    type, message, detail, buttons: [okLabel, tr`취소`], defaultId: 1, cancelId: 1,
  });
  return response === 0;
}

// ---- 호스트 키 검증: 첫 접속 때 지문을 확인받고, 이후 바뀌면 경고한다 ----
// 같은 서버로 여러 창이 동시에 접속해도 확인 창은 한 번만 띄운다.
const verifying = new Map();
function verifyHost(s, key) {
  const fp = `SHA256:${crypto.createHash('sha256').update(key).digest('base64').replace(/=+$/, '')}`;
  const id = `[${s.host}]:${s.port}`;
  if (store.getKnownHost(id) === fp) return Promise.resolve(true);
  const k = `${id} ${fp}`;
  if (!verifying.has(k)) verifying.set(k, askHostKey(s, id, fp).finally(() => verifying.delete(k)));
  return verifying.get(k);
}

async function askHostKey(s, id, fp) {
  const known = store.getKnownHost(id);
  if (known === fp) return true;
  if (!win) return false;
  if (!known) {
    const { response } = await dialog.showMessageBox(win, {
      type: 'question',
      message: tr`처음 접속하는 서버입니다: ${s.host}:${s.port}`,
      detail: tr`호스트 키 지문\n${fp}\n\n지문이 맞으면 접속을 누르세요. 다음부터는 묻지 않습니다.`,
      buttons: [tr`접속`, tr`취소`], defaultId: 0, cancelId: 1,
    });
    if (response !== 0) return false;
  } else {
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning',
      message: tr`서버의 호스트 키가 바뀌었습니다: ${s.host}:${s.port}`,
      detail: tr`저장된 지문\n${known}\n\n지금 받은 지문\n${fp}\n\n서버를 재설치한 게 아니라면 중간자 공격일 수 있습니다.`,
      buttons: [tr`접속 취소`, tr`새 키를 신뢰하고 접속`], defaultId: 0, cancelId: 0,
    });
    if (response !== 1) return false;
  }
  store.setKnownHost(id, fp);
  return true;
}

ssh.init({ log: (paneId, text) => send('op:log', paneId, { t: Date.now(), text }), getSession: store.getSession, getSecret: store.getSecret, getLoginSteps: store.getLoginSteps, verifyHost, prompt });

function importSshConfig() {
  const state = store.publicState();
  const existing = new Map(state.sessions.filter((s) => s.folder === IMPORT_FOLDER).map((s) => [s.name, s.id]));
  const parsed = sshconfig.parse();
  const ids = new Map(existing);
  let added = 0;
  for (const h of parsed) {
    if (existing.has(h.name)) continue;
    ids.set(h.name, store.saveSession({ ...h, folder: IMPORT_FOLDER }).id);
    added++;
  }
  // ProxyJump 가 같은 config 안의 별칭이면 점프 호스트로 연결한다.
  const unresolved = [];
  for (const h of parsed) {
    if (!h.proxyJump || existing.has(h.name)) continue;
    const jumpId = ids.get(h.proxyJump);
    if (jumpId && jumpId !== ids.get(h.name)) {
      store.saveSession({ ...store.getSession(ids.get(h.name)), jumpId });
    } else {
      unresolved.push(`${h.name} -> ${h.proxyJump}`);
    }
  }
  return { added, skipped: parsed.length - added, unresolved };
}

function registerIpc() {
  const handle = (channel, fn) => ipcMain.handle(channel, (e, ...args) => {
    if (!trusted(e)) throw new Error(tr`허용되지 않은 요청입니다`);
    return fn(...args);
  });
  const on = (channel, fn) => ipcMain.on(channel, (e, ...args) => {
    if (trusted(e)) fn(...args);
  });
  const progress = (paneId) => (job) => send('sftp:progress', { ...job, paneId });

  handle('store:get', () => store.publicState());
  handle('store:saveSession', (input) => { store.saveSession(input); return store.publicState(); });
  handle('store:duplicateSession', (id) => { store.duplicateSession(id); return store.publicState(); });
  handle('store:deleteSession', async (id) => {
    const s = store.getSession(id);
    if (s && await confirm(tr`세션 "${s.name}"을(를) 삭제할까요?`, tr`저장된 비밀번호도 함께 지워집니다.`, tr`삭제`, 'warning')) store.deleteSession(id);
    return store.publicState();
  });
  handle('store:addFolder', (p) => { store.addFolder(p); return store.publicState(); });
  handle('store:deleteFolder', async (p) => {
    if (await confirm(tr`폴더 "${p}"을(를) 삭제할까요?`, tr`안에 있는 세션은 삭제되지 않고 상위 폴더로 옮겨집니다.`, tr`삭제`, 'warning')) store.deleteFolder(p);
    return store.publicState();
  });
  handle('store:saveSnippet', (input) => { store.saveSnippet(input); return store.publicState(); });
  handle('store:deleteSnippet', async (id) => {
    const sn = store.getSnippet(id);
    if (sn && await confirm(tr`명령 "${sn.name}"을(를) 삭제할까요?`, sn.command, tr`삭제`, 'warning')) store.deleteSnippet(id);
    return store.publicState();
  });
  handle('store:saveDeploy', (input) => { store.saveDeploy(input); return store.publicState(); });
  handle('store:deleteDeploy', async (id) => {
    const dp = store.getDeploy(id);
    if (dp && await confirm(tr`작업 "${dp.name}"을(를) 삭제할까요?`, tr`저장된 비밀값도 함께 지워집니다.`, tr`삭제`, 'warning')) store.deleteDeploy(id);
    return store.publicState();
  });
  handle('store:deployRuns', (id) => store.getDeployRuns(id));
  handle('store:clearDeployRuns', async (id) => {
    const dp = store.getDeploy(id);
    if (dp && await confirm(tr`작업 "${dp.name}"의 실행 기록을 지울까요?`, '', tr`지우기`, 'warning')) store.clearDeployRuns(id);
    return store.getDeployRuns(id);
  });
  handle('store:importSshConfig', () => ({ result: importSshConfig(), state: store.publicState() }));
  handle('store:pickKey', async () => {
    const r = await dialog.showOpenDialog(win, {
      title: tr`개인 키 파일 선택`, defaultPath: path.join(app.getPath('home'), '.ssh'),
      properties: ['openFile', 'showHiddenFiles'],
    });
    return r.canceled ? null : r.filePaths[0];
  });

  handle('ssh:connect', ({ paneId, sessionId, cols, rows }) => ssh.open(paneId, sessionId, cols, rows, {
    onStatus: (text) => send('term:status', paneId, text),
    onData: (data) => send('term:data', paneId, data),
    onClose: () => send('term:closed', paneId),
    onAuto: (p) => send('auto:progress', paneId, p && { ...p, name: tr`자동 입력` }),
  }));
  on('ssh:autoStop', (paneId) => ssh.stopAuto(paneId));
  on('ssh:input', (paneId, data, binary) => {
    if (typeof data === 'string') ssh.write(paneId, binary ? Buffer.from(data, 'binary') : data);
  });
  on('ssh:resize', (paneId, cols, rows) => ssh.resize(paneId, cols, rows));
  on('ssh:close', (paneId) => ssh.close(paneId));
  handle('ssh:cwd', (paneId) => ssh.cwd(paneId));

  handle('sftp:list', (paneId, dir) => sftp.list(paneId, dir));
  handle('sftp:mkdir', (paneId, p) => sftp.mkdir(paneId, p));
  handle('sftp:rename', (paneId, from, to) => sftp.rename(paneId, from, to));
  handle('sftp:remove', async (paneId, paths) => {
    const what = paths.length === 1 ? `"${path.posix.basename(paths[0])}"` : tr`${paths.length}개 항목`;
    if (!await confirm(tr`서버에서 ${what}을(를) 삭제할까요?`, tr`폴더는 안의 내용까지 모두 삭제되며 되돌릴 수 없습니다.`, tr`삭제`, 'warning')) return false;
    await sftp.remove(paneId, paths);
    return true;
  });
  handle('sftp:download', async (paneId, remotePaths) => {
    const r = await dialog.showOpenDialog(win, {
      title: tr`저장할 폴더 선택`, defaultPath: app.getPath('downloads'),
      properties: ['openDirectory', 'createDirectory'],
    });
    if (r.canceled) return false;
    sftp.download(paneId, remotePaths, r.filePaths[0], progress(paneId));
    return true;
  });
  const startUpload = (paneId, localPaths, remoteDir) => {
    sftp.upload(paneId, localPaths, remoteDir, progress(paneId), async (name) => {
      const { response } = await dialog.showMessageBox(win, {
        type: 'question', message: tr`서버에 "${name}"이(가) 이미 있습니다.`,
        buttons: [tr`덮어쓰기`, tr`건너뛰기`, tr`취소`], defaultId: 1, cancelId: 2,
      });
      return ['overwrite', 'skip', 'cancel'][response];
    });
  };
  handle('sftp:upload', (paneId, localPaths, remoteDir) => {
    const paths = (Array.isArray(localPaths) ? localPaths : []).filter((p) => typeof p === 'string' && path.isAbsolute(p));
    if (paths.length) startUpload(paneId, paths, remoteDir);
    return paths.length > 0;
  });
  handle('sftp:pickUpload', async (paneId, remoteDir) => {
    const r = await dialog.showOpenDialog(win, {
      title: tr`업로드할 파일 선택`, properties: ['openFile', 'openDirectory', 'multiSelections'],
    });
    if (r.canceled) return false;
    startUpload(paneId, r.filePaths, remoteDir);
    return true;
  });

  // 작업: 로컬 파일을 접속한 서버에 올린 뒤, 저장된 단계를 그 창의 터미널에 차례로 입력한다.
  // 비밀값은 여기서만 복호화해 서버로 보내고 화면 쪽에는 주지 않는다. 시작 전에 입력할 내용을 보여 주고 확인받는다.
  handle('deploy:run', async (paneId, id) => {
    const dp = store.getDeploy(id);
    if (!dp) throw new Error(tr`작업을 찾을 수 없습니다`);
    ssh.checkAuto(paneId);
    const steps = store.getDeploySteps(dp);
    if (steps.some((st) => st.send == null && !st.ask)) throw new Error(tr`저장된 비밀값을 읽을 수 없습니다. 작업을 편집해 다시 입력하세요`);
    let remote = null;
    // 실행 기록: 어떻게 끝났는지를 남긴다 (기록을 못 남겨도 작업은 그대로 진행한다).
    const started = Date.now();
    let fileName = '';
    let last = null;
    let total = 0;
    const record = (result, error) => {
      try {
        store.addDeployRun({ id, name: dp.name, at: started, ms: Date.now() - started, file: fileName, hosts: dp.hosts, result, step: last ? last.step : 0, total, error });
      } catch (e) {
        console.error('[run-log]', e.message);
      }
    };
    if (dp.upload !== false) {
      const r = await dialog.showOpenDialog(win, {
        title: tr`올릴 파일 선택: ${dp.name}`, defaultPath: dp.lastFile || undefined, properties: ['openFile'],
      });
      if (r.canceled) return false;
      const file = r.filePaths[0];
      deploy.plan(steps, dp.hosts, path.basename(file)); // 올리기 전에 파일 이름부터 검사한다
      if (!await confirm(tr`"${path.basename(file)}" 을(를) 올리고 작업 "${dp.name}"을(를) 실행할까요?`, deploy.summary(dp, file), tr`실행`)) return false;
      store.setDeployFile(id, file);
      fileName = path.basename(file);
      try {
        remote = await sftp.put(paneId, file, dp.remoteDir, progress(paneId));
      } catch (e) {
        record('upload', e.message);
        throw e;
      }
    } else if (!await confirm(tr`작업 "${dp.name}"을(를) 실행할까요?`, deploy.summary(dp, null), tr`실행`)) {
      return false;
    }
    // 저장하지 않는 비밀값은 물음이 나왔을 때 받고, 이번 실행이 끝날 때까지만 메모리에 둔다 (서버가 여러 대여도 한 번만 묻는다).
    const answers = new Map();
    const ask = async (step) => {
      if (!answers.has(step.key)) {
        const v = await prompt(tr`작업 "${dp.name}"${step.host ? ` (${step.host})` : ''}: "${step.wait}" 물음에 보낼 비밀값`, true);
        if (!v) return null;
        answers.set(step.key, v);
      }
      return answers.get(step.key);
    };
    const planned = deploy.plan(steps, dp.hosts, remote);
    total = planned.length;
    ssh.runAuto(paneId, planned, {
      tag: tr`작업`, name: dp.name, timeout: deploy.TIMEOUT, doneText: tr`모든 단계를 입력했습니다`, ask,
      onProgress: (p) => { if (p) last = p; send('auto:progress', paneId, p && { ...p, name: dp.name }); },
    }).then((result) => record(result), (e) => { record('error', e.message); send('ui:error', tr`작업: ${e.message}`); });
    return true;
  });

  // 터미널에서 범위를 고르면 화면 쪽이 그 글자를 보내 온다. 화면 쪽은 클립보드에 쓰기만 하고 읽지 않는다.
  on('clip:write', (text) => {
    if (typeof text === 'string' && text.length > 0 && text.length <= CLIP_MAX) clipboard.writeText(text);
  });

  handle('ui:confirm', (message, detail, okLabel) => confirm(String(message), String(detail || ''), String(okLabel || tr`확인`), 'warning'));
  on('ui:promptReply', (id, value) => {
    const resolve = pendingPrompts.get(id);
    if (!resolve) return;
    pendingPrompts.delete(id);
    resolve(typeof value === 'string' ? value : null);
  });
}

// ---- 업데이트 확인 ----
// 메뉴에서 눌렀을 때만 GitHub 에 최신 릴리스 번호를 물어본다. 새 버전이 있으면 업데이트 명령을 알려 줄 뿐, 받거나 설치하지 않는다.
// (임시 서명 앱이라 Electron 자동 업데이트를 쓸 수 없고, 사용자가 소스에서 다시 빌드한다)
function sourceDir() {
  try {
    return require('./build-info.json').source; // scripts/pack.mjs 가 빌드할 때 적어 넣는다
  } catch {
    return __dirname;
  }
}
const shq = (p) => (/^[\w./@:+-]+$/.test(p) ? p : `'${p.replace(/'/g, `'\\''`)}'`);

// "지금 업데이트": 터미널 창에서 업데이트 명령을 돌리고 앱은 종료한다. 명령이 앱 종료를 기다렸다가 빌드, 교체하고 다시 연다.
// 실행하는 것은 이 Mac 의 소스 폴더에 있는 scripts/update.sh 하나뿐이다 (사용자가 직접 치는 npm run update 와 같다).
let updating = false;
async function startUpdate(dir) {
  const n = ssh.count();
  if (n > 0 && !await confirm(tr`연결된 세션 ${n}개가 끊깁니다. 업데이트를 시작할까요?`, '', tr`지금 업데이트`, 'warning')) return;
  const file = path.join(app.getPath('temp'), 'soldeck-update.command');
  fs.writeFileSync(file, `#!/bin/sh\ncd ${shq(dir)} && sh scripts/update.sh --wait --open\n`, { mode: 0o700 });
  fs.chmodSync(file, 0o700);
  const failed = await shell.openPath(file);
  if (failed) {
    await dialog.showMessageBox(win, { type: 'warning', message: tr`업데이트를 시작하지 못했습니다`, detail: failed, buttons: [tr`확인`] });
    return;
  }
  updating = true;
  ssh.closeAll();
  app.quit();
}

let checkingUpdate = false;
async function checkUpdate() {
  if (checkingUpdate || !win) return;
  checkingUpdate = true;
  try {
    const current = app.getVersion();
    let release;
    try {
      const res = await net.fetch(update.API, { headers: { Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(10000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      release = update.parseRelease(await res.json());
      if (!release) throw new Error(tr`릴리스 정보를 읽을 수 없습니다`);
    } catch (e) {
      await dialog.showMessageBox(win, { type: 'warning', message: tr`업데이트를 확인하지 못했습니다`, detail: String(e.message || e), buttons: [tr`확인`] });
      return;
    }
    if (!update.isNewer(release.version, current)) {
      await dialog.showMessageBox(win, { type: 'info', message: tr`최신 버전입니다 (${current})`, buttons: [tr`확인`] });
      return;
    }
    const dir = sourceDir();
    const command = `cd ${shq(dir)} && npm run update`;
    const { response } = await dialog.showMessageBox(win, {
      type: 'info',
      message: tr`새 버전 ${release.version} 이 있습니다 (지금 ${current})`,
      detail: tr`"지금 업데이트"를 누르면 SolDeck 을 종료하고, 터미널 창에서 최신 소스 받기, 빌드, 설치를 한 뒤 다시 엽니다.\n\n직접 하려면 SolDeck 을 종료하고 터미널에서 아래 명령을 실행합니다.\n${command}`,
      buttons: [tr`지금 업데이트`, tr`명령 복사`, tr`릴리스 페이지 열기`, tr`닫기`], defaultId: 0, cancelId: 3,
    });
    if (response === 0) await startUpdate(dir);
    if (response === 1) clipboard.writeText(command);
    if (response === 2) shell.openExternal(release.url);
  } finally {
    checkingUpdate = false;
  }
}

// 단축키는 메뉴에도 보여 준다. 메뉴에서 고르거나 메뉴가 단축키를 가로채면 화면 쪽의 같은 명령을 실행한다.
// 기본 메뉴의 Cmd+W(창 닫기), Cmd+A(전체 선택), Cmd+=/-/0(화면 확대)은 앱 안의 동작으로 바꿔 쓴다.
function buildMenu() {
  const cmd = (label, accelerator, name) => ({ label, accelerator, click: () => send('menu:cmd', name) });
  const sep = { type: 'separator' };
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {
      label: app.name,
      submenu: [
        { role: 'about' }, { label: tr`업데이트 확인...`, click: () => checkUpdate() }, sep,
        { role: 'services' }, sep, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, sep, { role: 'quit' },
      ],
    },
    { label: tr`편집`, submenu: [{ role: 'undo' }, { role: 'redo' }, sep, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, cmd(tr`전체 선택`, 'CmdOrCtrl+A', 'selectAll')] },
    { label: tr`세션`, submenu: [cmd(tr`새 세션`, 'CmdOrCtrl+N', 'newSession'), cmd(tr`세션 찾기`, 'CmdOrCtrl+P', 'findSession')] },
    {
      label: tr`터미널`,
      submenu: [
        cmd(tr`좌우 분할`, 'CmdOrCtrl+D', 'splitRow'), cmd(tr`상하 분할`, 'CmdOrCtrl+Shift+D', 'splitCol'), sep,
        cmd(tr`분할 창 닫기`, 'CmdOrCtrl+W', 'closePane'), cmd(tr`탭 닫기`, 'CmdOrCtrl+Shift+W', 'closeTab'), sep,
        cmd(tr`이전 탭`, 'CmdOrCtrl+Shift+[', 'prevTab'), cmd(tr`다음 탭`, 'CmdOrCtrl+Shift+]', 'nextTab'),
        cmd(tr`왼쪽 창으로`, 'CmdOrCtrl+Alt+Left', 'paneLeft'), cmd(tr`오른쪽 창으로`, 'CmdOrCtrl+Alt+Right', 'paneRight'),
        cmd(tr`위쪽 창으로`, 'CmdOrCtrl+Alt+Up', 'paneUp'), cmd(tr`아래쪽 창으로`, 'CmdOrCtrl+Alt+Down', 'paneDown'), sep,
        cmd(tr`화면 지우기`, 'CmdOrCtrl+K', 'clear'), cmd(tr`동시 입력 켜기/끄기`, 'CmdOrCtrl+Shift+I', 'broadcast'),
      ],
    },
    {
      label: tr`보기`,
      submenu: [
        cmd(tr`왼쪽 사이드바`, 'CmdOrCtrl+Shift+B', 'sidebar'), cmd(tr`SFTP 패널`, 'CmdOrCtrl+B', 'sftp'), sep,
        cmd(tr`글자 크게`, 'CmdOrCtrl+=', 'fontUp'), cmd(tr`글자 작게`, 'CmdOrCtrl+-', 'fontDown'), cmd(tr`기본 글자 크기`, 'CmdOrCtrl+0', 'fontReset'), sep,
        // 언어 이름은 그 언어로 적는다. 한국어 화면에서도 메뉴를 찾을 수 있게 영어를 함께 적는다.
        {
          label: i18n.getLang() === 'ko' ? '언어 (Language)' : tr`언어`,
          submenu: Object.entries(i18n.LANGS).map(([code, name]) => ({ label: name, type: 'radio', checked: i18n.getLang() === code, click: () => setLang(code) })),
        },
        sep,
        { role: 'togglefullscreen' }, { role: 'toggleDevTools' },
      ],
    },
    { label: tr`윈도우`, submenu: [{ role: 'minimize' }, { role: 'zoom' }] },
  ]));
}

// 언어를 바꾸면 저장하고, 메뉴를 다시 만들고, 화면에 알린다.
function setLang(code) {
  store.setLang(code);
  i18n.setLang(store.getLang());
  buildMenu();
  send('ui:lang', i18n.getLang());
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 900, minHeight: 560,
    title: 'SolDeck', backgroundColor: '#1b1c1f',
    // 기본 제목 줄 대신 화면 맨 윗줄(#titlebar)을 제목 줄로 쓴다. 신호등 버튼은 그 줄의 왼쪽에 놓인다.
    titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 14, y: 9 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
    },
  });
  win.loadFile(INDEX_HTML);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.on('close', (e) => {
    const n = ssh.count();
    if (n === 0 || updating) return;
    const answer = dialog.showMessageBoxSync(win, {
      type: 'warning', message: tr`연결된 세션이 ${n}개 있습니다. 종료할까요?`,
      buttons: [tr`종료`, tr`취소`], defaultId: 1, cancelId: 1,
    });
    if (answer !== 0) e.preventDefault();
  });
  // 전체 화면에서는 신호등 버튼이 없으므로 그 자리를 비우지 않게 화면에 알린다.
  win.on('enter-full-screen', () => send('ui:fullscreen', true));
  win.on('leave-full-screen', () => send('ui:fullscreen', false));
  win.on('closed', () => {
    ssh.closeAll();
    for (const resolve of pendingPrompts.values()) resolve(null);
    pendingPrompts.clear();
    win = null;
  });
}

// 스트림 오류 하나로 앱 전체가 죽어 열린 세션을 모두 잃지 않게 한다.
process.on('uncaughtException', (e) => {
  console.error('[uncaught]', e);
  send('ui:error', tr`내부 오류: ${e.message}`);
});

app.whenReady().then(() => {
  // 카메라, 마이크, 알림 등 웹 권한 요청은 쓰지 않으므로 모두 거부한다.
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  try {
    store.load();
  } catch (e) {
    const answer = dialog.showMessageBoxSync({
      type: 'error', message: tr`저장된 세션을 읽을 수 없습니다`, detail: tr`${e.message}\n\nKeychain 접근을 거부했거나 다른 Mac에서 복사한 파일일 수 있습니다.`,
      buttons: [tr`종료`, tr`기존 파일을 백업하고 새로 시작`], defaultId: 0, cancelId: 0,
    });
    if (answer !== 1) { app.exit(1); return; }
    store.resetWithBackup();
  }
  i18n.setLang(store.getLang());
  registerIpc();
  buildMenu();
  createWindow();
  app.on('activate', () => {
    if (!win) createWindow();
  });
});

app.on('window-all-closed', () => app.quit());
