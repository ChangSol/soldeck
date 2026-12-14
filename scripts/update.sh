#!/bin/sh
# 최신 소스를 받아 다시 빌드하고 /Applications/SolDeck.app 을 바꾼다: npm run update
# 자동 업데이트(Electron autoUpdater)는 Developer ID 서명이 있어야 해서 쓰지 않는다. 앱은 어디에도 버전을 물어보지 않는다.
set -e
root=$(cd "$(dirname "$0")/.." && pwd)
app="/Applications/SolDeck.app"
built="$root/dist/SolDeck-darwin-arm64/SolDeck.app"
cd "$root"

# --force: 이미 최신이어도 다시 빌드. --wait: 앱이 종료되기를 기다림. --open: 끝나면 앱을 다시 엶 (앱의 "지금 업데이트"가 둘을 쓴다)
force=; wait_quit=; open_after=
for arg in "$@"; do
  case "$arg" in
    --force) force=1 ;;
    --wait) wait_quit=1 ;;
    --open) open_after=1 ;;
  esac
done
running() { pgrep -f "$app/Contents/MacOS/SolDeck" >/dev/null 2>&1; }
# 앱에서 시작한 업데이트가 잘 끝나면 이 터미널 창을 닫는다. 실패했을 때는 이유를 볼 수 있게 그대로 둔다.
# 이 스크립트가 끝난 뒤에 닫아야 "실행 중인 프로세스를 종료할까요"를 묻지 않으므로, 터미널에서 떼어 낸 프로세스가 1초 뒤에 닫는다.
close_window() {
  tty_name=$(tty 2>/dev/null) || return 0
  case "$tty_name" in /dev/ttys*) ;; *) return 0 ;; esac
  /usr/bin/perl -MPOSIX -e 'POSIX::setsid(); exec @ARGV' /bin/sh -c "sleep 1; /usr/bin/osascript -e 'tell application \"Terminal\"' -e 'repeat with w in windows' -e 'try' -e 'if tty of selected tab of w is \"$tty_name\" then close w' -e 'end try' -e 'end repeat' -e 'end tell'" >/dev/null 2>&1 &
}
# 중간에 실패하면, 앱에서 시작한 업데이트는 원래 있던 앱을 다시 열어 준다.
trap 'code=$?; if [ "$code" -ne 0 ] && [ -n "$open_after" ] && [ -d "$app" ]; then echo "업데이트하지 못했습니다. 기존 앱을 다시 엽니다."; open "$app"; fi' EXIT

if running && [ -n "$wait_quit" ]; then
  echo "SolDeck 이 종료되기를 기다립니다..."
  n=0
  while running && [ "$n" -lt 30 ]; do sleep 1; n=$((n + 1)); done
fi
if running; then
  echo "SolDeck 이 실행 중입니다. 종료한 뒤 다시 실행하세요. (열린 세션이 끊기지 않게 여기서 멈춥니다)"
  open_after=
  exit 1
fi
if [ -n "$(git status --porcelain)" ]; then
  echo "커밋하지 않은 변경이 있어 멈춥니다. 변경을 커밋하거나 되돌린 뒤 다시 실행하세요."
  git status --short
  exit 1
fi

before=$(git rev-parse HEAD)
echo "1/4 최신 소스 받기"
git pull --ff-only
after=$(git rev-parse HEAD)
# 받은 것이 없어도, 설치된 앱의 버전이 소스와 다르면 빌드한다 (소스만 먼저 받아 둔 경우).
want=$(node -p "require('./package.json').version")
have=$(defaults read "$app/Contents/Info.plist" CFBundleShortVersionString 2>/dev/null || echo "없음")
if [ "$before" = "$after" ] && [ "$want" = "$have" ] && [ -z "$force" ]; then
  echo "이미 최신입니다 ($have). 그래도 다시 빌드하려면: npm run update -- --force"
  if [ -n "$open_after" ]; then open "$app"; close_window; fi
  exit 0
fi
echo "설치된 버전: $have -> 설치할 버전: $want"

echo "2/4 패키지 설치"
npm install
node node_modules/electron/install.js

echo "3/4 앱 빌드"
npm run pack
codesign --verify --deep "$built"

echo "4/4 응용 프로그램 폴더의 앱 교체"
if [ -d "$app" ]; then
  # 지우지 않고 휴지통으로 옮긴다.
  mv "$app" "$HOME/.Trash/SolDeck-$(date +%Y%m%d-%H%M%S).app"
fi
cp -R "$built" /Applications/

echo "완료: $(git describe --tags --always) 를 설치했습니다."
echo "다시 빌드한 앱이라 첫 실행 때 Keychain 접근을 묻습니다. \"항상 허용\"을 누르면 저장된 세션이 그대로 열립니다."
if [ -n "$open_after" ]; then
  open "$app"
  echo "SolDeck 을 다시 열었습니다. 이 창은 곧 닫힙니다."
  close_window
fi
