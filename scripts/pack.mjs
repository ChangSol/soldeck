// 앱 번들을 만들고 보안 퓨즈를 설정한다: npm run pack
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { packager } from '@electron/packager';
import { flipFuses, FuseVersion, FuseV1Options } from '@electron/fuses';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const [out] = await packager({
  dir: root,
  name: 'SolDeck',
  platform: 'darwin',
  arch: 'arm64',
  out: path.join(root, 'dist'),
  overwrite: true,
  asar: true,
  appBundleId: 'local.soldeck.app',
  // 아이콘은 assets/icon.svg 를 고친 뒤 scripts/icon.sh 로 icon.icns 를 다시 만든다.
  icon: path.join(root, 'assets', 'icon.icns'),
  // "업데이트 확인"이 업데이트 명령을 알려 줄 때 쓰도록, 이 소스 폴더의 위치를 앱 안에 적어 둔다 (이 Mac 에서 만든 앱에만 들어간다).
  afterCopy: [({ buildPath }) => fs.writeFileSync(path.join(buildPath, 'build-info.json'), JSON.stringify({ source: root }))],
  ignore: [/^\/(dist|test|scripts|docs|assets|release-notes|\.github)($|\/)/, /^\/\.(npmrc|gitignore)$/],
});

const appPath = path.join(out, 'SolDeck.app');
await flipFuses(appPath, {
  version: FuseVersion.V1,
  resetAdHocDarwinSignature: true,
  // 앱 실행 파일을 일반 Node 처럼 써서 임의 스크립트를 앱 권한(Keychain 접근 포함)으로 돌리는 경로를 막는다.
  [FuseV1Options.RunAsNode]: false,
  [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
  [FuseV1Options.EnableNodeCliInspectArguments]: false,
  // 앱 코드(app.asar)가 바뀌면 실행을 거부한다.
  [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
  [FuseV1Options.OnlyLoadAppFromAsar]: true,
});
console.log(`built: ${appPath}`);
