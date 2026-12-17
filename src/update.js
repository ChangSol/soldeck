'use strict';

// 업데이트 확인: 사용자가 메뉴에서 눌렀을 때만 GitHub 의 최신 릴리스 번호를 물어본다. 내려받거나 설치하지는 않는다.
const REPO = 'ChangSol/soldeck';
const API = `https://api.github.com/repos/${REPO}/releases/latest`;
const HOME = `https://github.com/${REPO}`;
const PAGE = `${HOME}/releases`;

const parse = (v) => {
  const m = /^v?(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/.exec(String(v ?? '').trim());
  return m ? m.slice(1).map(Number) : null;
};

function isNewer(latest, current) {
  const a = parse(latest);
  const b = parse(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

// 응답은 그대로 믿지 않는다: 버전은 숫자 형식만, 주소는 이 저장소의 릴리스 주소만 받는다. -> { version, url } | null
function parseRelease(json) {
  const v = parse(json?.tag_name);
  if (!v) return null;
  const url = typeof json.html_url === 'string' && json.html_url.startsWith(`${PAGE}/`) ? json.html_url : PAGE;
  return { version: v.join('.'), url };
}

module.exports = { API, HOME, PAGE, isNewer, parseRelease };
