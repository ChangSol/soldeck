'use strict';
const fs = require('fs');
const path = require('path');

// "SolDeck 정보" 창에 보여 줄 내용. Electron 에 의존하지 않는다.
// 함께 배포하는 오픈소스는 손으로 적지 않고, package.json 의 dependencies 에서 시작해 실제로 묶이는 패키지를 따라가며 읽는다
// (버전과 라이선스가 설치된 것과 어긋나지 않게). 개발용(devDependencies)과 선택(optional) 패키지는 앱에 넣지 않으므로 따라가지 않는다.
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

function licenseOf(pkg) {
  if (typeof pkg.license === 'string' && pkg.license) return pkg.license;
  if (pkg.license && typeof pkg.license.type === 'string') return pkg.license.type;
  if (Array.isArray(pkg.licenses)) return pkg.licenses.map((l) => (typeof l === 'string' ? l : l?.type)).filter(Boolean).join(', ');
  return '';
}

// -> [{ name, version, license }] (이름순)
function bundled(root) {
  const seen = new Map();
  const queue = Object.keys(readJson(path.join(root, 'package.json')).dependencies || {});
  while (queue.length) {
    const name = queue.shift();
    // 패키지 이름이 그대로 경로가 되므로, npm 이름 모양(@범위/이름)이 아닌 것은 읽지 않는다.
    if (seen.has(name) || !/^(@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*$/i.test(name)) continue;
    let pkg;
    try {
      pkg = readJson(path.join(root, 'node_modules', ...name.split('/'), 'package.json'));
    } catch {
      continue; // 설치하지 않은 패키지 (선택 패키지 등)
    }
    seen.set(name, { name, version: String(pkg.version || ''), license: licenseOf(pkg) });
    queue.push(...Object.keys(pkg.dependencies || {}));
  }
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
}

// LICENSE 파일의 저작권 줄 ("Copyright (c) 2026 ...")
function copyright(root) {
  try {
    return fs.readFileSync(path.join(root, 'LICENSE'), 'utf8').split('\n').map((l) => l.trim()).find((l) => /^Copyright/i.test(l)) || '';
  } catch {
    return '';
  }
}

// versions: process.versions (electron, chrome, node)
function info(root, appVersion, versions, home) {
  const pkg = readJson(path.join(root, 'package.json'));
  return {
    version: String(appVersion),
    license: licenseOf(pkg),
    copyright: copyright(root),
    home,
    // Chromium 과 Node.js 는 Electron 안에 들어 있다 (라이선스 고지는 Electron 배포본의 LICENSES.chromium.html).
    runtime: [
      { name: 'Electron', version: String(versions.electron || ''), license: 'MIT' },
      { name: 'Chromium', version: String(versions.chrome || ''), license: '' },
      { name: 'Node.js', version: String(versions.node || ''), license: '' },
    ],
    packages: bundled(root),
  };
}

module.exports = { info, bundled, licenseOf };
