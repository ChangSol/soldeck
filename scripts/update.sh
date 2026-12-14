#!/bin/sh
# 최신 소스를 받아 다시 빌드하고 /Applications/SolDeck.app 을 바꾼다: npm run update
# 자동 업데이트(Electron autoUpdater)는 Developer ID 서명이 있어야 해서 쓰지 않는다. 앱은 어디에도 버전을 물어보지 않는다.
set -e
root=$(cd "$(dirname "$0")/.." && pwd)
app="/Applications/SolDeck.app"
built="$root/dist/SolDeck-darwin-arm64/SolDeck.app"
cd "$root"

if pgrep -f "$app/Contents/MacOS/SolDeck" >/dev/null 2>&1; then
  echo "SolDeck 이 실행 중입니다. 종료한 뒤 다시 실행하세요. (열린 세션이 끊기지 않게 여기서 멈춥니다)"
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
if [ "$before" = "$after" ] && [ "$want" = "$have" ] && [ "$1" != "--force" ]; then
  echo "이미 최신입니다 ($have). 그래도 다시 빌드하려면: npm run update -- --force"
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
