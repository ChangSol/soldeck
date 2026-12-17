'use strict';
// ~/.ssh/config 파서 검증. 가짜 HOME 을 만들어 실제 설정은 건드리지 않는다.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'soldeck-cfg-'));
process.env.HOME = home;
fs.mkdirSync(path.join(home, '.ssh/config.d'), { recursive: true });
fs.writeFileSync(path.join(home, '.ssh/config'), `
# comment
Include config.d/*.conf
Include /nonexistent/file

Host bastion
  HostName 10.0.0.1
  User ops
  Port 2222
  IdentityFile ~/.ssh/bastion_key

Host web1 web2
  HostName=10.0.1.%h
  ProxyJump bastion

Host db-*
  User dbadmin

Host db-main
  HostName "10.0.2.5"
  ProxyJump ops@10.0.0.9:22

Host nojump
  ProxyJump none

Match host special
  User matched

Host *
  User fallback
  IdentityFile ~/.ssh/id_default
`);
fs.writeFileSync(path.join(home, '.ssh/config.d/extra.conf'), 'Host included\n  HostName inc.example.com\n  User inc\n');
fs.writeFileSync(path.join(home, '.ssh/config.d/skip.txt'), 'Host shouldnotappear\n');

const hosts = require('../src/sshconfig').parse();
const by = Object.fromEntries(hosts.map((h) => [h.name, h]));
try {
  assert.deepStrictEqual(hosts.map((h) => h.name), ['included', 'bastion', 'web1', 'web2', 'db-main', 'nojump']);
  assert.deepStrictEqual(by.bastion, { name: 'bastion', host: '10.0.0.1', port: 2222, user: 'ops', auth: 'key', keyPath: '~/.ssh/bastion_key', proxyJump: '' });
  assert.strictEqual(by.web1.proxyJump, 'bastion');
  assert.strictEqual(by.web1.user, 'fallback', 'Host * 의 User 가 기본값으로 적용');
  assert.strictEqual(by.web1.keyPath, '~/.ssh/id_default');
  assert.strictEqual(by['db-main'].user, 'dbadmin', '와일드카드 블록(db-*) 값이 Host * 보다 우선');
  assert.strictEqual(by['db-main'].host, '10.0.2.5');
  assert.strictEqual(by['db-main'].proxyJump, 'ops@10.0.0.9:22');
  assert.strictEqual(by.nojump.proxyJump, '');
  assert.strictEqual(by.included.host, 'inc.example.com');
  assert.strictEqual(by.included.user, 'inc');
  // 업데이트 확인: 버전 비교와, GitHub 응답에서 버전과 주소만 골라 받기
  const update = require('../src/update');
  assert.strictEqual(update.isNewer('v1.2.0', '1.1.9'), true);
  assert.strictEqual(update.isNewer('1.1.0', '1.1.0'), false);
  assert.strictEqual(update.isNewer('1.10.0', '1.9.0'), true);
  assert.strictEqual(update.isNewer('latest', '1.0.0'), false);
  assert.deepStrictEqual(update.parseRelease({ tag_name: 'v1.2.3', html_url: 'https://github.com/ChangSol/soldeck/releases/tag/v1.2.3' }),
    { version: '1.2.3', url: 'https://github.com/ChangSol/soldeck/releases/tag/v1.2.3' });
  assert.strictEqual(update.parseRelease({ tag_name: 'v1.2.3', html_url: 'https://evil.example/x' }).url, update.PAGE);
  assert.strictEqual(update.parseRelease({ tag_name: '1.2.3; rm -rf ~' }), null);
  // 작업 내보내기 파일: 비밀값은 어떤 형식으로도 들어가지 않고, 암호를 건 파일은 그 암호로만 열린다
  const transfer = require('../src/transfer');
  const tasks = [{
    name: 'deploy api', session: 'bastion', upload: true, remoteDir: '/home/app', hosts: ['was01', 'app@was02'],
    steps: [
      { kind: 'cmd', send: 'sudo scp {file} {host}:/app/', wait: '' },
      { kind: 'secret', send: 'MUST-NOT-LEAK', wait: '[sudo]', enc: 'ZW5jcnlwdGVk', value: 'MUST-NOT-LEAK' },
      { kind: 'ask', send: 'MUST-NOT-LEAK', wait: 'password:' },
      { kind: 'hold', send: 'sh restart.sh', wait: '' },
      { kind: 'expect', send: 'MUST-NOT-LEAK', wait: '기동 완료' },
    ],
    secret: { password: 'MUST-NOT-LEAK' },
  }];
  const plain = transfer.pack(tasks, null);
  assert(!plain.includes('MUST-NOT-LEAK') && !plain.includes('ZW5jcnlwdGVk') && plain.includes('sudo scp {file} {host}:/app/'));
  assert.strictEqual(transfer.isEncrypted(plain), false);
  const back = transfer.unpack(plain, null);
  assert.deepStrictEqual(back[0].steps.map((st) => [st.kind, st.send, st.wait]),
    [['cmd', 'sudo scp {file} {host}:/app/', ''], ['secret', '', '[sudo]'], ['ask', '', 'password:'], ['hold', 'sh restart.sh', ''], ['expect', '', '기동 완료']]);
  assert.deepStrictEqual([back[0].name, back[0].session, back[0].upload, back[0].remoteDir, back[0].hosts], ['deploy api', 'bastion', true, '/home/app', ['was01', 'app@was02']]);
  assert.deepStrictEqual(Object.keys(back[0]).sort(), ['hosts', 'name', 'remoteDir', 'session', 'steps', 'upload']);
  const locked = transfer.pack(tasks, 'correct horse');
  assert(transfer.isEncrypted(locked) && !locked.includes('sudo scp') && !locked.includes('was01') && !locked.includes('MUST-NOT-LEAK'));
  assert.notStrictEqual(transfer.pack(tasks, 'correct horse'), locked, 'salt and iv must differ every time');
  assert.deepStrictEqual(transfer.unpack(locked, 'correct horse'), back);
  assert.throws(() => transfer.unpack(locked, 'wrong horse!'), (e) => e.code === 'PASSPHRASE' && /암호가 맞지 않거나/.test(e.message));
  assert.throws(() => transfer.unpack(locked, null), (e) => e.code === 'PASSPHRASE');
  const tampered = JSON.parse(locked);
  tampered.data = Buffer.from(Buffer.from(tampered.data, 'base64').map((b, i) => (i === 3 ? b ^ 1 : b))).toString('base64');
  assert.throws(() => transfer.unpack(JSON.stringify(tampered), 'correct horse'), (e) => e.code === 'PASSPHRASE');
  assert.throws(() => transfer.pack(tasks, 'short'), /8자 이상/);
  for (const bad of ['not json', '{}', JSON.stringify({ soldeck: 'soldeck-tasks', version: 99, tasks }), JSON.stringify({ soldeck: 'soldeck-tasks', version: 1, tasks: [] }),
    JSON.stringify({ soldeck: 'soldeck-tasks', version: 1, tasks: [{ name: 'x', steps: [{ kind: 'shell', send: 'rm' }] }] }),
    JSON.stringify({ soldeck: 'soldeck-tasks', version: 1, tasks: [{ name: 'x', steps: Array(21).fill({ kind: 'cmd', send: 'ls', wait: '' }) }] })]) {
    assert.throws(() => transfer.unpack(bad, null), (e) => e.code === 'FORMAT', bad.slice(0, 60));
  }
  // SolDeck 정보: 함께 배포하는 패키지를 설치된 것에서 읽는다 (개발용은 빼고, 라이선스 표기 방식이 달라도 읽는다)
  const about = require('../src/about');
  const appRoot = path.join(__dirname, '..');
  const packs = about.bundled(appRoot);
  const pack = (n) => packs.find((p) => p.name === n);
  assert(pack('ssh2')?.license === 'MIT' && pack('@xterm/xterm')?.license === 'MIT' && pack('tweetnacl')?.license === 'Unlicense' && pack('bcrypt-pbkdf')?.license === 'BSD-3-Clause', JSON.stringify(packs));
  assert(!pack('electron') && !pack('@electron/packager') && packs.every((p) => /^\d+\.\d+/.test(p.version)), JSON.stringify(packs));
  assert.strictEqual(about.licenseOf({ license: { type: 'ISC' } }), 'ISC');
  assert.strictEqual(about.licenseOf({}), '');
  // 의존성 이름이 경로를 벗어나는 모양이면 읽지 않는다
  const fakeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'soldeck-about-'));
  fs.writeFileSync(path.join(fakeRoot, 'package.json'), JSON.stringify({ dependencies: { '../../etc': '1.0.0', 'ok-pkg': '1.0.0' } }));
  fs.mkdirSync(path.join(fakeRoot, 'node_modules', 'ok-pkg'), { recursive: true });
  fs.writeFileSync(path.join(fakeRoot, 'node_modules', 'ok-pkg', 'package.json'), JSON.stringify({ version: '1.0.0', license: 'MIT', dependencies: { '..': '1.0.0' } }));
  assert.deepStrictEqual(about.bundled(fakeRoot), [{ name: 'ok-pkg', version: '1.0.0', license: 'MIT' }]);
  fs.rmSync(fakeRoot, { recursive: true, force: true });
  const aboutInfo = about.info(appRoot, '9.9.9', { electron: '1.2.3', chrome: '4.5.6', node: '7.8.9' }, 'https://example.test/home');
  assert(aboutInfo.version === '9.9.9' && aboutInfo.license === 'MIT' && /^Copyright \(c\) \d{4} /.test(aboutInfo.copyright) && aboutInfo.home === 'https://example.test/home');
  assert.deepStrictEqual(aboutInfo.runtime.map((r) => [r.name, r.version]), [['Electron', '1.2.3'], ['Chromium', '4.5.6'], ['Node.js', '7.8.9']]);

  // 실행 기록의 출력: 색과 커서 제어를 빼고, 덮어쓴 줄(진행률)은 마지막 모습만 남기고, 이번에 쓴 비밀값은 가린다
  const deployLib = require('../src/deploy');
  assert.strictEqual(deployLib.cleanOutput('\x1b[32mok\x1b[0m\r\napp.jar  40%\rapp.jar 100%\r\nabx\b\bc\r\n\x1b]0;title\x07$ '), 'ok\napp.jar 100%\nac\n$ ');
  assert.strictEqual(deployLib.cleanOutput('a\tb\x00\x07c\r'), 'a\tbc');
  assert.strictEqual(deployLib.scrub('echo hunter22; echo hunter2; ab', ['hunter2', 'hunter22', 'ab', null]), 'echo (비밀값); echo (비밀값); ab');

  // 숨은 문자로 확인 창과 다른 명령을 넣지 못한다 (줄 지우기, 이스케이프, 글자 방향 뒤집기, 폭 없는 문자)
  for (const bad of ['echo safe\u0015rm -rf ~', 'ls \u001b[2K', 'cat \u202Egpj.exe', 'ls\u200b -la']) {
    const file = JSON.stringify({ soldeck: 'soldeck-tasks', version: 1, tasks: [{ name: 'x', steps: [{ kind: 'cmd', send: bad, wait: '' }] }] });
    assert.throws(() => transfer.unpack(file, null), (e) => e.code === 'FORMAT' && /보이지 않는 문자/.test(e.message), JSON.stringify(bad));
  }
  assert.throws(() => transfer.unpack(JSON.stringify({ soldeck: 'soldeck-tasks', version: 1, tasks: [{ name: 'a\nb', steps: [{ kind: 'cmd', send: 'ls', wait: '' }] }] }), null), (e) => e.code === 'FORMAT');
  console.log('config-test ALL OK');
} finally {
  fs.rmSync(home, { recursive: true, force: true });
}
