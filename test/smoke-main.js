'use strict';
// ui-smoke.js 가 Electron 의 진입점으로 실행한다. 앱 본체(main.js)에는 테스트 코드를 두지 않는다.
const { app, BrowserWindow, dialog, clipboard, Menu, net, shell } = require('electron');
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
let saveAnswer = path.join(T.tmp, 'export.json');
dialog.showSaveDialog = async () => ({ canceled: false, filePath: saveAnswer });
// 클립보드는 실제 시스템 클립보드 대신 기록만 한다 (테스트가 사용자의 클립보드를 덮어쓰지 않게).
const clips = [];
clipboard.writeText = (text) => { clips.push(text); };

// 업데이트 확인은 실제로 GitHub 에 묻지 않고 정해 둔 답을 돌려준다. 바깥 페이지도 열지 않는다.
let latestRelease = { tag_name: 'v999.0.0', html_url: 'https://github.com/ChangSol/soldeck/releases/tag/v999.0.0' };
const fetched = [];
net.fetch = async (url) => { fetched.push(url); return { ok: true, status: 200, json: async () => latestRelease }; };
const externals = [];
shell.openExternal = async (url) => { externals.push(url); };
// "지금 업데이트"는 터미널을 띄우거나 앱을 끄지 않고, 무엇을 실행하려 했는지만 기록한다.
const opened = [];
let quitCalls = 0;
shell.openPath = async (p) => { opened.push(fs.readFileSync(p, 'utf8')); return ''; };

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function run(win) {
  const logs = [];
  win.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 'warning') logs.push(e.message); });
  // 실패하면 어느 스크립트였는지 알 수 있게 앞부분을 붙인다.
  const js = (code) => win.webContents.executeJavaScript(code, true).catch((e) => { throw new Error(`${e.message}\n  in: ${code.slice(0, 160)}\n  console: ${logs.slice(-6).join(" | ")}`); });
  const until = async (code, ms = 10000) => {
    for (const t = Date.now(); Date.now() - t < ms; await wait(100)) if (await js(code)) return true;
    return false;
  };
  const answerPrompt = async (value) => {
    if (!await until(`$('#promptDlg').open`)) return null;
    const title = await js(`$('#promptTitle').textContent`);
    await js(`$('#promptInput').value = ${JSON.stringify(value)}; $('#promptForm').requestSubmit(); true`);
    await until(`!$('#promptDlg').open`, 2000);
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
  // 복사하면 아래쪽에 글자 수(줄바꿈 제외)를 잠깐 보여 준다
  fs.writeFileSync(path.join(T.tmp, 'smoke-copied.png'), (await win.webContents.capturePage()).toPNG());
  const copiedCount = [...selected.replace(/[\r\n]/g, '')].length.toLocaleString();
  R.copyNotice = await js(`!$('#copied').hidden && $('#copied').textContent === ${JSON.stringify(`${copiedCount}자를 복사했습니다`)}`)
    && await until(`$('#copied').hidden`, 3000);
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

  // D3b. 터미널 찾기: Cmd+F 로 열고, 칠 때마다 맨 아래부터 위로 찾고, Enter/Shift+Enter/Cmd+G 로 옮기며 몇 번째인지 보여 준다.
  // 찾은 곳은 선택되지만 클립보드에 복사하지 않는다. 방식(대소문자, 정규식)은 저장되고, 잘못된 정규식은 오류로 보인다.
  // 명령 줄 자체(fx-$((1+1)))는 fx-2 와 맞지 않으므로, 출력 줄 하나에 있는 세 곳(0, 5, 11번째 칸)만 찾힌다.
  await settle();
  await js(`onInput(activePane(), 'echo fx-$((1+1)) fx-$((1+1))X fx-$((1+1))x\\r'); true`);
  const fxShown = await until(`__screen(activePane()).includes('fx-2 fx-2X fx-2x')`, 6000);
  await settle();
  await js(`activePane().term.focus(); true`);
  const clipsBefore = clips.length;
  const find = {
    type: (v) => js(`(() => { const i = activePane().find.input; i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event('input')); return true; })()`),
    key: (k, extra = {}) => js(`activePane().find.input.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, ...${JSON.stringify(extra)}, bubbles: true, cancelable: true })); true`),
    opt: (k) => js(`activePane().find.opts.${k}.click(); true`),
    // 찾기 칸의 개수 표시와 지금 선택된 곳. 선택은 글자(정규식 가능)나, 출력 줄에서 시작하는 칸 번호로 준다.
    // 맞지 않으면 실제 값을 남겨 결과에 함께 보인다.
    is: async (count, sel) => {
      const m = (v) => (v instanceof RegExp ? `${v}.test` : `${JSON.stringify(v)} === `);
      const at = typeof sel === 'number' ? ` && activePane().term.getSelectionPosition()?.start.x === ${sel}`
        : sel === undefined ? '' : ` && ${m(sel)}(activePane().term.getSelection())`;
      const ok = await until(`${m(count)}(activePane().find.count.textContent)${at}`, 2000);
      if (!ok) findSeen.push(`${count}|${sel} -> ${await js(`JSON.stringify([activePane().find.count.textContent, activePane().term.getSelection(), activePane().term.getSelectionPosition()?.start.x])`)}`);
      return ok;
    },
  };
  const findSeen = [];
  await cmdKey('KeyF', 'f');
  const findOpen = await js(`!activePane().find.el.hidden && document.activeElement === activePane().find.input && activePane().find.input.placeholder === '터미널에서 찾기'`);
  await find.type('FX-2');
  const typed = await find.is('3/3', 11) && await until(`document.querySelectorAll('.xterm-find-result-decoration').length >= 3`, 2000);
  fs.writeFileSync(path.join(T.tmp, 'smoke-find.png'), (await win.webContents.capturePage()).toPNG());
  // 처음엔 맨 아래(최근 출력)의 마지막 곳을 고른다. Enter 는 위로, Shift+Enter 는 아래로, Cmd+G 는 위로
  await find.key('Enter');
  const stepUp = await find.is('2/3', 5);
  await find.key('Enter', { shiftKey: true });
  const stepDown = await find.is('3/3', 11);
  await cmdKey('KeyG', 'g');
  const cmdG = await find.is('2/3', 5);
  await wait(400);
  const notCopied = clips.length === clipsBefore;
  // 찾기 칸이 열린 채 터미널 글자를 누르면 칠하기와 다시 세기를 멈춘다. 찾은 바로 그 자리를 직접 다시 고르면 평소처럼 복사된다
  const clickStops = await js(`(() => {
    const pane = activePane();
    const t = pane.term;
    const p = t.getSelectionPosition();
    const scr = pane.termEl.querySelector('.xterm-screen');
    const r = scr.getBoundingClientRect();
    const at = { bubbles: true, cancelable: true, button: 0, clientX: r.left + 2, clientY: r.top + 2 };
    scr.dispatchEvent(new MouseEvent('mousedown', at));
    document.dispatchEvent(new MouseEvent('mouseup', at));
    t.clearSelection();
    t.select(p.start.x, p.start.y, p.end.x - p.start.x);
    return pane.find.res === null && pane.find.count.textContent === '' && !pane.find.el.hidden;
  })()`) && await until(`document.querySelectorAll('.xterm-find-result-decoration').length === 0`, 2000);
  await wait(400);
  const manualCopied = clips.length === clipsBefore + 1 && clips.at(-1) === 'fx-2';
  // 찾기 칸에서 Enter 를 누르면 다시 찾는다
  await find.key('Enter');
  const resumed = await find.is(/^[123]\/3$/);
  await find.opt('caseSensitive');
  const caseNone = await find.is('결과 없음') && await js(`activePane().find.input.classList.contains('bad') && activePane().find.opts.caseSensitive.classList.contains('on')`);
  await find.type('fx-2X');
  const caseOne = await find.is('1/1', 'fx-2X');
  await find.opt('caseSensitive');
  await find.opt('regex');
  await find.type('fx-\\d[xX]');
  const regex = await find.is(/^[12]\/2$/, /^fx-2[xX]$/);
  // 잘못된 정규식과 빈 글자와도 맞는 식은 찾지 않고 오류를 보인다 (이유는 툴팁)
  await find.type('fx-(');
  const regexBad = await find.is('정규식 오류') && await js(`!!activePane().find.count.dataset.tip && !activePane().find.count.hasAttribute('title')`) && await until(`document.querySelectorAll('.xterm-find-result-decoration').length === 0`, 2000);
  await find.type('x*');
  const regexEmpty = await find.is('정규식 오류');
  const saved = await js(`JSON.parse(localStorage.getItem('pref:findOpts')).regex === true`);
  await find.opt('regex');
  await find.type('fx-2');
  const regexOff = await find.is('3/3', 11) && await js(`JSON.parse(localStorage.getItem('pref:findOpts')).regex === false`);
  // Esc 로 닫으면 칠한 것은 지우고, 찾은 곳의 선택과 찾던 글자는 남긴다. 포커스는 터미널로 돌아간다.
  // 출력이 막 멈춘 직후에 닫아도 마찬가지다. 애드온은 출력이 멈추고 200ms 뒤에 다시 찾도록 예약하는데,
  // 그 사이에 닫으면 예약된 다시 찾기가 닫은 뒤에 돌며 선택을 지우지 않아야 한다 (출력이 멈추고 60ms 뒤에 닫는다)
  await js(`new Promise((done) => {
    const p = activePane();
    let t = 0;
    const d = p.term.onWriteParsed(() => {
      clearTimeout(t);
      t = setTimeout(() => {
        d.dispose();
        p.find.input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        done(true);
      }, 60);
    });
    onInput(p, 'echo tick-$((1+1))\\r');
  })`);
  await wait(800);
  const closed = await js(`activePane().find.el.hidden && document.activeElement === activePane().term.textarea && activePane().term.getSelectionPosition()?.start.x === 11 && activePane().find.input.value === 'fx-2' && activePane().find.res === null`)
    && await until(`document.querySelectorAll('.xterm-find-result-decoration').length === 0`, 2000);
  await until(`__screen(activePane()).includes('tick-2')`, 6000);
  await settle();
  // 닫힌 채로 메뉴의 "위로 찾기"를 고르면 다시 보이고, 마지막으로 찾은 곳에서 한 칸 위로 간다
  menuClick('위로 찾기');
  const reopened = await find.is('2/3', 5) && await js(`!activePane().find.el.hidden`);
  await find.key('Escape');
  // 터미널에서 글자를 골라 둔 채로 열면 그 글자로 찾고, 고른 그 자리에 머문다
  await js(`(() => {
    const t = activePane().term;
    const b = t.buffer.active;
    let row = -1;
    for (let i = 0; i < b.length; i++) if (b.getLine(i).translateToString(true).startsWith('fx-2 fx-2X')) row = i;
    t.clearSelection();
    t.select(0, row, 4);
    return true;
  })()`);
  await cmdKey('KeyF', 'f');
  const prefill = await js(`activePane().find.input.value === 'fx-2'`) && await find.is('1/3', 0);
  // 화면을 지우면(Cmd+K) 다시 센다
  await cmdKey('KeyK', 'k');
  const cleared = await find.is('결과 없음');
  await find.key('Escape');
  // 정규식으로 찾는 중에 고른 글자로 열면, 그 글자 그대로 찾도록 특수문자를 이스케이프해 넣는다
  await js(`onInput(activePane(), "echo 'rx-(1)'\\r"); true`);
  await until(`/^rx-\\(1\\)$/m.test(__screen(activePane()))`, 6000);
  await settle();
  await js(`(() => {
    toggleFindOpt('regex');
    const t = activePane().term;
    const b = t.buffer.active;
    let row = -1;
    for (let i = 0; i < b.length; i++) if (b.getLine(i).translateToString(true) === 'rx-(1)') row = i;
    t.clearSelection();
    t.select(0, row, 6);
    return true;
  })()`);
  await cmdKey('KeyF', 'f');
  const regexPrefill = await js(`activePane().find.input.value === 'rx-\\\\(1\\\\)'`) && await find.is('2/2', 0);
  await js(`toggleFindOpt('regex'); true`);
  await find.key('Escape');
  // 터미널 우클릭 메뉴에도 있다
  const inMenu = await js(`(() => {
    activePane().termEl.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 300, clientY: 200 }));
    const ok = [...$$('.ctx .mk')].some((k) => k.textContent === '⌘F');
    closeMenu();
    return ok;
  })()`);
  // 우클릭 메뉴를 키보드로 골라 "찾기..."를 실행해도 포커스는 찾기 칸에 간다 (터미널로 되돌리지 않는다)
  const menuKeyFocus = await js(`(() => {
    activePane().term.focus();
    activePane().termEl.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 300, clientY: 200 }));
    const idx = [...$$('.ctx .item')].findIndex((el) => el.textContent.includes('찾기...'));
    const key = (k) => window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    for (let i = 0; i <= idx; i++) key('ArrowDown');
    key('Enter');
    return idx >= 0 && !$('.ctx') && !activePane().find.el.hidden && document.activeElement === activePane().find.input;
  })()`);
  await find.key('Escape');
  R.termFind = { fxShown, findOpen, typed, stepUp, stepDown, cmdG, notCopied, clickStops, manualCopied, resumed, caseNone, caseOne, regex, regexBad, regexEmpty, saved, regexOff, closed, reopened, prefill, cleared, regexPrefill, inMenu, menuKeyFocus };
  R.termFind = Object.entries(R.termFind).filter(([, v]) => v !== true).map(([k]) => k).join(', ') || true;
  R.termFindSeen = findSeen;
  await js(`activePane().term.clearSelection(); activePane().term.focus(); true`);

  // D4. 터미널 우클릭 메뉴: 항목마다 아이콘이 있고, 단축키가 있는 동작은 단축키를 함께 보여 준다. 버튼에도 아이콘이 붙는다
  R.contextMenu = await js(`(() => {
    activePane().termEl.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 300, clientY: 200 }));
    const m = $('.ctx');
    const keys = m ? [...m.querySelectorAll('.mk')].map((k) => k.textContent) : [];
    const ok = keys.includes('⌘D') && keys.includes('⇧⌘W') && m.querySelectorAll('svg.ic').length >= 8 && !!$('#btnSftp svg.ic');
    closeMenu();
    return ok;
  })()`);
  // 세션 우클릭 메뉴: 항목마다 키가 적혀 있고, 메뉴가 떠 있는 동안 그 키를 누르면 실행된다 (E -> 편집 창)
  R.menuHotKey = await js(`(() => {
    const node = [...$$('#tree .node.session')].find((n) => n.textContent.includes('bastion'));
    node.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 300 }));
    const keys = [...$$('.ctx .mk')].map((k) => k.textContent).join(' ');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ㄷ', code: 'KeyE', bubbles: true, cancelable: true }));
    const ok = keys === '↵ R B E C A ⌫' && !$('.ctx') && $('#sessionDlg').open && $('#sessionForm').elements.name.value === 'bastion';
    $('#sessionDlg').close();
    return ok;
  })()`);

  // D5. 왼쪽 사이드바 접기/펼치기: 단축키와 버튼으로 접고 편다. 접은 채로 세션 찾기를 누르면 다시 펴진다
  await cmdKey('KeyB', 'B', { shiftKey: true });
  const sideHidden = await js(`$('#sidebar').hidden && $('#sideResizer').hidden && !$('#btnSidebar').classList.contains('on')`);
  await cmdKey('KeyP', 'p');
  const sideBack = await js(`!$('#sidebar').hidden && document.activeElement.id === 'treeFilter'`);
  await js(`$('#btnSidebar').click(); $('#btnSidebar').click(); activePane().term.focus(); true`);
  // 제목 줄: 앱 이름과 양쪽 접기 버튼이 있고, 줄 자체는 창을 끄는 영역이며 버튼은 눌린다. 탭은 그 아래 터미널 위에 있다
  const bar = await js(`(() => { const css = (el) => getComputedStyle(el).webkitAppRegion; const t = $('#titlebar'); return t.parentElement.id === 'app' && t.nextElementSibling.id === 'cols' && $('#brand').textContent.trim() === 'SolDeck' && css(t) === 'drag' && css($('#btnSidebar')) === 'no-drag' && css($('#btnSftp')) === 'no-drag' && $('#tabs').closest('#main') !== null; })()`);
  R.sidebarToggle = bar && sideHidden && sideBack && await js(`!$('#sidebar').hidden && !!$('#btnSidebar svg.ic')`);

  // D6. 툴팁: 마우스를 올리면 기본 툴팁보다 빨리 앱의 툴팁이 뜨고, 누르면 사라진다
  await js(`$('#btnSftp').dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); true`);
  const tipEarly = await js(`$('#tip').hidden`);
  R.tooltip = tipEarly && await until(`!$('#tip').hidden && $('#tip').textContent.includes('SFTP') && !$('#btnSftp').hasAttribute('title')`, 1000);
  await js(`document.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); true`);
  R.tooltip = R.tooltip && await js(`$('#tip').hidden`);

  // E. SFTP: Finder 에서 끌어다 놓기 업로드 (실제 드래그 이벤트를 주입)
  const remote = path.join(T.tmp, 'remote');
  R.sftpOpenByDefault = await js(`S.sftpOpen && !$('#sftp').hidden && $('#btnSftp').classList.contains('on')`);
  await until(`F.path !== ''`);
  await js(`sftpLoad(${JSON.stringify(remote)}); true`);
  // 목록을 불러오는 동안 진행 막대가 켜지고, 끝나면 꺼진다
  const busyOn = await js(`$('#sftpBusy').classList.contains('on')`);
  R.sftpCd = await until(`F.path === ${JSON.stringify(remote)}`);
  R.sftpBusy = busyOn && await until(`!$('#sftpBusy').classList.contains('on') && F.busy === 0`, 3000);
  const rect = await js(`(() => { const r = $('#sftpList').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`);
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
  await js(`$('#sftpLog').click(); true`);
  const logText = await js(`$('#logDlg').open ? $('#logBody').textContent : ''`);
  R.opLog = ['subsystem sftp', `put ${path.join(T.tmp, 'local', 'drop.txt')} -> ${remote}/drop.txt`, `get ${remote}/drop.txt -> `, `ls ${local}`, 'exec 터미널 위치 조회 -> ', 'readlink "/proc/$p/cwd"']
    .every((w) => logText.includes(w));
  await wait(400);
  fs.writeFileSync(path.join(T.tmp, 'smoke-log.png'), (await win.webContents.capturePage()).toPNG());
  await js(`$('#logClose').click(); true`);

  // F3. 자주 쓰는 명령: 기본 예시가 있고, 누르면 고른 파일과 현재 폴더를 채워 터미널에 넣는다 (Enter 전에는 실행되지 않는다)
  // 사이드바에는 작업 목록만 있고(처음에 접혀 있다), 자주 쓰는 명령은 터미널 창의 "명령" 버튼에서 고른다
  R.foldSidebar = await js(`(() => { const body = $('#deploys'); const was = body.hidden; $('#taskTitle').click(); return was && !body.hidden && !$('#sidebar #snippets'); })()`);
  R.paneMenu = await js(`(() => { activePane().el.querySelector('.pane-cmd').click(); const m = $('.ctx'); const ok = !!m && m.textContent.includes(S.snippets[0].name) && m.textContent.includes('작업: dep-test'); closeMenu(); return ok; })()`);
  // 명령 관리 창: "명령" 메뉴에서 열고, 여기서 고치거나 지운다
  R.snippetManage = await js(`(() => {
    activePane().el.querySelector('.pane-cmd').click();
    const item = [...$$('.ctx .item')].find((x) => x.textContent.includes('명령 관리'));
    item.click();
    const dlg = $('#snippetsDlg');
    const ok = dlg.open && dlg.querySelectorAll('.snip-row').length === S.snippets.length && !!dlg.querySelector('.snip-row .x');
    dlg.close();
    return ok;
  })()`);
  R.snippetDefaults = await js(`S.snippets.length >= 3 && $$('#snippetsDlg .snip-row').length === S.snippets.length`);
  await js(`api.store.saveSnippet({ name: 'snip-test', command: 'echo snip-$((6+1)) {dir} {file}' }).then(applyState)`);
  R.snippetNeedsFile = await js(`(() => { F.sel.clear(); runSnippet(S.snippets.find((s) => s.name === 'snip-test')); return $('#toast').textContent.includes('파일을 먼저 선택'); })()`);
  // 서버가 준 파일 이름에 제어 문자가 있으면 터미널에 넣지 않는다
  R.snippetControlChar = await js(`(() => { F.sel.clear(); F.sel.add('x\\u0003rm -rf ~\\r'); runSnippet(S.snippets.find((s) => s.name === 'snip-test')); return $('#toast').textContent.includes('제어 문자'); })()`);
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
  R.deployDialog = await js(`(() => { const rows = [...$$('#deployStepList .step')]; return rows.length === 3 && rows[1].querySelector('.step-send').type === 'password' && rows[1].querySelector('.step-send').value === '' && rows[2].querySelector('.step-kind').value === 'hold' && rows[1].querySelector('.step-kind').value === 'secret'; })()`);
  await js(`$('#deployForm').requestSubmit(); true`);
  await until(`!$('#deployDlg').open`, 3000);
  R.deployDialog = R.deployDialog && await js(`S.deploys.find((d) => d.name === 'dep-test').steps[1].hasValue`);
  openAnswer = [path.join(T.tmp, 'local', 'drop.txt')];
  fs.writeFileSync(path.join(T.tmp, 'local', 'drop.txt'), 'deployed');
  await js(`[...$$('#deploys .task')].find((n) => n.textContent.includes('dep-test')).querySelector('.task-run').click(); true`);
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
  R.runHistory = R.runHistory && await until(`$('#logDlg').open && /완료  3\\/3 단계  \\d+초  drop.txt  was-test/.test($('#logBody').textContent)`, 3000)
    && await js(`activePane().log.some((l) => l.text.includes('작업 "dep-test" 1/3 was-test 입력: echo dep-')) && !JSON.stringify(activePane().log).includes('deploy-secret')`);
  await js(`$('#logClose').click(); true`);

  // F5. 세션을 지정한 작업: 다른 터미널을 보고 있어도 누르면 그 세션에 접속부터 하고 거기서 실행한다
  R.deploySessionRejected = await js(`api.store.saveDeploy({ name: 'x', sessionId: __sid('auto'), steps: [{ send: 'ls' }] }).then(() => false, (e) => /자동 입력/.test(e.message))`);
  await js(`api.store.saveDeploy({ name: 'sess-test', sessionId: __sid('dev-2'), remoteDir: ${JSON.stringify(remote)}, steps: [{ wait: ${JSON.stringify(promptEnd)}, send: 'echo auto-conn-$((4+5)) {name}' }] }).then(applyState)`);
  openAnswer = [path.join(T.tmp, 'local', 'drop.txt')];
  const tabsBefore = await js(`S.tabs.length`);
  await js(`[...$$('#deploys .task')].find((n) => n.textContent.includes('sess-test')).querySelector('.task-run').click(); true`);
  R.deploySession = await until(`S.tabs.length === ${tabsBefore + 1} && activePane().name === 'dev-2' && ${flat}.includes('auto-conn-9 drop.txt')`, 15000);
  // 작업이 연 탭의 제목은 작업 이름이고, 터미널 창 머리줄에는 세션 이름이 나온다
  R.deploySession = R.deploySession && await js(`$('#tabs .tab.active .t').textContent === 'sess-test' && $('.pane-title', activePane().el).textContent.startsWith('dev-2')`);
  // 그 세션의 터미널이 이미 열려 선택돼 있어도, 다시 실행하면 또 새 탭으로 연다
  await settle();
  const firstPane = await js(`activePane().id`);
  await js(`[...$$('#deploys .task')].find((n) => n.textContent.includes('sess-test')).querySelector('.task-run').click(); true`);
  R.deploySession = R.deploySession && await until(`S.tabs.length === ${tabsBefore + 2} && activePane().id !== ${JSON.stringify(firstPane)} && activePane().name === 'dev-2' && ${flat}.includes('auto-conn-9 drop.txt')`, 15000);
  openAnswer = [path.join(T.tmp, 'back')];
  await js(`closeTab(S.activeTab); true`);
  await js(`closeTab(S.activeTab); true`);

  // 작업 목록: 줄을 누르면 실행하지 않고 편집 창이 열린다 (실행은 오른쪽 버튼으로만). 이름 아래에 세션이 보인다
  R.taskRow = await js(`(() => {
    const node = [...$$('#deploys .task')].find((n) => n.textContent.includes('sess-test'));
    const sub = node.getAttribute('title') || node.dataset.tip || '';
    node.click();
    const ok = $('#deployDlg').open && $('#deployForm').elements.name.value === 'sess-test' && sub.includes('dev-2') && !!node.querySelector('.task-run') && !node.querySelector('.task-sub') && node.querySelector('.label').textContent === 'sess-test';
    $('#deployDlg').close();
    return ok;
  })()`);

  // 작업 목록: 줄을 끌어 순서를 바꾸고, 폴더를 만들어 그 안에 넣는다. 폴더와 작업은 맨 위 단계에서 섞어 놓을 수 있다
  boxAnswer = () => 0;
  R.taskReorder = await js(`(async () => {
    // from 줄을 to 줄의 세로 위치 at(0 위 ~ 1 아래)에 끌어다 놓는다. 놓기 직전 to 줄의 표시(class)를 돌려준다
    globalThis.__drag = async (from, to, at, drop = true) => {
      const dt = new DataTransfer();
      from.dispatchEvent(new DragEvent('dragstart', { dataTransfer: dt, bubbles: true }));
      const r = to.getBoundingClientRect();
      to.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true, clientX: r.left + 30, clientY: r.top + r.height * at }));
      const marked = to.className;
      if (drop) to.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
      from.dispatchEvent(new DragEvent('dragend', { dataTransfer: dt, bubbles: true }));
      await new Promise((res) => setTimeout(res, 300));
      return marked;
    };
    const nameOf = (k) => (k.startsWith('g:') ? '[' + k.slice(2) + ']' : S.deploys.find((d) => d.id === k.slice(2)).name);
    const rootNames = () => S.taskTree.root.map(nameOf);
    const tRow = (name) => [...$$('#deploys .task')].find((n) => n.querySelector('.label').textContent === name);
    const gRow = (name) => [...$$('#deploys .task-folder')].find((n) => n.dataset.folder === name);
    const before = rootNames();
    const [first, second, last] = [before[0], before[1], before.at(-1)];
    // 맨 아래 작업을 맨 위로
    const m1 = await __drag(tRow(last), tRow(first), 0.1);
    const want = [last, ...before.slice(0, -1)];
    const reordered = rootNames().join() === want.join() && (await api.store.get()).taskTree.root.join() === S.taskTree.root.join();
    // 폴더를 만들고, 작업을 그 안에 넣는다 (폴더 줄의 가운데에 놓기)
    applyState(await api.store.addTaskFolder('grp'));
    const made = !!gRow('grp') && rootNames().includes('[grp]');
    const m2 = await __drag(tRow(first), gRow('grp'), 0.5);
    const inFolder = S.deploys.find((d) => d.name === first).folder === 'grp' && !rootNames().includes(first)
      && tRow(first).classList.contains('in-folder') && gRow('grp').querySelector('.sub').textContent === '1';
    // 폴더를 다른 작업 아래로 옮긴다. 폴더 안의 작업은 함께 간다
    const m3 = await __drag(gRow('grp'), tRow(second), 0.9);
    const rows = [...$$('#deploys .node')];
    const folderMoved = rootNames().indexOf('[grp]') === rootNames().indexOf(second) + 1 && rows.indexOf(tRow(first)) === rows.indexOf(gRow('grp')) + 1;
    // 폴더를 접으면 안의 작업이 가려진다
    gRow('grp').click();
    const collapsed = !tRow(first) && !!gRow('grp');
    gRow('grp').click();
    // 이름 바꾸기, 같은 이름과 폴더 안의 폴더는 거부
    const r = await api.store.renameTaskFolder('grp', 'grp2');
    applyState(r.state);
    const renamed = r.name === 'grp2' && S.deploys.find((d) => d.name === first).folder === 'grp2' && !!gRow('grp2');
    applyState(await api.store.addTaskFolder('other'));
    const dup = await api.store.renameTaskFolder('other', 'grp2').then(() => false, (e) => /이미 있습니다/.test(e.message));
    const nested = await api.store.moveTask('g:other', 'grp2', null).then(() => false, (e) => /폴더 안에 폴더/.test(e.message));
    const m4 = await __drag(gRow('other'), tRow(first), 0.5, false);
    const noNest = !/drop-/.test(m4);
    // 폴더를 지우면 안의 작업은 그 자리에 남는다
    const at = rootNames().indexOf('[grp2]');
    applyState(await api.store.deleteTaskFolder('grp2'));
    applyState(await api.store.deleteTaskFolder('other'));
    const kept = rootNames()[at] === first && S.deploys.find((d) => d.name === first).folder === '' && !S.taskTree.folders.length;
    // 원래 순서로 되돌린다
    for (const n of before) applyState(await api.store.moveTask('t:' + S.deploys.find((d) => d.name === n).id, '', null));
    const restored = rootNames().join() === before.join();
    const ok = before.length >= 3 && m1.includes('drop-before') && reordered && made && m2.includes('drop-into') && inFolder && m3.includes('drop-after') && folderMoved
      && collapsed && renamed && dup && nested && noNest && kept && restored && !$('#deploys .dragging, #deploys .drop-before, #deploys .drop-after, #deploys .drop-into') && !$('#deployDlg').open;
    return ok || JSON.stringify({ before, now: rootNames(), m1, reordered, made, m2, inFolder, m3, folderMoved, collapsed, renamed, dup, nested, noNest, kept, restored });
  })()`);
  if (R.taskReorder !== true) { console.log('    taskReorder', R.taskReorder); R.taskReorder = false; }

  // 보관: 목록에서 사라져 보관함에 모이고, 고쳐도 보관된 채로 남으며, 꺼내면 있던 자리로 돌아온다
  R.archive = await js(`(async () => {
    const ids = (box, cls) => [...$$(box + ' .node.' + cls + ':not(.archived)')].map((n) => n.dataset.id);
    const kept = (box) => [...$$(box + ' .node.archived')].map((n) => n.dataset.id);
    const seen = {};
    const s = S.sessions.find((x) => x.name === 'dev-2');
    const s0 = ids('#tree', 'session');
    applyState(await api.store.archiveSession(s.id, true));
    seen.sHidden = !ids('#tree', 'session').includes(s.id) && !kept('#tree').length && !!$('#tree .archive-head') && !sessionsIn('회사/dev').some((x) => x.id === s.id);
    $('#tree .archive-head').click();
    seen.sKept = kept('#tree').join() === s.id;
    applyState(await api.store.saveSession({ ...S.sessions.find((x) => x.id === s.id) }));
    seen.sEdit = kept('#tree').join() === s.id;
    $('#tree .archive-head').click();
    S.filter = 'dev-2';
    renderTree();
    seen.sSearch = kept('#tree').join() === s.id && !$('#tree .tree-empty');
    S.filter = '';
    S.archiveOpen = true;
    renderTree();
    $('#tree .archived .restore').click();
    for (let i = 0; i < 30 && S.sessions.find((x) => x.id === s.id).archived; i++) await new Promise((r) => setTimeout(r, 50));
    seen.sBack = ids('#tree', 'session').join() === s0.join() && !$('#tree .archive-head');
    S.archiveOpen = false;
    const dp = S.deploys.find((x) => x.name === 'sess-test');
    const d0 = ids('#deploys', 'task');
    applyState(await api.store.archiveDeploy(dp.id, true));
    seen.dHidden = !ids('#deploys', 'task').includes(dp.id) && !kept('#deploys').length;
    $('#deploys .archive-head').click();
    seen.dKept = kept('#deploys').join() === dp.id && !$('#deploys .archived .task-run');
    applyState(await api.store.saveDeploy({ ...S.deploys.find((x) => x.id === dp.id), hosts: '' }));
    seen.dEdit = kept('#deploys').join() === dp.id;
    applyState(await api.store.duplicateDeploy(dp.id));
    const copy = S.deploys[S.deploys.findIndex((x) => x.id === dp.id) + 1];
    seen.dCopy = !copy.archived;
    await api.store.deleteDeploy(copy.id);
    applyState(await api.store.archiveDeploy(dp.id, false));
    seen.dBack = ids('#deploys', 'task').join() === d0.join() && !$('#deploys .archive-head');
    S.taskArchiveOpen = false;
    return Object.values(seen).every(Boolean) || JSON.stringify(seen);
  })()`);
  if (R.archive !== true) { console.log('    archive', R.archive); R.archive = false; }

  await js(`(async () => {
    await api.store.archiveSession(__sid('dev-3'), true);
    S.archiveOpen = S.taskArchiveOpen = true;
    applyState(await api.store.archiveDeploy(S.deploys.find((d) => d.name === 'ask-test').id, true));
  })()`);
  await wait(200);
  fs.writeFileSync(path.join(T.tmp, 'smoke-archive.png'), (await win.webContents.capturePage()).toPNG());
  await js(`(async () => {
    await api.store.archiveSession(__sid('dev-3'), false);
    S.archiveOpen = S.taskArchiveOpen = false;
    applyState(await api.store.archiveDeploy(S.deploys.find((d) => d.name === 'ask-test').id, false));
  })()`);

  // 작업 제목 줄의 "+ 폴더"로 폴더를 만든다
  await js(`$('#btnNewTaskFolder').click(); true`);
  await answerPrompt('btn-grp');
  R.taskFolderButton = await until(`!!$('#deploys .task-folder[data-folder="btn-grp"]') && !$('#deploys').hidden`, 3000);
  // 폴더 모두 접기, 모두 펴기: 버튼 하나로 오가고, 하나라도 펴져 있으면 접는다. 폴더가 없으면 버튼이 없다
  R.foldAll = await js(`(async () => {
    const n = () => $$('#tree .node.session').length;
    const f = () => $$('#tree .node.folder').length;
    const seen = {};
    const [n0, f0] = [n(), f()];
    const b = $('#btnFoldTree');
    b.click();
    seen.folded = n() < n0 && f() < f0 && S.folders.every((x) => S.collapsed.has(x)) && b.dataset.tip === '폴더 모두 펴기';
    b.click();
    seen.opened = n() === n0 && f() === f0 && b.dataset.tip === '폴더 모두 접기';
    S.collapsed.add(S.folders[0]);
    renderTree();
    b.click();
    seen.partial = S.folders.every((x) => S.collapsed.has(x));
    b.click();
    S.filter = 'dev';
    renderTree();
    seen.search = b.hidden;
    S.filter = '';
    renderTree();
    const t = $('#btnFoldTasks');
    applyState(await api.store.moveTask('t:' + S.deploys.find((d) => d.name === 'ask-test').id, 'btn-grp', null));
    const inside = () => !!$('#deploys .task.in-folder');
    const before = inside() && !t.hidden;
    t.click();
    seen.taskFolded = before && !inside();
    t.click();
    seen.taskOpened = inside();
    return Object.values(seen).every(Boolean) || JSON.stringify(seen);
  })()`);
  if (R.foldAll !== true) { console.log('    foldAll', R.foldAll); R.foldAll = false; }
  await wait(200);
  fs.writeFileSync(path.join(T.tmp, 'smoke-fold.png'), (await win.webContents.capturePage()).toPNG());
  await js(`api.store.deleteTaskFolder('btn-grp').then(applyState)`);
  R.foldAll = R.foldAll && await js(`$('#btnFoldTasks').hidden`);

  // 작업 구역의 높이: 구역 위의 띠를 끌어 바꾸고, 다음에도 그 높이로 뜬다. 두 번 누르면 내용에 맞춘다
  R.taskResize = await js(`(async () => {
    const bar = $('#taskResizer');
    const box = $('#deploys');
    const h0 = box.getBoundingClientRect().height;
    const r = bar.getBoundingClientRect();
    bar.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: r.left + 20, clientY: r.top + 2 }));
    document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: r.left + 20, clientY: r.top - 78 }));
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    const h1 = box.getBoundingClientRect().height;
    const saved = pref('taskHeight', 0);
    bar.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    const h2 = box.getBoundingClientRect().height;
    const ok = Math.abs(h1 - (h0 + 80)) <= 2 && Math.abs(saved - h1) <= 1 && Math.abs(h2 - h0) <= 1 && pref('taskHeight', 0) === 0 && getComputedStyle(bar).cursor === 'row-resize';
    return ok || JSON.stringify({ h0, h1, saved, h2 });
  })()`);
  if (R.taskResize !== true) { console.log('    taskResize', R.taskResize); R.taskResize = false; }

  await wait(200);
  fs.writeFileSync(path.join(T.tmp, 'smoke-tasks.png'), (await win.webContents.capturePage({ x: 0, y: 380, width: 520, height: 488 })).toPNG());

  // F6. 파일을 올리지 않는 작업: 파일 선택 없이 확인만 거쳐 명령을 입력한다. {file} 을 쓰면서 올리기를 끄면 저장을 거부한다
  R.deployNoFileRejected = await js(`api.store.saveDeploy({ name: 'x', upload: false, steps: [{ send: 'ls {file}' }] }).then(() => false, (e) => /파일 올리기/.test(e.message))`);
  await js(`setActivePane(__dev[0]); true`);
  await settle();
  await js(`api.store.saveDeploy({ name: 'nofile-test', upload: false, steps: [{ wait: ${JSON.stringify(promptEnd)}, send: 'echo no-file-$((7+8))' }] }).then(applyState)`);
  const boxesBefore = boxes.length;
  openAnswer = ['/this/must/not/be/used'];
  await js(`[...$$('#deploys .task')].find((n) => n.textContent.includes('nofile-test')).querySelector('.task-run').click(); true`);
  R.deployNoFile = await until(`${flat}.includes('no-file-15')`, 8000) && boxes.slice(boxesBefore).some((m) => m.includes('nofile-test') && m.includes('실행할까요'));
  openAnswer = [path.join(T.tmp, 'back')];

  // F6a. 출력 확인을 실제 셸에서: 앞 명령의 출력에 문구가 나오면 다음 단계로 넘어가고, 문구 없이 셸로 돌아오면 남은 단계를 입력하지 않는다
  await settle();
  const runExpect = async (name, steps) => {
    await js(`api.store.saveDeploy({ name: ${JSON.stringify(name)}, upload: false, steps: ${JSON.stringify(steps)} }).then(applyState)`);
    await js(`[...$$('#deploys .task')].find((n) => n.textContent.includes(${JSON.stringify(name)})).querySelector('.task-run').click(); true`);
    await until(`api.store.deployRuns(S.deploys.find((d) => d.name === ${JSON.stringify(name)}).id).then((r) => r.length === 1)`, 10000);
    const result = await js(`api.store.deployRuns(S.deploys.find((d) => d.name === ${JSON.stringify(name)}).id).then((r) => r[0]?.result)`);
    await js(`api.store.deleteDeploy(S.deploys.find((d) => d.name === ${JSON.stringify(name)}).id).then(applyState)`);
    return result;
  };
  const expectOk = await runExpect('expect-ok', [{ wait: promptEnd, send: 'echo boot-$((20+3)) ready' }, { wait: 'boot-23 ready', expect: true }, { wait: promptEnd, send: 'echo after-$((30+3))' }]);
  const afterRan = await until(`${flat}.includes('after-33')`, 5000);
  await settle();
  const expectFail = await runExpect('expect-fail', [{ wait: promptEnd, send: 'echo nope-$((1+1))' }, { wait: 'never-appears-here', expect: true }, { wait: promptEnd, send: 'echo must-not-$((40+4))' }]);
  R.deployExpectRun = expectOk === 'done' && afterRan && expectFail === 'nomatch' && !(await js(`${flat}.includes('must-not-44')`));
  if (!R.deployExpectRun) console.log('    deployExpectRun', { expectOk, afterRan, expectFail });

  // F6c. 실행 기록의 출력: 작업을 돌린 동안 터미널에 나온 출력이 암호화되어 남고, 기록 창에서 펼쳐 본다. 기록을 지우면 파일도 지워진다
  await settle();
  await js(`api.store.saveDeploy({ name: 'out-test', upload: false, steps: [{ wait: ${JSON.stringify(promptEnd)}, send: 'echo out-$((50+5)) done' }] }).then(applyState)`);
  await js(`[...$$('#deploys .task')].find((n) => n.textContent.includes('out-test')).querySelector('.task-run').click(); true`);
  const outId = await js(`S.deploys.find((d) => d.name === 'out-test').id`);
  const outSaved = await until(`api.store.deployRuns(${JSON.stringify(outId)}).then((r) => r.length === 1 && r[0].out > 0)`, 25000);
  const outRun = await js(`api.store.deployRuns(${JSON.stringify(outId)}).then((r) => r[0])`);
  const outText = outSaved ? await js(`api.store.deployRunOutput(${JSON.stringify(outRun?.rid || '')})`) : '';
  const outFile = path.join(T.userData, 'runs', `${outRun?.rid}.enc`);
  const outOnDisk = fs.existsSync(outFile) && !fs.readFileSync(outFile).includes('out-55') && (fs.statSync(outFile).mode & 0o077) === 0;
  const outBadId = await js(`api.store.deployRunOutput('../sessions').then(() => false, () => true)`);
  await js(`showRuns(S.deploys.find((d) => d.name === 'out-test')); true`);
  await until(`!!$('#logBody .run-out-btn')`, 3000);
  await js(`$('#logBody .run-out-btn').click(); true`);
  const outShown = await until(`!$('#logBody .run-out').hidden && $('#logBody .run-out').textContent.includes('out-55 done')`, 3000);
  await js(`$('#logClear').click(); true`);
  const outCleared = await until(`api.store.deployRuns(${JSON.stringify(outId)}).then((r) => r.length === 0)`, 3000) && !fs.existsSync(outFile);
  await js(`$('#logDlg').close(); true`);
  await until(`!popouts.has('logDlg')`, 2000);
  await js(`api.store.deleteDeploy(${JSON.stringify(outId)}).then(applyState)`);
  R.runOutput = outSaved && outText.includes('out-55 done') && !outText.includes('\x1b') && outOnDisk && outBadId && outShown && outCleared;
  if (!R.runOutput) console.log('    runOutput', { outSaved, outText: outText.slice(0, 200), outOnDisk, outBadId, outShown, outCleared });

  // F6b. 중단 버튼: 입력해 둔 명령을 실행하지 않고 멈춘다
  await settle();
  await js(`api.store.saveDeploy({ name: 'stop-test', upload: false, steps: [{ wait: ${JSON.stringify(promptEnd)}, send: 'echo stop-$((1+1))', hold: true }, { wait: ${JSON.stringify(promptEnd)}, send: 'echo after-stop' }] }).then(applyState)`);
  await js(`[...$$('#deploys .task')].find((n) => n.textContent.includes('stop-test')).querySelector('.task-run').click(); true`);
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
    const rows = () => [...$$('#deployStepList .step')];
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
  await js(`$('#deployForm').requestSubmit(); true`);
  await until(`!$('#deployDlg').open`, 3000);
  R.stepCopyDrag = await js(`(() => {
    const st = S.deploys.find((d) => d.name === 'copy-test').steps;
    return JSON.stringify(st.map((x) => [x.send, x.wait, !!x.masked, !!x.hasValue])) === JSON.stringify([['', 'pw:', true, true], ['', 'pw:', true, true], ['echo c', '', false, false], ['echo a', '', false, false]])
      && !JSON.stringify(S.deploys).includes('copy-secret');
  })()`);

  // 작업 복제: 우클릭 메뉴의 C. 원본 바로 아래에 생기고, 저장된 비밀값을 이어받으며, 복제본의 편집 창이 열린다
  await js(`(() => {
    const node = [...$$('#deploys .task')].find((n) => n.textContent.includes('copy-test'));
    node.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 300 }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ㅊ', code: 'KeyC', bubbles: true, cancelable: true }));
    return true;
  })()`);
  R.taskDuplicate = await until(`(() => {
    const i = S.deploys.findIndex((d) => d.name === 'copy-test');
    const c = S.deploys[i + 1];
    return !!c && c.name === 'copy-test (복사)' && c.id !== S.deploys[i].id && c.steps.length === 4 && c.steps[0].hasValue === true
      && $('#deployDlg').open && $('#deployForm').elements.name.value === 'copy-test (복사)';
  })()`, 3000);

  // 대화상자: 앱 밖의 별도 창으로 뜨고(내용 크기에 맞춤, API 없음), 닫기 버튼, Esc, 창 닫기로 닫으면 앱 화면으로 돌아온다
  const childOf = () => BrowserWindow.getAllWindows().find((w) => w !== win && !w.isDestroyed());
  const popped = await until(`(() => { const w = popouts.get('deployDlg'); return !!w && !w.closed && $('#deployDlg').ownerDocument === w.document && w.document.body.classList.contains('popout') && $('#deployDlg').classList.contains('popped') && w.outerWidth >= 780 && w.outerWidth <= 800; })()`, 3000);
  const child = childOf();
  const popState = popped ? '' : await js(`(() => { const w = popouts.get('deployDlg'); return JSON.stringify({ has: !!w, open: $('#deployDlg').open, inChild: !!w && $('#deployDlg').ownerDocument === w.document, cls: w?.document.body.className, ow: w?.outerWidth, iw: w?.innerWidth }); })()`);
  const childOk = !!child && child.getParentWindow() === null && !child.isVisible() && shown.length > 0 && await child.webContents.executeJavaScript(`typeof window.api === 'undefined'`);
  if (child) fs.writeFileSync(path.join(T.tmp, 'smoke-popout.png'), (await child.webContents.capturePage()).toPNG());
  await js(`$('#deployCancel').click(); true`);
  const xClosed = await until(`!$('#deployDlg').open && $('#deployDlg').ownerDocument === document && !popouts.has('deployDlg') && !$('#deployDlg').classList.contains('popped')`, 2000);
  await wait(300);
  const childGone = !childOf();
  await js(`(() => { openDlg($('#deployDlg')); $('#deployDlg').querySelector('input[name=name]').focus(); return true; })()`);
  await until(`popouts.get('deployDlg')?.document.body.style.opacity === ''`, 3000);
  // 단계를 더해 내용이 길어지면 창이 따라 늘어난다. 닫은 자리는 기억해 다음에 그 자리에 연다
  const h0 = await js(`popouts.get('deployDlg').outerHeight`);
  await js(`(() => { for (let i = 0; i < 4; i++) $('#deployStepAdd').click(); $('#deployDlg').querySelector('input[name=name]').focus(); return true; })()`);
  const grew = await until(`popouts.get('deployDlg').outerHeight >= ${h0} + 100`, 3000);
  const keyOk = await js(`(() => {
    const dlg = $('#deployDlg');
    const input = dlg.querySelector('input[name=name]');
    focusActive();
    const keeps = dlg.ownerDocument.activeElement === input;
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    return keeps;
  })()`) && await until(`!$('#deployDlg').open && $('#deployDlg').ownerDocument === document`, 2000);
  await wait(300);
  await js(`openDlg($('#logDlg')); true`);
  await until(`popouts.has('logDlg')`, 3000);
  childOf()?.close();
  const winClosed = await until(`!popouts.has('logDlg') && !$('#logDlg').open && $('#logDlg').ownerDocument === document`, 3000);
  const remembered = await js(`dlgPos.has('deployDlg') && dlgPos.has('logDlg')`);
  R.dialogFloat = popped && childOk && xClosed && childGone && grew && keyOk && winClosed && remembered;
  if (!R.dialogFloat) console.log('    dialogFloat', { popped, childOk, xClosed, childGone, grew, keyOk, winClosed, remembered, popState });
  await js(`api.store.deleteDeploy(S.deploys.find((d) => d.name === 'copy-test (복사)').id).then(applyState)`);

  // 출력 확인 단계: 찾을 문구가 필수이고 첫 단계로는 둘 수 없다. 보낼 내용은 저장하지 않으며, 편집 창에서는 보낼 칸이 잠긴다
  R.deployExpect = await js(`(async () => {
    const noText = await api.store.saveDeploy({ name: 'x', upload: false, steps: [{ send: 'ls' }, { expect: true }] }).then(() => false, (e) => /찾을 문구/.test(e.message));
    const first = await api.store.saveDeploy({ name: 'x', upload: false, steps: [{ wait: 'ok', expect: true }] }).then(() => false, (e) => /첫 단계/.test(e.message));
    const st = await api.store.saveDeploy({ name: 'expect-test', upload: false, steps: [{ send: 'sh restart.sh' }, { wait: '기동 완료', send: 'ignored', expect: true }] });
    applyState(st);
    const s = st.deploys.find((d) => d.name === 'expect-test').steps[1];
    editDeploy(S.deploys.find((d) => d.name === 'expect-test'));
    const row = $$('#deployStepList .step')[1];
    const ui = row.querySelector('.step-kind').value === 'expect' && row.querySelector('.step-send').disabled && row.querySelector('.step-wait').value === '기동 완료';
    const read = readSteps('#deployStepList')[1];
    $('#deployDlg').close();
    return noText && first && s.expect === true && s.send === '' && ui && read.expect === true;
  })()`);
  await until(`!popouts.has('deployDlg')`, 2000);
  await js(`api.store.deleteDeploy(S.deploys.find((d) => d.name === 'expect-test').id).then(applyState)`);

  // 작업 내보내기와 가져오기: 비밀값은 파일에 없고, 암호를 건 파일은 내용이 보이지 않으며, 가져올 때 비밀값을 입력받는다
  await js(`api.store.saveDeploy({ name: 'xfer-test', sessionId: __sid('dev-2'), upload: false, hosts: 'was-x', steps: [
    { send: 'sudo ls {host}' }, { wait: '[sudo]', send: 'xfer-secret', masked: true }, { send: 'sh restart.sh', hold: true }, { wait: 'boot ok', expect: true },
  ] }).then(applyState)`);
  const xferId = await js(`S.deploys.find((d) => d.name === 'xfer-test').id`);
  const plainFile = path.join(T.tmp, 'export-plain.json');
  const lockedFile = path.join(T.tmp, 'export-locked.json');
  // 평문: 두 번째 버튼
  saveAnswer = plainFile;
  boxAnswer = (o) => (o.buttons.includes('평문으로 저장') ? 1 : 0);
  const plainResult = await js(`api.deploy.exportTasks([${JSON.stringify(xferId)}])`);
  const plainText = fs.readFileSync(plainFile, 'utf8');
  const exportPlain = plainResult.count === 1 && plainResult.encrypted === false && plainText.includes('sudo ls {host}') && plainText.includes('"session": "dev-2"')
    && !plainText.includes('xfer-secret') && (fs.statSync(plainFile).mode & 0o077) === 0;
  // 암호: 첫 번째 버튼, 암호를 두 번 묻는다. 서로 다르면 내보내지 않는다
  saveAnswer = lockedFile;
  boxAnswer = () => 0;
  await js(`window.__x = api.deploy.exportTasks([${JSON.stringify(xferId)}]).then((r) => r, (e) => 'ERR ' + e.message); true`);
  const passTitle = await answerPrompt('pass-1234');
  await answerPrompt('pass-9999');
  const mismatch = /서로 다릅니다/.test(await js(`window.__x`)) && !fs.existsSync(lockedFile);
  await js(`window.__x = api.deploy.exportTasks([${JSON.stringify(xferId)}]); true`);
  await answerPrompt('pass-1234');
  await answerPrompt('pass-1234');
  const lockedResult = await js(`window.__x`);
  const lockedText = fs.readFileSync(lockedFile, 'utf8');
  const exportLocked = /암호/.test(passTitle) && mismatch && lockedResult.encrypted === true && !lockedText.includes('sudo ls') && !lockedText.includes('was-x') && !lockedText.includes('xfer-secret');
  // 가져오기 (암호 파일): 틀린 암호는 다시 묻고, 비밀값 단계의 값을 입력받아 저장한다. 같은 이름은 덮어쓰지 않는다
  openAnswer = [lockedFile];
  await js(`window.__x = api.deploy.importTasks(); true`);
  await answerPrompt('wrong-pass-0');
  await answerPrompt('pass-1234');
  const secretTitle = await answerPrompt('new-secret-77');
  const imported = await js(`window.__x.then((r) => { applyState(r.state); return { count: r.count, skipped: r.skipped }; })`);
  const importLocked = await js(`(() => {
    const d = S.deploys.find((x) => x.name === 'xfer-test (가져옴)');
    return !!d && d.sessionId === __sid('dev-2') && d.hosts.join() === 'was-x' && d.upload === false
      && JSON.stringify(d.steps.map((s) => [s.send, s.wait, !!s.masked, !!s.hasValue, !!s.hold, !!s.expect]))
        === JSON.stringify([['sudo ls {host}', '', false, false, false, false], ['', '[sudo]', true, true, false, false], ['sh restart.sh', '', false, false, true, false], ['', 'boot ok', false, false, false, true]])
      && !JSON.stringify(S.deploys).includes('new-secret-77') && S.deploys.filter((x) => x.name === 'xfer-test').length === 1;
  })()`) && imported.count === 1 && imported.skipped.length === 0 && secretTitle.includes('xfer-test') && secretTitle.includes('[sudo]');
  // 가져오기 (평문 파일): 비밀값을 비워 두면 "매번 묻기"로 들어온다
  openAnswer = [plainFile];
  await js(`window.__x = api.deploy.importTasks(); true`);
  await answerPrompt('');
  await js(`window.__x.then((r) => applyState(r.state))`);
  const importAsk = await js(`(() => { const d = S.deploys.find((x) => x.name === 'xfer-test (가져옴 2)'); return !!d && d.steps[1].ask === true && d.steps[1].hasValue === false; })()`);
  // 엉뚱한 파일은 거부한다
  fs.writeFileSync(path.join(T.tmp, 'not-export.json'), JSON.stringify({ hello: 1 }));
  openAnswer = [path.join(T.tmp, 'not-export.json')];
  const importBad = await js(`api.deploy.importTasks().then(() => false, (e) => /내보내기 파일이 아닙니다/.test(e.message))`);
  R.taskTransfer = exportPlain && exportLocked && importLocked && importAsk && importBad && await js(`!!document.querySelector('#btnTaskFile svg.ic')`);
  if (!R.taskTransfer) console.log('    taskTransfer', { exportPlain, exportLocked, importLocked, importAsk, importBad, imported, secretTitle });
  openAnswer = [path.join(T.tmp, 'back')];
  for (const name of ['xfer-test', 'xfer-test (가져옴)', 'xfer-test (가져옴 2)']) await js(`api.store.deleteDeploy(S.deploys.find((d) => d.name === ${JSON.stringify(name)})?.id).then(applyState)`);

  // 세션 목록: 줄마다 손잡이가 있고, 세션을 끌어 순서를 바꾸거나 폴더 안으로 넣는다 (폴더 줄의 가운데에 놓기)
  R.sessionDrag = await js(`(async () => {
    const sRow = (name) => [...$$('#tree .node.session')].find((n) => n.querySelector('.label').textContent === name);
    const fRow = (p) => [...$$('#tree .node.folder')].find((n) => n.dataset.path === p);
    // from 줄을 to 줄의 세로 위치 at(0 위 ~ 1 아래)에 끌어다 놓는다. 놓기 직전 to 줄의 표시(class)를 돌려준다
    globalThis.__drag = async (from, to, at, drop = true) => {
      const dt = new DataTransfer();
      from.dispatchEvent(new DragEvent('dragstart', { dataTransfer: dt, bubbles: true }));
      const r = to.getBoundingClientRect();
      to.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true, clientX: r.left + 30, clientY: r.top + r.height * at }));
      const marked = to.className;
      if (drop) to.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
      from.dispatchEvent(new DragEvent('dragend', { dataTransfer: dt, bubbles: true }));
      await new Promise((res) => setTimeout(res, 300));
      return marked;
    };
    globalThis.__names = (folder) => (S.order[folder] || []).map((k) => (k.startsWith('s:') ? sessionById(k.slice(2)).name : k.slice(2)));
    const devFolder = S.sessions.find((s) => s.name === 'dev-1').folder;
    const before = __names(devFolder).join();
    const grips = $$('#tree .node .tree-grip').length === $$('#tree .node').length;
    const mark1 = await __drag(sRow('dev-3'), sRow('dev-1'), 0.1);
    const saved = (await api.store.get()).order[devFolder].join() === S.order[devFolder].join();
    const reordered = __names(devFolder).join() === 'dev-3,dev-1,dev-2' && saved;
    const mark1b = await __drag(sRow('dev-3'), sRow('dev-2'), 0.9);
    const restored = __names(devFolder).join() === before;
    const from = S.sessions.find((s) => s.name === 'bastion').folder;
    const mark2 = await __drag(sRow('bastion'), fRow(devFolder), 0.5);
    const moved = S.sessions.find((s) => s.name === 'bastion').folder === devFolder && __names(devFolder).at(-1) === 'bastion';
    applyState((await api.store.moveItem('s:' + __sid('bastion'), from, null)).state);
    const back = S.sessions.find((s) => s.name === 'bastion').folder === from;
    const badFolder = await api.store.moveItem('s:' + __sid('bastion'), 'no/such/folder', null).then(() => false, (e) => /폴더를 찾을 수 없습니다/.test(e.message));
    const ok = grips && before === 'dev-1,dev-2,dev-3' && mark1.includes('drop-before') && reordered && mark1b.includes('drop-after') && restored
      && mark2.includes('drop-into') && moved && back && badFolder && !$('#tree .drop-before, #tree .drop-after, #tree .drop-into, #tree .dragging');
    return ok || JSON.stringify({ grips, before, mark1, reordered, mark1b, restored, mark2, moved, back, badFolder });
  })()`);
  if (R.sessionDrag !== true) { console.log('    sessionDrag', R.sessionDrag); R.sessionDrag = false; }
  R.folderRename = await js(`(async () => {
    const devFolder = S.sessions.find((s) => s.name === 'dev-1').folder;
    const top = devFolder.split('/')[0];
    const r = await api.store.renameFolder(top, 'renamed-top');
    applyState(r.state);
    const moved = S.sessions.find((s) => s.name === 'dev-1').folder === devFolder.replace(top, 'renamed-top') && S.folders.includes('renamed-top') && !S.folders.includes(top);
    const dup = await api.store.renameFolder('renamed-top', S.folders.find((f) => !f.includes('/') && f !== 'renamed-top')).then(() => false, (e) => /이미 있습니다/.test(e.message));
    const slash = await api.store.renameFolder('renamed-top', 'a/b').then(() => false, (e) => /쓸 수 없습니다/.test(e.message));
    const empty = await api.store.renameFolder('renamed-top', '  ').then(() => false, (e) => /이름을 입력/.test(e.message));
    applyState((await api.store.renameFolder('renamed-top', top)).state);
    const restored = S.sessions.find((s) => s.name === 'dev-1').folder === devFolder;
    // 우클릭 메뉴에 "이름 바꾸기"가 있다
    const folderRow = [...$$('#tree .node.folder')].find((n) => n.dataset.path === top);
    folderRow.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 200 }));
    const inMenu = [...document.querySelectorAll('.ctx .item')].some((n) => n.textContent.includes('이름 바꾸기'));
    closeMenu();
    return moved && dup && slash && empty && restored && inMenu;
  })()`);

  // 폴더와 세션은 한 단계 안에서 섞어 놓을 수 있다: 폴더를 세션 아래로, 폴더를 다른 폴더 안으로. 자기 하위로는 못 옮긴다. 접기 표시는 아이콘이다
  R.folderDrag = await js(`(async () => {
    const sRow = (name) => [...$$('#tree .node.session')].find((n) => n.querySelector('.label').textContent === name);
    const fRow = (p) => [...$$('#tree .node.folder')].find((n) => n.dataset.path === p);
    const before = __names('');
    const [a, b] = before.filter((n) => S.folders.includes(n));
    const lone = before.find((n) => !S.folders.includes(n));
    const inB = S.sessions.find((s) => s.folder === b).name;
    // 폴더 a 를 맨 위 단계의 세션 아래로
    const m1 = await __drag(fRow(a), sRow(lone), 0.9);
    const rows = [...$$('#tree .node')];
    const below = __names('').indexOf(a) === __names('').indexOf(lone) + 1 && rows.indexOf(fRow(a)) > rows.indexOf(sRow(lone))
      && (await api.store.get()).order[''].join() === S.order[''].join();
    // 폴더 b 를 폴더 a 안으로 (가운데에 놓기): 경로가 바뀌고 그 안의 세션이 따라간다
    const m2 = await __drag(fRow(b), fRow(a), 0.5);
    const nested = a + '/' + b;
    const inside = S.folders.includes(nested) && !S.folders.includes(b) && S.sessions.find((s) => s.name === inB).folder === nested && !!fRow(nested);
    // 자기 하위 폴더로는 옮길 수 없다 (끌어도 놓을 자리가 생기지 않는다)
    const self = await api.store.moveItem('f:' + a, nested, null).then(() => false, (e) => /하위 폴더/.test(e.message));
    const m3 = await __drag(fRow(a), fRow(nested), 0.5, false);
    const noMark = !/drop-/.test(m3) && __names('').includes(a);
    const dupName = await api.store.addFolder(b).then(applyState).then(() => api.store.moveItem('f:' + nested, '', null)).then(() => false, (e) => /이미 있습니다/.test(e.message));
    await api.store.deleteFolder(b).then(applyState);
    // 되돌리기
    applyState((await api.store.moveItem('f:' + nested, '', null)).state);
    for (const n of before) applyState((await api.store.moveItem(S.folders.includes(n) ? 'f:' + n : 's:' + __sid(n), '', null)).state);
    const restored = __names('').join() === before.join() && S.sessions.find((s) => s.name === inB).folder === b;
    // 폴더 이름이 __proto__, constructor 여도 순서가 저장되고 목록에 보인다
    applyState(await api.store.addFolder('__proto__'));
    applyState(await api.store.addFolder('constructor'));
    applyState((await api.store.moveItem('s:' + __sid(lone), '__proto__', null)).state);
    applyState((await api.store.moveItem('f:constructor', '__proto__', null)).state);
    const odd = (await api.store.get()).order;
    const oddOk = Object.hasOwn(odd, '__proto__') && odd['__proto__'].length === 2 && S.sessions.find((s) => s.name === lone).folder === '__proto__'
      && !!fRow('__proto__') && !!fRow('__proto__/constructor') && !!sRow(lone) && Object.getPrototypeOf(odd) === Object.prototype;
    applyState((await api.store.moveItem('s:' + __sid(lone), '', null)).state);
    await api.store.deleteFolder('__proto__').then(applyState);
    for (const n of before) applyState((await api.store.moveItem(S.folders.includes(n) ? 'f:' + n : 's:' + __sid(n), '', null)).state);
    const oddGone = !S.folders.some((f) => f.includes('__proto__') || f.includes('constructor')) && __names('').join() === before.join();
    const ok = !!a && !!b && !!lone && oddOk && oddGone && m1.includes('drop-after') && below && m2.includes('drop-into') && inside && self && noMark && dupName && restored
      && !!$('#tree .node.folder .caret svg.ic');
    return ok || JSON.stringify({ before, now: __names(''), oddOk, oddGone, m1, below, m2, inside, self, m3, noMark, dupName, restored, folders: S.folders });
  })()`);
  if (R.folderDrag !== true) { console.log('    folderDrag', R.folderDrag); R.folderDrag = false; }

  // SolDeck 정보 창: 버전, 구성 요소와 라이선스 표, 저작권이 보이고, GitHub 열기는 정해 둔 주소만 연다
  await js(`runCommand('about'); true`);
  const aboutOpen = await until(`$('#aboutDlg').open && $$('#aboutRows tr').length >= 6`, 3000);
  const aboutText = await js(`JSON.stringify({ ver: $('#aboutVer').textContent, rows: $$('#aboutRows tr').map((r) => [...r.children].map((c) => c.textContent)), copy: $('#aboutCopy').textContent })`).then(JSON.parse);
  const rowOf = (n) => aboutText.rows.find((r) => r[0] === n) || [];
  const fetchedBefore = fetched.length;
  await js(`$('#aboutHome').click(); true`);
  await wait(300);
  R.about = aboutOpen && aboutText.ver === `버전 ${app.getVersion()}` && rowOf('Electron')[1] === process.versions.electron && rowOf('Electron')[2] === 'MIT'
    && rowOf('Chromium')[2] === 'Electron 에 포함' && rowOf('ssh2')[2] === 'MIT' && rowOf('@xterm/xterm')[1] === '6.0.0' && !aboutText.rows.some((r) => r[0] === 'electron')
    && /^Copyright \(c\) \d{4} .+, MIT 라이선스$/.test(aboutText.copy) && externals.at(-1) === 'https://github.com/ChangSol/soldeck' && fetched.length === fetchedBefore
    && Menu.getApplicationMenu().items[0].submenu.items[0].label === 'SolDeck 정보';
  if (!R.about) console.log('    about', JSON.stringify({ aboutOpen, aboutText, externals: externals.slice(-1), fetched: fetched.length - fetchedBefore }));
  await js(`$('#aboutClose').click(); true`);
  await until(`!popouts.has('aboutDlg')`, 2000);

  // 환경 표시와 운영 보호: 세션에 정한 환경이 목록, 탭, 터미널 창에 보이고, 운영 세션은 동시 입력 켜기, 여러 줄 붙여넣기, 작업 실행 전에 확인받는다
  await js(`(async () => {
    const base = S.sessions.find((s) => s.name === 'dev-1');
    applyState(await api.store.saveSession({ ...base, id: undefined, name: 'prod-x', env: 'prod' }));
    applyState(await api.store.saveSession({ ...base, id: undefined, name: 'env-bad', env: 'root' }));
    applyState(await api.store.saveDeploy({ name: 'prod-task', upload: false, steps: [{ wait: ${JSON.stringify(promptEnd)}, send: 'echo prod-task-$((60+6))' }] }));
  })()`);
  const envSaved = await js(`S.sessions.find((s) => s.name === 'prod-x').env === 'prod' && S.sessions.find((s) => s.name === 'env-bad').env === ''`);
  const envTree = await js(`(() => {
    const row = (n) => [...$$('#tree .node.session')].find((x) => x.querySelector('.label').textContent === n);
    return row('prod-x').querySelector('.env.env-prod')?.textContent === '운영' && !row('env-bad').querySelector('.env') && !row('dev-1').querySelector('.env');
  })()`);
  await js(`openTab([__sid('prod-x')]); true`);
  const envPane = await until(`__panes('prod-x')[0]?.state === 'ready'`) && await js(`(() => {
    const p = __panes('prod-x')[0];
    return p.el.classList.contains('env-prod') && p.el.querySelector('.pane-env .env-prod')?.textContent === '운영' && !!$('#tabs .tab.active.env-prod .env-dot.env-prod');
  })()`);
  await settle();
  // 동시 입력: 취소하면 켜지지 않고, 확인하면 켜진다
  const boxesEnv = boxes.length;
  boxAnswer = () => 1;
  await js(`toggleBroadcast(); true`);
  await wait(300);
  const bcCancelled = await js(`curTab().broadcast === false`) && boxes.slice(boxesEnv).some((m) => m.includes('운영 세션이 있는 탭에서 동시 입력'));
  boxAnswer = () => 0;
  await js(`toggleBroadcast(); true`);
  const bcOn = await until(`curTab().broadcast === true`, 2000);
  await js(`toggleBroadcast(); true`);
  const bcOff = await until(`curTab().broadcast === false`, 2000);
  // 여러 줄 붙여넣기: 창이 하나여도 묻고, 취소하면 들어가지 않는다. 한 줄은 묻지 않는다
  const boxesPaste = boxes.length;
  boxAnswer = () => 1;
  await paste('echo prod-paste-1\necho prod-paste-2\n');
  await wait(600);
  const pasteBlocked = boxes.slice(boxesPaste).some((m) => m.includes('운영 세션에 2줄을 붙여넣을까요')) && !(await js(`${flat}.includes('prod-paste-1')`));
  const boxesOne = boxes.length;
  await paste('echo single-line');
  await wait(300);
  const oneLineFree = boxes.length === boxesOne;
  await js(`onInput(activePane(), '\\x15'); true`);
  // 작업 실행: 먼저 운영 확인을 받고, 취소하면 다음 확인 창도 뜨지 않고 아무것도 입력하지 않는다
  await settle();
  const boxesTask = boxes.length;
  boxAnswer = () => 1;
  await js(`[...$$('#deploys .task')].find((n) => n.textContent.includes('prod-task')).querySelector('.task-run').click(); true`);
  await wait(800);
  const taskAsked = boxes.slice(boxesTask);
  const taskBlocked = taskAsked.length === 1 && taskAsked[0].includes('운영 세션에서 작업 "prod-task"') && !(await js(`${flat}.includes('prod-task-66')`));
  boxAnswer = () => 0;
  await js(`[...$$('#deploys .task')].find((n) => n.textContent.includes('prod-task')).querySelector('.task-run').click(); true`);
  const taskRan = await until(`${flat}.includes('prod-task-66')`, 8000) && boxes.slice(boxesTask).length === 3;
  // 세션을 고쳐 환경을 바꾸면 열려 있는 창의 표시도 바뀐다. 편집 창의 선택에는 지금 값이 들어 있다
  const envEdit = await js(`(async () => {
    const s = S.sessions.find((x) => x.name === 'prod-x');
    editSession(s);
    const shown = $('#sessionForm').elements.env.value === 'prod';
    $('#sessionDlg').close();
    applyState(await api.store.saveSession({ ...s, env: 'qa' }));
    const p = __panes('prod-x')[0];
    return shown && p.el.classList.contains('env-qa') && !p.el.classList.contains('env-prod') && p.el.querySelector('.pane-env .env-qa')?.textContent === 'QA' && !!$('#tabs .tab.env-qa');
  })()`);
  await until(`!popouts.has('sessionDlg')`, 2000);
  R.envGuard = envSaved && envTree && envPane && bcCancelled && bcOn && bcOff && pasteBlocked && oneLineFree && taskBlocked && taskRan && envEdit;
  if (!R.envGuard) console.log('    envGuard', JSON.stringify({ envSaved, envTree, envPane, bcCancelled, bcOn, bcOff, pasteBlocked, oneLineFree, taskBlocked, taskRan, envEdit, taskAsked }));
  boxAnswer = () => 0;
  await js(`closeTab(S.activeTab); true`);
  await wait(300);
  for (const n of ['prod-x', 'env-bad']) await js(`api.store.deleteSession(__sid(${JSON.stringify(n)})).then(applyState)`);
  await js(`api.store.deleteDeploy(S.deploys.find((d) => d.name === 'prod-task').id).then(applyState)`);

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
    && !(await js(`$('#promptDlg').open`));

  // I. 비밀번호 + OTP (keyboard-interactive)
  await js(`openTab([__sid('otp')]); true`);
  await answerPrompt('anything');
  R.otpTitle = await answerPrompt('123456');
  R.otp = await until(`__panes('otp')[0]?.state === 'ready'`);

  // I2. 접속 후 자동 입력: 편집 창에서 비밀값을 비워 둔 채 저장해도 값이 유지되고, 접속하면 단계가 차례로 입력된다
  await js(`editSession(S.sessions.find((s) => s.name === 'auto')); true`);
  const rows = await js(`[...$$('#stepList .step')].map((r) => [r.querySelector('.step-wait').value, r.querySelector('.step-send').value, r.querySelector('.step-send').type])`);
  await js(`$('#stepAdd').click(); true`);
  fs.writeFileSync(path.join(T.tmp, 'smoke-dialog.png'), (await win.webContents.capturePage()).toPNG());
  await js(`$('#sessionForm').requestSubmit(); true`);
  // 세션의 자동 입력에는 작업 전용 종류(Enter 는 직접, 매번 묻기)가 나오지 않는다
  const kinds = await js(`[...$$('#stepList .step')].map((r) => [...r.querySelector('.step-kind').options].map((o) => o.value).join(','))`);
  R.stepDialog = JSON.stringify(rows) === JSON.stringify([['$', 'echo auto-ok', 'text'], ['$', '', 'password']])
    && kinds.every((k) => k === 'cmd,secret')
    && await until(`!$('#sessionDlg').open`, 3000)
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
  R.findSession = R.findSession && await js(`$('#treeFilter').value === '' && S.filter === ''`);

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
  R.langEnglish = await until(`$('#btnNewSession').textContent === '+ Session'`, 3000)
    && await js(`$('#treeFilter').placeholder === 'Search by name or host' && $('#taskTitle').textContent.includes('Tasks') && document.documentElement.lang === 'en'`)
    && await js(`[...S.panes.values()].every((p) => p.find.input.placeholder === 'Find in terminal' && p.find.up.title === 'Find up (Enter, Cmd+G)')`)
    && !!findMenu('Find...')
    && !!findMenu('View') && !findMenu('보기')
    && await js(`api.store.saveSession({ user: 'u' }).then(() => false, (e) => /Enter a host/.test(e.message))`)
    && require('../src/store').getLang() === 'en';
  fs.writeFileSync(path.join(T.tmp, 'smoke-en.png'), (await win.webContents.capturePage()).toPNG());
  findMenu('한국어').click();
  R.langBack = await until(`$('#btnNewSession').textContent === '+ 세션'`, 3000) && !!findMenu('보기')
    && await js(`api.store.get().then((st) => st.lang === 'ko')`);

  // K3. 업데이트 알림: 켤 때 한 번만 묻고, 새 버전이면 제목 줄에 표시한다. 끄면 사라지고, 다시 켜도 하루 안에는 다시 묻지 않는다
  const API_URL = 'https://api.github.com/repos/ChangSol/soldeck/releases/latest';
  const autoAsked = fetched.length === 1 && fetched[0] === API_URL;
  const noticeShown = await until(`!$('#btnUpdate').hidden && $('#btnUpdate').textContent === '업데이트 999.0.0'`, 3000);
  findMenu('새 버전 자동 확인 (하루 한 번)').click();
  const noticeOff = await until(`$('#btnUpdate').hidden`, 3000) && findMenu('새 버전 자동 확인 (하루 한 번)').checked === false;
  findMenu('새 버전 자동 확인 (하루 한 번)').click();
  const noticeBack = await until(`!$('#btnUpdate').hidden`, 3000) && findMenu('새 버전 자동 확인 (하루 한 번)').checked === true && fetched.length === 1;

  // K4. 업데이트 확인: 직접 누르면 다시 묻고, 새 버전이 있으면 업데이트 명령을 알려 준다. 같거나 낮으면 최신이라고 알린다
  const askedBefore = fetched.length;
  boxAnswer = (o) => Math.max(0, (o.buttons || []).indexOf('명령 복사'));
  findMenu('업데이트 확인...').click();
  await wait(500);
  R.updateCheck = askedBefore === 1 && fetched.length === 2 && fetched[1] === API_URL
    && boxes.some((m) => m.includes('새 버전 999.0.0')) && clips.at(-1).endsWith('&& npm run update');
  latestRelease = { tag_name: 'v0.0.1' };
  findMenu('업데이트 확인...').click();
  await wait(500);
  R.updateLatest = boxes.some((m) => m.includes('최신 버전입니다'));
  // 직접 확인해 최신으로 나오면 알림 표시도 사라진다
  R.updateNotice = autoAsked && noticeShown && noticeOff && noticeBack && await until(`$('#btnUpdate').hidden`, 3000);
  if (!R.updateNotice) console.log('    updateNotice', { autoAsked, noticeShown, noticeOff, noticeBack, fetched });
  // 정보 창의 "업데이트 확인" 버튼도 같은 확인을 한다 (지금은 최신이라는 답을 받는 상태)
  const fetchedAbout = fetched.length;
  await js(`runCommand('about'); true`);
  await until(`$('#aboutDlg').open`, 3000);
  await js(`$('#aboutUpdate').click(); true`);
  await wait(500);
  R.about = R.about && fetched.length === fetchedAbout + 1;
  await js(`$('#aboutClose').click(); true`);
  await until(`!popouts.has('aboutDlg')`, 2000);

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

// 대화상자를 꺼내 띄우는 창은 보이지 않게 둔다 (앱은 숨긴 채 만들고 show 로 띄운다). 보이면 포커스를 가져가 테스트 중에 다른 앱에서 치는 글자가 그 창으로 들어간다.
const shown = [];
BrowserWindow.prototype.show = function show() { shown.push('show'); };
BrowserWindow.prototype.showInactive = function showInactive() { shown.push('inactive'); };
// 앱 창 하나만 시험한다 (대화상자를 꺼내 띄우는 창도 이 이벤트로 들어온다).
let started = false;
app.on('browser-window-created', (_e, win) => {
  if (started) return;
  started = true;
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
