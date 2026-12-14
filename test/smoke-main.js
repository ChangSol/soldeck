'use strict';
// ui-smoke.js 가 Electron 의 진입점으로 실행한다. 앱 본체(main.js)에는 테스트 코드를 두지 않는다.
const { app, dialog, clipboard, Menu, net, shell } = require('electron');
const fs = require('fs');
const path = require('path');

const T = JSON.parse(process.env.SMOKE_CFG);
app.setPath('userData', T.userData);
// 테스트 창이 다른 창에 가려져도 화면 갱신이 멈추지 않게 한다 (멈추면 새 분할 창이 접속을 시작하지 못한다).
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-features', 'MacWebContentsOcclusion,CalculateNativeWinOcclusion');

// 네이티브 대화상자는 자동으로 응답하고 기록한다.
const boxes = [];
let boxAnswer = () => 0;
let syncAnswer = 0;
dialog.showMessageBox = async (_w, o) => { boxes.push(o.message); return { response: boxAnswer(o) }; };
dialog.showMessageBoxSync = (_w, o) => { boxes.push(o.message); return syncAnswer; };
let openAnswer = [path.join(T.tmp, 'back')];
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: openAnswer });
// 클립보드는 실제 시스템 클립보드 대신 기록만 한다 (테스트가 사용자의 클립보드를 덮어쓰지 않게).
const clips = [];
clipboard.writeText = (text) => { clips.push(text); };

// 업데이트 확인은 실제로 GitHub 에 묻지 않고 정해 둔 답을 돌려준다. 바깥 페이지도 열지 않는다.
let latestRelease = { tag_name: 'v999.0.0', html_url: 'https://github.com/ChangSol/soldeck/releases/tag/v999.0.0' };
const fetched = [];
net.fetch = async (url) => { fetched.push(url); return { ok: true, status: 200, json: async () => latestRelease }; };
shell.openExternal = async () => {};
// "지금 업데이트"는 터미널을 띄우거나 앱을 끄지 않고, 무엇을 실행하려 했는지만 기록한다.
const opened = [];
let quitCalls = 0;
shell.openPath = async (p) => { opened.push(fs.readFileSync(p, 'utf8')); return ''; };

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function run(win) {
  const logs = [];
  win.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 'warning') logs.push(e.message); });
  const js = (code) => win.webContents.executeJavaScript(code, true);
  const until = async (code, ms = 10000) => {
    for (const t = Date.now(); Date.now() - t < ms; await wait(100)) if (await js(code)) return true;
    return false;
  };
  const answerPrompt = async (value) => {
    if (!await until(`document.querySelector('#promptDlg').open`)) return null;
    const title = await js(`document.querySelector('#promptTitle').textContent`);
    await js(`document.querySelector('#promptInput').value = ${JSON.stringify(value)}; document.querySelector('#promptForm').requestSubmit(); true`);
    await until(`!document.querySelector('#promptDlg').open`, 2000);
    return title;
  };
  // 모든 터미널의 화면 출력이 잠깐 멈출 때까지 기다린다 (셸이 뜨는 중에 입력을 보내면 사라질 수 있다).
  const settle = async (ms = 15000) => {
    let prev = null;
    let same = 0;
    for (const t = Date.now(); Date.now() - t < ms && same < 4; await wait(200)) {
      const cur = await js(`[...S.panes.values()].map((p) => (p.opened ? __screen(p) : '')).join('\\u0000')`);
      same = cur === prev ? same + 1 : 0;
      prev = cur;
    }
  };
  const R = {};

  await js(`
    globalThis.__sid = (name) => S.sessions.find((s) => s.name === name)?.id;
    globalThis.__panes = (name) => [...S.panes.values()].filter((p) => p.name === name);
    globalThis.__screen = (p) => { const b = p.term.buffer.active; let o = ''; for (let i = 0; i < b.length; i++) o += b.getLine(i).translateToString(true) + '\\n'; return o; };
    true`);

  // A. 세션 만들기 (실제 저장 경로를 탄다)
  R.sessions = await js(`(async () => {
    const mk = async (o) => applyState(await api.store.saveSession(o));
    const key = { host: '127.0.0.1', port: ${T.sshdPort}, user: ${JSON.stringify(T.user)}, auth: 'key', keyPath: ${JSON.stringify(T.clientKey)} };
    const pw = { host: '127.0.0.1', port: ${T.pwPort}, auth: 'password', folder: '비밀번호' };
    await mk({ ...key, name: 'bastion', folder: '회사' });
    await mk({ ...key, name: 'dev-1', folder: '회사/dev', jumpId: __sid('bastion') });
    await mk({ ...key, name: 'dev-2', folder: '회사/dev', jumpId: __sid('bastion') });
    await mk({ ...key, name: 'dev-3', folder: '회사/dev', jumpId: __sid('bastion') });
    await mk({ ...pw, name: 'pw-saved', user: 'alice', password: 'pw-secret' });
    await mk({ ...pw, name: 'pw-bad', user: 'alice', password: 'wrong' });
    await mk({ ...pw, name: 'pw-ask', user: 'bob' });
    await mk({ ...pw, name: 'otp', user: 'otp' });
    await mk({ ...pw, name: 'auto', user: 'alice', password: 'pw-secret', steps: [
      { wait: '$', send: 'echo auto-ok' },
      { wait: '$', send: 'step-secret', masked: true },
    ] });
    return S.sessions.length;
  })()`);
  // A2. 배포 작업 만들기. 대상 서버 이름은 명령에 그대로 들어가므로 옵션처럼 읽히는 값은 받지 않는다
  R.deployHostRejected = await js(`api.store.saveDeploy({ name: 'x', hosts: '-oProxyCommand=id', steps: [{ send: 'scp {file} {host}:' }] }).then(() => false, (e) => /쓸 수 없는 글자/.test(e.message))`);
  R.deployWaitRequired = await js(`api.store.saveDeploy({ name: 'x', steps: [{ send: 'sudo ls' }, { send: 'pw', masked: true }] }).then(() => false, (e) => /기다릴 문구/.test(e.message))`);
  R.deployAskNotStored = await js(`api.store.saveDeploy({ name: 'ask-test', steps: [{ send: 'sudo ls' }, { wait: '[sudo]', send: 'typed-but-ask', masked: true, ask: true }] }).then((st) => { const s = st.deploys.find((d) => d.name === 'ask-test').steps[1]; return s.ask === true && s.hasValue === false; })`);
  await js(`api.store.saveDeploy({ name: 'dep-test', remoteDir: ${JSON.stringify(path.join(T.tmp, 'remote', 'dropdir'))}, hosts: 'was-test', steps: [
    { wait: 'PROMPT', send: 'echo dep-$((2+3)) {name} {host} {file}' },
    { wait: 'never-asked:', send: 'deploy-secret', masked: true },
    { wait: 'PROMPT', send: 'echo held-$((3+4))', hold: true },
  ] }).then(applyState)`);

  // B. 비밀번호는 암호화되어 저장되고 화면 쪽으로는 나가지 않는다
  const raw = fs.readFileSync(path.join(T.userData, 'sessions.enc')).toString('latin1');
  R.plaintextInFile = ['pw-secret', 'pw-saved', '127.0.0.1', 'bastion', 'alice', 'step-secret', 'auto-ok', 'deploy-secret', 'was-test', 'dep-test', 'typed-but-ask'].some((w) => raw.includes(w));
  R.legacyFileRemoved = !fs.existsSync(path.join(T.userData, 'sessions.json'));
  R.legacyMigrated = await js(`!!__sid('legacy-migrated')`);
  R.rendererSeesSecret = await js(`JSON.stringify(S.sessions).includes('secret') || JSON.stringify(S.sessions).includes('pw-secret')`);
  R.stepSecretHidden = await js(`(() => { const st = S.sessions.find((s) => s.name === 'auto').steps; return !JSON.stringify(S.sessions).includes('step-secret') && st.length === 2 && st[1].masked && st[1].hasValue && st[1].send === '' && !('enc' in st[1]); })()`);
  R.deploySecretHidden = await js(`(() => { const dp = S.deploys.find((d) => d.name === 'dep-test'); const all = JSON.stringify(S.deploys); return !all.includes('deploy-secret') && !all.includes('enc') && !all.includes('lastFile') && dp.steps.length === 3 && dp.steps[1].hasValue && dp.steps[2].hold === true && dp.hosts[0] === 'was-test'; })()`);
  R.stepRejected = await js(`api.store.saveSession({ host: 'h', user: 'u', steps: [{ wait: '', send: '', masked: true }] }).then(() => false, (e) => /보낼 값/.test(e.message))`);
  R.hasPasswordFlag = await js(`S.sessions.find((s) => s.name === 'pw-saved').hasPassword`);
  R.jumpCycleRejected = await js(`api.store.saveSession({ ...S.sessions.find((s) => s.name === 'bastion'), jumpId: __sid('dev-1') }).then(() => false, (e) => /순환/.test(e.message))`);

  // C. 폴더 전체를 한 탭에 분할로 (점프 경유, 첫 접속 호스트 키 확인은 한 번만)
  await js(`openTab(sessionsIn('회사/dev').map((s) => s.id)); true`);
  R.devReady = await until(`[...S.panes.values()].length === 3 && [...S.panes.values()].every((p) => p.state === 'ready')`);
  R.hostKeyDialogs = boxes.filter((m) => m.includes('처음 접속')).length;

  // D. 동시 입력
  await settle();
  await js(`toggleBroadcast(); onInput(activePane(), 'echo smoke-$((5+5))\\r'); true`);
  R.broadcast = await until(`[...S.panes.values()].every((p) => __screen(p).includes('smoke-10'))`, 8000);
  await settle();
  // 동시 입력 중 여러 줄 붙여넣기는 확인을 거친다
  const paste = (text) => js(`(() => { const dt = new DataTransfer(); dt.setData('text/plain', ${JSON.stringify(text)}); activePane().term.textarea.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); return true; })()`);
  boxAnswer = () => 1;
  await paste('echo denied-$((3+3))\n');
  await wait(800);
  R.pasteCancelled = (await js(`[...S.panes.values()].filter((p) => __screen(p).includes('denied-6')).length`)) === 0
    && boxes.some((m) => m.includes('붙여넣을까요'));
  boxAnswer = () => 0;
  await paste('echo pasted-$((4+4))\n');
  await settle();
  // zsh 는 bracketed paste 로 받아 바로 실행하지 않으므로 Enter 를 보내 실행시킨다.
  await js(`onInput(activePane(), '\\r'); true`);
  R.pasteConfirmed = await until(`[...S.panes.values()].every((p) => __screen(p).includes('pasted-8'))`, 8000);
  await settle();
  await js(`toggleBroadcast(); onInput(activePane(), 'echo solo-$((1+1))\\r'); true`);
  await wait(800);
  R.soloOnlyOne = await js(`[...S.panes.values()].filter((p) => __screen(p).includes('solo-2')).length`);

  // D2. 줄 편집 단축키: Cmd+왼쪽으로 줄 맨 앞에 가서 빠진 글자를 넣고, Option+Backspace 로 단어를 지운다
  const key = (k, mod) => js(`activePane().term.textarea.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, ${mod}: true, bubbles: true, cancelable: true })); true`);
  await settle();
  await js(`onInput(activePane(), 'cho k-$((20+3)) dropme'); true`);
  await key('Backspace', 'altKey');
  await key('ArrowLeft', 'metaKey');
  await js(`onInput(activePane(), 'e'); true`);
  await key('ArrowRight', 'metaKey');
  await js(`onInput(activePane(), '\\r'); true`);
  R.editKeys = await until(`/^k-23$/m.test(__screen(activePane()))`, 6000);
  await settle();

  // D3. 단축키와 범위 선택 자동 복사 (실제 키 이벤트와 메뉴 클릭으로 실행)
  const cmdKey = (code, k, extra = {}) => js(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { code: ${JSON.stringify(code)}, key: ${JSON.stringify(k)}, metaKey: true, ...${JSON.stringify(extra)}, bubbles: true, cancelable: true })); true`);
  const menuClick = (label) => Menu.getApplicationMenu().items.flatMap((m) => m.submenu?.items || []).find((i) => i.label === label).click();
  await js(`activePane().term.focus(); true`);
  await cmdKey('KeyA', 'a');
  await wait(500);
  const selected = await js(`activePane().term.getSelection()`);
  R.autoCopy = selected.includes('k-23') && clips.length === 1 && clips[0] === selected;
  await js(`activePane().term.clearSelection(); true`);
  await js(`globalThis.__dev = tabPanes(curTab()).map((p) => p.id); setActivePane(__dev[0]); activePane().term.focus(); true`);
  await cmdKey('ArrowDown', 'ArrowDown', { altKey: true });
  const down = await js(`curTab().active === __dev[1]`);
  await cmdKey('ArrowRight', 'ArrowRight', { altKey: true });
  R.paneMove = down && await js(`curTab().active === __dev[2]`);
  await js(`setActivePane(__dev[0]); activePane().term.focus(); true`);
  menuClick('글자 크게');
  const bigger = await until(`activePane().term.options.fontSize === 14`, 2000);
  await cmdKey('Digit0', '0');
  R.fontSize = bigger && await js(`[...S.panes.values()].every((p) => p.term.options.fontSize === 13)`);
  await cmdKey('KeyK', 'k');
  R.clearKey = await js(`__screen(activePane()).split('\\n').filter((l) => l.trim()).length <= 1 && !__screen(activePane()).includes('k-23')`);

  // D4. 터미널 우클릭 메뉴: 항목마다 아이콘이 있고, 단축키가 있는 동작은 단축키를 함께 보여 준다. 버튼에도 아이콘이 붙는다
  R.contextMenu = await js(`(() => {
    activePane().termEl.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 300, clientY: 200 }));
    const m = document.querySelector('.ctx');
    const keys = m ? [...m.querySelectorAll('.mk')].map((k) => k.textContent) : [];
    const ok = keys.includes('⌘D') && keys.includes('⇧⌘W') && m.querySelectorAll('svg.ic').length >= 8 && !!document.querySelector('#btnSftp svg.ic');
    closeMenu();
    return ok;
  })()`);
  // 세션 우클릭 메뉴: 항목마다 키가 적혀 있고, 메뉴가 떠 있는 동안 그 키를 누르면 실행된다 (E -> 편집 창)
  R.menuHotKey = await js(`(() => {
    const node = [...document.querySelectorAll('#tree .node.session')].find((n) => n.textContent.includes('bastion'));
    node.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 300 }));
    const keys = [...document.querySelectorAll('.ctx .mk')].map((k) => k.textContent).join(' ');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ㄷ', code: 'KeyE', bubbles: true, cancelable: true }));
    const ok = keys === '↵ R B E C ⌫' && !document.querySelector('.ctx') && document.querySelector('#sessionDlg').open && document.querySelector('#sessionForm').elements.name.value === 'bastion';
    document.querySelector('#sessionDlg').close();
    return ok;
  })()`);

  // D5. 왼쪽 사이드바 접기/펼치기: 단축키와 버튼으로 접고 편다. 접은 채로 세션 찾기를 누르면 다시 펴진다
  await cmdKey('KeyB', 'B', { shiftKey: true });
  const sideHidden = await js(`document.querySelector('#sidebar').hidden && document.querySelector('#sideResizer').hidden && !document.querySelector('#btnSidebar').classList.contains('on')`);
  await cmdKey('KeyP', 'p');
  const sideBack = await js(`!document.querySelector('#sidebar').hidden && document.activeElement.id === 'treeFilter'`);
  await js(`document.querySelector('#btnSidebar').click(); document.querySelector('#btnSidebar').click(); activePane().term.focus(); true`);
  // 제목 줄: 앱 이름과 양쪽 접기 버튼이 있고, 줄 자체는 창을 끄는 영역이며 버튼은 눌린다. 탭은 그 아래 터미널 위에 있다
  const bar = await js(`(() => { const css = (el) => getComputedStyle(el).webkitAppRegion; const t = document.querySelector('#titlebar'); return t.parentElement.id === 'app' && t.nextElementSibling.id === 'cols' && document.querySelector('#brand').textContent.trim() === 'SolDeck' && css(t) === 'drag' && css(document.querySelector('#btnSidebar')) === 'no-drag' && css(document.querySelector('#btnSftp')) === 'no-drag' && document.querySelector('#tabs').closest('#main') !== null; })()`);
  R.sidebarToggle = bar && sideHidden && sideBack && await js(`!document.querySelector('#sidebar').hidden && !!document.querySelector('#btnSidebar svg.ic')`);

  // D6. 툴팁: 마우스를 올리면 기본 툴팁보다 빨리 앱의 툴팁이 뜨고, 누르면 사라진다
  await js(`document.querySelector('#btnSftp').dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); true`);
  const tipEarly = await js(`document.querySelector('#tip').hidden`);
  R.tooltip = tipEarly && await until(`!document.querySelector('#tip').hidden && document.querySelector('#tip').textContent.includes('SFTP') && !document.querySelector('#btnSftp').hasAttribute('title')`, 1000);
  await js(`document.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); true`);
  R.tooltip = R.tooltip && await js(`document.querySelector('#tip').hidden`);

  // E. SFTP: Finder 에서 끌어다 놓기 업로드 (실제 드래그 이벤트를 주입)
  const remote = path.join(T.tmp, 'remote');
  R.sftpOpenByDefault = await js(`S.sftpOpen && !document.querySelector('#sftp').hidden && document.querySelector('#btnSftp').classList.contains('on')`);
  await until(`F.path !== ''`);
  await js(`sftpLoad(${JSON.stringify(remote)}); true`);
  // 목록을 불러오는 동안 진행 막대가 켜지고, 끝나면 꺼진다
  const busyOn = await js(`document.querySelector('#sftpBusy').classList.contains('on')`);
  R.sftpCd = await until(`F.path === ${JSON.stringify(remote)}`);
  R.sftpBusy = busyOn && await until(`!document.querySelector('#sftpBusy').classList.contains('on') && F.busy === 0`, 3000);
  const rect = await js(`(() => { const r = document.querySelector('#sftpList').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`);
  const dbg = win.webContents.debugger;
  dbg.attach('1.3');
  const data = { items: [], files: [path.join(T.tmp, 'local', 'drop.txt'), path.join(T.tmp, 'local', 'dropdir')], dragOperationsMask: 1 };
  for (const type of ['dragEnter', 'dragOver', 'drop']) await dbg.sendCommand('Input.dispatchDragEvent', { type, ...rect, data });
  dbg.detach();
  R.dropUpload = await until(`F.entries.some((e) => e.name === 'drop.txt') && F.entries.some((e) => e.name === 'dropdir' && e.dir)`)
    && fs.readFileSync(path.join(remote, 'drop.txt'), 'utf8') === 'dropped'
    && fs.existsSync(path.join(remote, 'dropdir', 'in.txt'));

  // F. 다운로드, 새 폴더 목록 반영
  await js(`sftpDownload(['drop.txt', 'dropdir']); true`);
  const back = path.join(T.tmp, 'back');
  for (const t = Date.now(); Date.now() - t < 8000 && !fs.existsSync(path.join(back, 'dropdir', 'in.txt')); await wait(100));
  R.download = fs.existsSync(path.join(back, 'drop.txt')) && fs.existsSync(path.join(back, 'dropdir', 'in.txt'));
  fs.writeFileSync(path.join(T.tmp, 'smoke-sftp.png'), (await win.webContents.capturePage()).toPNG());

  // F2. 터미널 따라가기: 터미널에서 cd 하면 파일 목록이 그 폴더로 옮겨 간다. 끄면 따라가지 않는다
  const local = path.join(T.tmp, 'local');
  await js(`onInput(activePane(), ${JSON.stringify(`cd ${local}\r`)}); true`);
  R.followCwd = await until(`F.path === ${JSON.stringify(local)}`, 8000);
  await js(`toggleFollow(); onInput(activePane(), ${JSON.stringify(`cd ${remote}\r`)}); true`);
  await wait(2500);
  R.followOff = (await js(`F.path`)) === local;
  await js(`toggleFollow(); true`);
  R.followBackOn = await until(`F.path === ${JSON.stringify(remote)}`, 8000);

  // F2b. 기록: 앱이 서버에 보낸 요청을 볼 수 있다
  await js(`document.querySelector('#sftpLog').click(); true`);
  const logText = await js(`document.querySelector('#logDlg').open ? document.querySelector('#logBody').textContent : ''`);
  R.opLog = ['subsystem sftp', `put ${path.join(T.tmp, 'local', 'drop.txt')} -> ${remote}/drop.txt`, `get ${remote}/drop.txt -> `, `ls ${local}`, 'exec 터미널 위치 조회 -> ', 'readlink "/proc/$p/cwd"']
    .every((w) => logText.includes(w));
  await wait(400);
  fs.writeFileSync(path.join(T.tmp, 'smoke-log.png'), (await win.webContents.capturePage()).toPNG());
  await js(`document.querySelector('#logClose').click(); true`);

  // F3. 자주 쓰는 명령: 기본 예시가 있고, 누르면 고른 파일과 현재 폴더를 채워 터미널에 넣는다 (Enter 전에는 실행되지 않는다)
  // 사이드바에는 작업 목록만 있고(처음에 접혀 있다), 자주 쓰는 명령은 터미널 창의 "명령" 버튼에서 고른다
  R.foldSidebar = await js(`(() => { const body = document.querySelector('#deploys'); const was = body.hidden; document.querySelector('#taskTitle').click(); return was && !body.hidden && !document.querySelector('#sidebar #snippets'); })()`);
  R.paneMenu = await js(`(() => { activePane().el.querySelector('.pane-cmd').click(); const m = document.querySelector('.ctx'); const ok = !!m && m.textContent.includes(S.snippets[0].name) && m.textContent.includes('작업: dep-test'); closeMenu(); return ok; })()`);
  // 명령 관리 창: "명령" 메뉴에서 열고, 여기서 고치거나 지운다
  R.snippetManage = await js(`(() => {
    activePane().el.querySelector('.pane-cmd').click();
    const item = [...document.querySelectorAll('.ctx .item')].find((x) => x.textContent.includes('명령 관리'));
    item.click();
    const dlg = document.querySelector('#snippetsDlg');
    const ok = dlg.open && dlg.querySelectorAll('.snip-row').length === S.snippets.length && !!dlg.querySelector('.snip-row .x');
    dlg.close();
    return ok;
  })()`);
  R.snippetDefaults = await js(`S.snippets.length >= 3 && document.querySelectorAll('#snippetsDlg .snip-row').length === S.snippets.length`);
  await js(`api.store.saveSnippet({ name: 'snip-test', command: 'echo snip-$((6+1)) {dir} {file}' }).then(applyState)`);
  R.snippetNeedsFile = await js(`(() => { F.sel.clear(); runSnippet(S.snippets.find((s) => s.name === 'snip-test')); return document.querySelector('#toast').textContent.includes('파일을 먼저 선택'); })()`);
  // 서버가 준 파일 이름에 제어 문자가 있으면 터미널에 넣지 않는다
  R.snippetControlChar = await js(`(() => { F.sel.clear(); F.sel.add('x\\u0003rm -rf ~\\r'); runSnippet(S.snippets.find((s) => s.name === 'snip-test')); return document.querySelector('#toast').textContent.includes('제어 문자'); })()`);
  await wait(500);
  R.snippetControlChar = R.snippetControlChar && !(await js(`__screen(activePane()).includes('snip-')`));
  await js(`F.sel.clear(); F.sel.add('drop.txt'); runSnippet(S.snippets.find((s) => s.name === 'snip-test')); true`);
  await wait(700);
  const flat = `__screen(activePane()).replace(/\\n/g, '')`;
  R.snippetNotRun = !(await js(`${flat}.includes('snip-7')`));
  await js(`onInput(activePane(), '\\r'); true`);
  R.snippetRun = await until(`${flat}.includes(${JSON.stringify(`snip-7 ${remote} ${remote}/drop.txt`)})`, 5000);

  // F4. 배포 작업: 파일을 올리고 단계를 입력한다. 묻지 않은 비밀값은 보내지 않고, "Enter 직접" 명령은 Enter 전에는 실행되지 않는다
  await settle();
  // 테스트를 돌리는 사람의 셸 프롬프트 모양을 모르므로, 지금 화면의 프롬프트 끝 글자를 기다릴 문구로 쓴다.
  const promptEnd = await js(`__screen(activePane()).split('\\n').map((l) => l.trimEnd()).filter(Boolean).at(-1).slice(-1)`);
  await js(`(async () => {
    const dp = S.deploys.find((d) => d.name === 'dep-test');
    await api.store.saveDeploy({ ...dp, hosts: dp.hosts.join(','), steps: dp.steps.map((st) => ({ ...st, wait: st.wait === 'PROMPT' ? ${JSON.stringify(promptEnd)} : st.wait })) }).then(applyState);
    editDeploy(S.deploys.find((d) => d.name === 'dep-test'));
  })()`);
  await wait(300);
  fs.writeFileSync(path.join(T.tmp, 'smoke-deploy.png'), (await win.webContents.capturePage()).toPNG());
  R.deployDialog = await js(`(() => { const rows = [...document.querySelectorAll('#deployStepList .step')]; return rows.length === 3 && rows[1].querySelector('.step-send').type === 'password' && rows[1].querySelector('.step-send').value === '' && rows[2].querySelector('.step-kind').value === 'hold' && rows[1].querySelector('.step-kind').value === 'secret'; })()`);
  await js(`document.querySelector('#deployForm').requestSubmit(); true`);
  await until(`!document.querySelector('#deployDlg').open`, 3000);
  R.deployDialog = R.deployDialog && await js(`S.deploys.find((d) => d.name === 'dep-test').steps[1].hasValue`);
  openAnswer = [path.join(T.tmp, 'local', 'drop.txt')];
  fs.writeFileSync(path.join(T.tmp, 'local', 'drop.txt'), 'deployed');
  await js(`[...document.querySelectorAll('#deploys .task')].find((n) => n.textContent.includes('dep-test')).querySelector('.task-run').click(); true`);
  const depFile = path.join(remote, 'dropdir', 'drop.txt');
  R.deployRun = await until(`${flat}.includes(${JSON.stringify(`dep-5 drop.txt was-test ${depFile}`)})`, 10000)
    && fs.readFileSync(depFile, 'utf8') === 'deployed' && boxes.some((m) => m.includes('실행할까요'));
  R.deployHold = await until(`${flat}.includes('입력해 두었습니다')`, 8000);
  // 진행 표시: 터미널 창 머리줄에 작업 이름과 몇 번째 단계인지, Enter 를 기다리는 중인지가 보인다
  R.autoProgress = await until(`(() => { const a = activePane().autoEl; return !a.hidden && /dep-test 3\\/3 · was-test · Enter/.test(a.textContent); })()`, 3000);
  fs.writeFileSync(path.join(T.tmp, 'smoke-progress.png'), (await win.webContents.capturePage()).toPNG());
  await wait(800);
  R.deployHold = R.deployHold && !(await js(`${flat}.includes('held-7')`));
  await js(`onInput(activePane(), '\\r'); true`);
  R.deployDone = await until(`${flat}.includes('held-7') && ${flat}.includes('모든 단계를 입력했습니다')`, 8000)
    && !(await js(`${flat}.includes('deploy-secret')`));
  R.autoProgress = R.autoProgress && await until(`activePane().autoEl.hidden`, 3000);
  openAnswer = [path.join(T.tmp, 'back')];
  fs.writeFileSync(path.join(T.tmp, 'smoke-deploy-run.png'), (await win.webContents.capturePage()).toPNG());
  // 실행 기록: 끝난 작업이 결과와 함께 남고, 기록 창에서 볼 수 있다. 터미널 창의 기록에는 대신 입력한 내용이 남는다
  R.runHistory = await until(`api.store.deployRuns(S.deploys.find((d) => d.name === 'dep-test').id).then((r) => r.length === 1 && r[0].result === 'done' && r[0].file === 'drop.txt' && r[0].step === 3 && r[0].total === 3)`, 4000);
  await js(`showRuns(S.deploys.find((d) => d.name === 'dep-test')); true`);
  R.runHistory = R.runHistory && await until(`document.querySelector('#logDlg').open && /완료  3\\/3 단계  \\d+초  drop.txt  was-test/.test(document.querySelector('#logBody').textContent)`, 3000)
    && await js(`activePane().log.some((l) => l.text.includes('작업 "dep-test" 1/3 was-test 입력: echo dep-')) && !JSON.stringify(activePane().log).includes('deploy-secret')`);
  await js(`document.querySelector('#logClose').click(); true`);

  // F5. 세션을 지정한 작업: 다른 터미널을 보고 있어도 누르면 그 세션에 접속부터 하고 거기서 실행한다
  R.deploySessionRejected = await js(`api.store.saveDeploy({ name: 'x', sessionId: __sid('auto'), steps: [{ send: 'ls' }] }).then(() => false, (e) => /자동 입력/.test(e.message))`);
  await js(`api.store.saveDeploy({ name: 'sess-test', sessionId: __sid('dev-2'), remoteDir: ${JSON.stringify(remote)}, steps: [{ wait: ${JSON.stringify(promptEnd)}, send: 'echo auto-conn-$((4+5)) {name}' }] }).then(applyState)`);
  openAnswer = [path.join(T.tmp, 'local', 'drop.txt')];
  const tabsBefore = await js(`S.tabs.length`);
  await js(`[...document.querySelectorAll('#deploys .task')].find((n) => n.textContent.includes('sess-test')).querySelector('.task-run').click(); true`);
  R.deploySession = await until(`S.tabs.length === ${tabsBefore + 1} && activePane().name === 'dev-2' && ${flat}.includes('auto-conn-9 drop.txt')`, 15000);
  openAnswer = [path.join(T.tmp, 'back')];
  await js(`closeTab(S.activeTab); true`);

  // 작업 목록: 줄을 누르면 실행하지 않고 편집 창이 열린다 (실행은 오른쪽 버튼으로만). 이름 아래에 세션이 보인다
  R.taskRow = await js(`(() => {
    const node = [...document.querySelectorAll('#deploys .task')].find((n) => n.textContent.includes('sess-test'));
    const sub = node.querySelector('.task-sub').textContent;
    node.click();
    const ok = document.querySelector('#deployDlg').open && document.querySelector('#deployForm').elements.name.value === 'sess-test' && sub.includes('dev-2') && !!node.querySelector('.task-run');
    document.querySelector('#deployDlg').close();
    return ok;
  })()`);

  await wait(200);
  fs.writeFileSync(path.join(T.tmp, 'smoke-tasks.png'), (await win.webContents.capturePage({ x: 0, y: 380, width: 520, height: 488 })).toPNG());

  // F6. 파일을 올리지 않는 작업: 파일 선택 없이 확인만 거쳐 명령을 입력한다. {file} 을 쓰면서 올리기를 끄면 저장을 거부한다
  R.deployNoFileRejected = await js(`api.store.saveDeploy({ name: 'x', upload: false, steps: [{ send: 'ls {file}' }] }).then(() => false, (e) => /파일 올리기/.test(e.message))`);
  await js(`setActivePane(__dev[0]); true`);
  await settle();
  await js(`api.store.saveDeploy({ name: 'nofile-test', upload: false, steps: [{ wait: ${JSON.stringify(promptEnd)}, send: 'echo no-file-$((7+8))' }] }).then(applyState)`);
  const boxesBefore = boxes.length;
  openAnswer = ['/this/must/not/be/used'];
  await js(`[...document.querySelectorAll('#deploys .task')].find((n) => n.textContent.includes('nofile-test')).querySelector('.task-run').click(); true`);
  R.deployNoFile = await until(`${flat}.includes('no-file-15')`, 8000) && boxes.slice(boxesBefore).some((m) => m.includes('nofile-test') && m.includes('실행할까요'));
  openAnswer = [path.join(T.tmp, 'back')];

  // F6b. 중단 버튼: 입력해 둔 명령을 실행하지 않고 멈춘다
  await settle();
  await js(`api.store.saveDeploy({ name: 'stop-test', upload: false, steps: [{ wait: ${JSON.stringify(promptEnd)}, send: 'echo stop-$((1+1))', hold: true }, { wait: ${JSON.stringify(promptEnd)}, send: 'echo after-stop' }] }).then(applyState)`);
  await js(`[...document.querySelectorAll('#deploys .task')].find((n) => n.textContent.includes('stop-test')).querySelector('.task-run').click(); true`);
  const stopShown = await until(`!activePane().autoEl.hidden && activePane().autoEl.textContent.includes('stop-test 1/2')`, 8000);
  await js(`activePane().autoEl.querySelector('.pane-auto-stop').click(); true`);
  R.autoStop = stopShown && await until(`activePane().autoEl.hidden && ${flat}.includes('남은 단계를 중단했습니다')`, 3000);
  await js(`onInput(activePane(), '\\x15'); true`);
  await wait(600);
  R.autoStop = R.autoStop && !(await js(`/^stop-2$/m.test(__screen(activePane())) || ${flat}.includes('after-stop')`));

  // F7. 단계 복사와 끌어서 순서 바꾸기: 복사한 비밀값 단계는 저장된 값을 이어받고, 끌어 옮긴 순서대로 저장된다
  await js(`api.store.saveDeploy({ name: 'copy-test', upload: false, steps: [{ send: 'echo a' }, { wait: 'pw:', send: 'copy-secret', masked: true }, { send: 'echo c' }] }).then(applyState)`);
  await js(`editDeploy(S.deploys.find((d) => d.name === 'copy-test')); true`);
  await js(`(() => {
    const rows = () => [...document.querySelectorAll('#deployStepList .step')];
    rows()[1].querySelector('.step-copy').click();
    // 맨 위 줄을 손잡이로 잡아 맨 아래 줄 밑으로 끈다
    const dt = new DataTransfer();
    const first = rows()[0];
    first.querySelector('.step-grip').dispatchEvent(new DragEvent('dragstart', { dataTransfer: dt, bubbles: true }));
    const last = rows().at(-1);
    const r = last.getBoundingClientRect();
    last.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true, clientX: r.left + 20, clientY: r.bottom - 2 }));
    first.querySelector('.step-grip').dispatchEvent(new DragEvent('dragend', { dataTransfer: dt, bubbles: true }));
    return true;
  })()`);
  await wait(300);
  fs.writeFileSync(path.join(T.tmp, 'smoke-steps.png'), (await win.webContents.capturePage()).toPNG());
  await js(`document.querySelector('#deployForm').requestSubmit(); true`);
  await until(`!document.querySelector('#deployDlg').open`, 3000);
  R.stepCopyDrag = await js(`(() => {
    const st = S.deploys.find((d) => d.name === 'copy-test').steps;
    return JSON.stringify(st.map((x) => [x.send, x.wait, !!x.masked, !!x.hasValue])) === JSON.stringify([['', 'pw:', true, true], ['', 'pw:', true, true], ['echo c', '', false, false], ['echo a', '', false, false]])
      && !JSON.stringify(S.deploys).includes('copy-secret');
  })()`);

  // G. 저장된 비밀번호로 접속 / 틀린 비밀번호
  await js(`openTab([__sid('pw-saved')]); true`);
  R.pwSaved = await until(`__panes('pw-saved')[0]?.state === 'ready' && __screen(__panes('pw-saved')[0]).includes('PWSHELL alice')`);
  await js(`openTab([__sid('pw-bad')]); true`);
  R.pwBad = await until(`__panes('pw-bad')[0]?.state === 'closed' && __screen(__panes('pw-bad')[0]).includes('인증에 실패')`);

  // H. 비밀번호를 저장하지 않은 세션: 물어보고, 같은 세션을 다시 열 때는 묻지 않는다
  await js(`openTab([__sid('pw-ask')]); true`);
  R.pwAskTitle = await answerPrompt('pw-secret');
  R.pwAsk = await until(`__panes('pw-ask')[0]?.state === 'ready'`);
  await js(`splitPane('row', __sid('pw-ask')); true`);
  R.pwAskRemembered = await until(`__panes('pw-ask').length === 2 && __panes('pw-ask').every((p) => p.state === 'ready')`, 5000)
    && !(await js(`document.querySelector('#promptDlg').open`));

  // I. 비밀번호 + OTP (keyboard-interactive)
  await js(`openTab([__sid('otp')]); true`);
  await answerPrompt('anything');
  R.otpTitle = await answerPrompt('123456');
  R.otp = await until(`__panes('otp')[0]?.state === 'ready'`);

  // I2. 접속 후 자동 입력: 편집 창에서 비밀값을 비워 둔 채 저장해도 값이 유지되고, 접속하면 단계가 차례로 입력된다
  await js(`editSession(S.sessions.find((s) => s.name === 'auto')); true`);
  const rows = await js(`[...document.querySelectorAll('#stepList .step')].map((r) => [r.querySelector('.step-wait').value, r.querySelector('.step-send').value, r.querySelector('.step-send').type])`);
  await js(`document.querySelector('#stepAdd').click(); true`);
  fs.writeFileSync(path.join(T.tmp, 'smoke-dialog.png'), (await win.webContents.capturePage()).toPNG());
  await js(`document.querySelector('#sessionForm').requestSubmit(); true`);
  // 세션의 자동 입력에는 작업 전용 종류(Enter 는 직접, 매번 묻기)가 나오지 않는다
  const kinds = await js(`[...document.querySelectorAll('#stepList .step')].map((r) => [...r.querySelector('.step-kind').options].map((o) => o.value).join(','))`);
  R.stepDialog = JSON.stringify(rows) === JSON.stringify([['$', 'echo auto-ok', 'text'], ['$', '', 'password']])
    && kinds.every((k) => k === 'cmd,secret')
    && await until(`!document.querySelector('#sessionDlg').open`, 3000)
    && await js(`(() => { const st = S.sessions.find((s) => s.name === 'auto').steps; return st.length === 2 && st[1].hasValue; })()`);
  await js(`openTab([__sid('auto')]); true`);
  R.autoSteps = await until(`__panes('auto')[0]?.state === 'ready' && __screen(__panes('auto')[0]).includes('echo auto-ok') && __screen(__panes('auto')[0]).includes('step-secret')`);

  // J. 호스트 키가 바뀐 서버는 막는다
  require('../src/store').setKnownHost(`[127.0.0.1]:${T.sshdPort}`, 'SHA256:bogus');
  await js(`openTab([__sid('bastion')]); true`);
  R.hostKeyChangedBlocked = await until(`__panes('bastion')[0]?.state === 'closed'`)
    && boxes.some((m) => m.includes('호스트 키가 바뀌었습니다'));

  // K. 저장된 비밀번호 지우기
  R.clearPassword = await js(`api.store.saveSession({ ...S.sessions.find((s) => s.name === 'pw-saved'), clearPassword: true }).then((st) => st.sessions.find((s) => s.name === 'pw-saved').hasPassword === false)`);

  // K2. 탭 이동, 세션 찾기 (Cmd+P 로 검색 칸에 가서 Enter 로 연다)
  const tabIdx = await js(`S.tabs.indexOf(curTab())`);
  await cmdKey('BracketRight', '}', { shiftKey: true });
  R.tabCycle = await js(`S.tabs.indexOf(curTab()) === (${tabIdx} + 1) % S.tabs.length`);
  const tabCount = await js(`S.tabs.length`);
  // 탭을 옮기면 다음 화면 갱신 때 터미널로 포커스가 돌아간다. 그 뒤에 눌러야 검색 칸의 포커스를 빼앗기지 않는다.
  await wait(400);
  await cmdKey('KeyP', 'p');
  const inFilter = await js(`document.activeElement.id === 'treeFilter'`);
  await js(`(() => { const f = document.activeElement; f.value = 'dev-2'; f.dispatchEvent(new Event('input')); f.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return true; })()`);
  R.findSession = inFilter && await until(`S.tabs.length === ${tabCount + 1} && tabPanes(curTab())[0].name === 'dev-2'`, 3000);
  R.findSession = R.findSession && await js(`document.querySelector('#treeFilter').value === '' && S.filter === ''`);

  // K3. 언어: 메뉴에서 English 를 고르면 화면, 메뉴, 메인 프로세스의 오류 문구가 영어로 바뀌고 저장된다. 한국어를 고르면 돌아온다
  const findMenu = (label, items = Menu.getApplicationMenu().items) => {
    for (const it of items) {
      if (it.label === label) return it;
      const hit = it.submenu && findMenu(label, it.submenu.items);
      if (hit) return hit;
    }
    return null;
  };
  findMenu('English').click();
  R.langEnglish = await until(`document.querySelector('#btnNewSession').textContent === '+ Session'`, 3000)
    && await js(`document.querySelector('#treeFilter').placeholder === 'Search by name or host' && document.querySelector('#taskTitle').textContent.includes('Tasks') && document.documentElement.lang === 'en'`)
    && !!findMenu('View') && !findMenu('보기')
    && await js(`api.store.saveSession({ user: 'u' }).then(() => false, (e) => /Enter a host/.test(e.message))`)
    && require('../src/store').getLang() === 'en';
  fs.writeFileSync(path.join(T.tmp, 'smoke-en.png'), (await win.webContents.capturePage()).toPNG());
  findMenu('한국어').click();
  R.langBack = await until(`document.querySelector('#btnNewSession').textContent === '+ 세션'`, 3000) && !!findMenu('보기')
    && await js(`api.store.get().then((st) => st.lang === 'ko')`);

  // K4. 업데이트 확인: 누르기 전에는 아무 데도 묻지 않고, 새 버전이 있으면 업데이트 명령을 알려 준다. 같거나 낮으면 최신이라고 알린다
  const askedBefore = fetched.length;
  boxAnswer = (o) => Math.max(0, (o.buttons || []).indexOf('명령 복사'));
  findMenu('업데이트 확인...').click();
  await wait(500);
  R.updateCheck = askedBefore === 0 && fetched.length === 1 && fetched[0] === 'https://api.github.com/repos/ChangSol/soldeck/releases/latest'
    && boxes.some((m) => m.includes('새 버전 999.0.0')) && clips.at(-1).endsWith('&& npm run update');
  latestRelease = { tag_name: 'v0.0.1' };
  findMenu('업데이트 확인...').click();
  await wait(500);
  R.updateLatest = boxes.some((m) => m.includes('최신 버전입니다'));

  // L. 분할 창 닫기, 연결 중 창 닫기 확인
  const before = await js(`S.panes.size`);
  await js(`closePane(activePane().id); true`);
  R.closePane = (await js(`S.panes.size`)) === before - 1;
  syncAnswer = 1;
  win.close();
  await wait(300);
  R.closeConfirm = !win.isDestroyed() && boxes.some((m) => m.includes('연결된 세션'));

  await js(`activateTab(S.tabs[0].id); true`);
  await wait(500);
  fs.writeFileSync(path.join(T.tmp, 'smoke.png'), (await win.webContents.capturePage()).toPNG());
  // "지금 업데이트": 연결된 세션이 있으면 끊긴다고 확인받고, 업데이트 명령을 터미널로 넘긴 뒤 앱을 끈다
  // (세션을 모두 끊고 앱을 끄는 동작이라 맨 마지막에 확인한다)
  latestRelease = { tag_name: 'v999.0.0' };
  const realQuit = app.quit;
  app.quit = () => { quitCalls++; };
  boxAnswer = () => 0;
  findMenu('업데이트 확인...').click();
  await wait(800);
  app.quit = realQuit;
  R.updateNow = boxes.some((m) => m.includes('끊깁니다')) && opened.length === 1 && /^#!\/bin\/sh\ncd .+ && sh scripts\/update\.sh --wait --open\n$/.test(opened[0]) && quitCalls === 1;
  R.rendererErrors = logs;
  return R;
}

app.on('browser-window-created', (_e, win) => {
  win.webContents.once('did-finish-load', async () => {
    let result;
    try {
      result = await run(win);
    } catch (e) {
      result = { error: e.stack };
    }
    fs.writeFileSync(T.out, JSON.stringify(result, null, 1));
    app.exit(0);
  });
});

require('../main.js');
