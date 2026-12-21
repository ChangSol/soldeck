'use strict';
// 화면 문구의 언어 (한국어가 기본, 영어 제공). 메인 프로세스(require)와 화면(script 태그) 양쪽에서 쓴다.
// 코드에는 한국어 문구를 그대로 적고 tr`...` 로 감싼다. 영어일 때는 아래 EN 에서 같은 문구를 찾아 바꾼다.
// 값이 끼는 문구는 값 자리를 {0}, {1} 로 적는다 (tr`세션 "${name}"` 의 키는 '세션 "{0}"'). EN 에 없으면 한국어 그대로 나온다.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.I18N = api;
})(globalThis, () => {
  const EN = {
  "확인":
    "OK",
  "취소":
    "Cancel",
  "처음 접속하는 서버입니다: {0}:{1}":
    "First connection to this server: {0}:{1}",
  "호스트 키 지문\n{0}\n\n지문이 맞으면 접속을 누르세요. 다음부터는 묻지 않습니다.":
    "Host key fingerprint\n{0}\n\nIf the fingerprint is correct, click Connect. You will not be asked again.",
  "접속":
    "Connect",
  "서버의 호스트 키가 바뀌었습니다: {0}:{1}":
    "The server's host key has changed: {0}:{1}",
  "저장된 지문\n{0}\n\n지금 받은 지문\n{1}\n\n서버를 재설치한 게 아니라면 중간자 공격일 수 있습니다.":
    "Saved fingerprint\n{0}\n\nFingerprint received now\n{1}\n\nUnless the server was reinstalled, this may be a man-in-the-middle attack.",
  "접속 취소":
    "Cancel Connection",
  "새 키를 신뢰하고 접속":
    "Trust New Key and Connect",
  "허용되지 않은 요청입니다":
    "Request not allowed",
  "세션 \"{0}\"을(를) 삭제할까요?":
    "Delete session \"{0}\"?",
  "저장된 비밀번호도 함께 지워집니다.":
    "Its saved password will be deleted too.",
  "삭제":
    "Delete",
  "폴더 \"{0}\"을(를) 삭제할까요?":
    "Delete folder \"{0}\"?",
  "안에 있는 세션은 삭제되지 않고 상위 폴더로 옮겨집니다.":
    "Sessions inside are not deleted; they move to the parent folder.",
  "명령 \"{0}\"을(를) 삭제할까요?":
    "Delete command \"{0}\"?",
  "작업 \"{0}\"을(를) 삭제할까요?":
    "Delete task \"{0}\"?",
  "저장된 비밀값도 함께 지워집니다.":
    "Its saved secrets will be deleted too.",
  "개인 키 파일 선택":
    "Choose Private Key File",
  "{0}개 항목":
    "{0} items",
  "서버에서 {0}을(를) 삭제할까요?":
    "Delete {0} from the server?",
  "폴더는 안의 내용까지 모두 삭제되며 되돌릴 수 없습니다.":
    "Folders are deleted with everything inside. This cannot be undone.",
  "저장할 폴더 선택":
    "Choose Folder to Save To",
  "서버에 \"{0}\"이(가) 이미 있습니다.":
    "\"{0}\" already exists on the server.",
  "덮어쓰기":
    "Overwrite",
  "건너뛰기":
    "Skip",
  "업로드할 파일 선택":
    "Choose Files to Upload",
  "작업을 찾을 수 없습니다":
    "Task not found",
  "올릴 파일 선택: {0}":
    "Choose File to Upload: {0}",
  "저장된 비밀값을 읽을 수 없습니다. 작업을 편집해 다시 입력하세요":
    "A saved secret cannot be read. Edit the task and enter it again",
  "\"{0}\" 을(를) 올리고 작업 \"{1}\"을(를) 실행할까요?":
    "Upload \"{0}\" and run task \"{1}\"?",
  "실행":
    "Run",
  "작업 \"{0}\"{1}: \"{2}\" 물음에 보낼 비밀값":
    "Task \"{0}\"{1}: secret to send for the \"{2}\" prompt",
  "작업":
    "Tasks",
  "모든 단계를 입력했습니다":
    "All steps have been entered",
  "작업: {0}":
    "Task: {0}",
  "편집":
    "Edit",
  "전체 선택":
    "Select All",
  "세션":
    "Sessions",
  "새 세션":
    "New Session",
  "세션 찾기":
    "Find Session",
  "터미널":
    "Terminal",
  "좌우 분할":
    "Split Right",
  "상하 분할":
    "Split Down",
  "분할 창 닫기":
    "Close Pane",
  "탭 닫기":
    "Close Tab",
  "이전 탭":
    "Previous Tab",
  "다음 탭":
    "Next Tab",
  "왼쪽 창으로":
    "Focus Left Pane",
  "오른쪽 창으로":
    "Focus Right Pane",
  "위쪽 창으로":
    "Focus Pane Above",
  "아래쪽 창으로":
    "Focus Pane Below",
  "화면 지우기":
    "Clear Screen",
  "동시 입력 켜기/끄기":
    "Toggle Broadcast Input",
  "찾기...":
    "Find...",
  "위로 찾기":
    "Find Up",
  "아래로 찾기":
    "Find Down",
  "터미널에서 찾기":
    "Find in terminal",
  "대소문자 구분":
    "Match case",
  "정규식":
    "Use regular expression",
  "위로 찾기 (Enter, Cmd+G)":
    "Find up (Enter, Cmd+G)",
  "아래로 찾기 (Shift+Enter, Cmd+Shift+G)":
    "Find down (Shift+Enter, Cmd+Shift+G)",
  "정규식 오류":
    "Regex error",
  "결과 없음":
    "No results",
  "빈 글자와도 맞는 식은 쓸 수 없습니다":
    "An expression that matches empty text cannot be used",
  "보기":
    "View",
  "SFTP 패널":
    "SFTP Panel",
  "글자 크게":
    "Bigger Text",
  "글자 작게":
    "Smaller Text",
  "기본 글자 크기":
    "Default Text Size",
  "윈도우":
    "Window",
  "연결된 세션이 {0}개 있습니다. 종료할까요?":
    "{0} sessions are connected. Quit?",
  "종료":
    "Quit",
  "내부 오류: {0}":
    "Internal error: {0}",
  "저장된 세션을 읽을 수 없습니다":
    "Saved sessions cannot be read",
  "{0}\n\nKeychain 접근을 거부했거나 다른 Mac에서 복사한 파일일 수 있습니다.":
    "{0}\n\nKeychain access may have been denied, or the file was copied from another Mac.",
  "기존 파일을 백업하고 새로 시작":
    "Back Up Existing File and Start Fresh",
  "연결이 거부되었습니다 (포트를 확인하세요)":
    "Connection refused (check the port)",
  "호스트를 찾을 수 없습니다":
    "Host not found",
  "호스트 이름을 확인할 수 없습니다 (DNS)":
    "Host name could not be resolved (DNS)",
  "호스트에 도달할 수 없습니다":
    "Host unreachable",
  "네트워크에 연결할 수 없습니다":
    "Network unreachable",
  "연결 시간이 초과되었습니다":
    "Connection timed out",
  "상대가 연결을 끊었습니다":
    "Connection reset by peer",
  "점프 호스트 설정이 순환합니다":
    "Jump host settings form a loop",
  "세션을 찾을 수 없습니다":
    "Session not found",
  "SSH agent 도, ~/.ssh 의 기본 키도 찾을 수 없습니다":
    "Neither an SSH agent nor a default key in ~/.ssh was found",
  "{0}: 키 파일 경로가 없습니다":
    "{0}: no key file path",
  "키 파일을 열 수 없습니다: {0} ({1})":
    "Cannot open key file: {0} ({1})",
  "{0} 키 암호(passphrase)":
    "Key passphrase for {0}",
  "취소되었습니다":
    "Cancelled",
  "키 파일을 읽을 수 없습니다: {0}":
    "Cannot read key file: {0}",
  "{0} 비밀번호":
    "Password for {0}",
  "인증에 실패했습니다":
    "Authentication failed",
  "응답 시간이 초과되었습니다":
    "Timed out waiting for a response",
  "{0}\r\n서버가 구형 알고리즘만 지원하는 것 같습니다. 세션 편집에서 \"구형 서버 호환\"을 켜면 접속할 수 있습니다":
    "{0}\r\nThe server seems to support only legacy algorithms. Turn on \"Legacy server compatibility\" in the session settings to connect",
  "연결이 닫혔습니다":
    "Connection closed",
  "자동 입력":
    "Auto input",
  "{0}단계의 비밀값이 거부된 것 같습니다 (같은 입력 요청이 다시 나왔습니다). 남은 단계를 중단했습니다. 값이 바뀌었다면 편집에서 고치세요":
    "The secret in step {0} seems to have been rejected (the same prompt appeared again). Remaining steps were stopped. If the value changed, fix it in the editor",
  "마지막 줄에 \"{0}\" 문구가":
    "the text \"{0}\" on the last line",
  "비밀값을 묻는 입력 요청(콜론으로 끝나는 줄)이":
    "a prompt asking for a secret (a line ending with a colon)",
  "셸 프롬프트($, #, %, > 로 끝나는 줄)가":
    "a shell prompt (a line ending with $, #, %, or >)",
  "출력이":
    "any output",
  "{0}단계 중단: {1} {2}초 안에 나오지 않았습니다":
    "Step {0} stopped: {1} did not appear within {2} seconds",
  "{0}단계 중단: 비밀값 입력을 취소했습니다":
    "Step {0} stopped: secret entry was cancelled",
  "{0}단계 중단: 입력하는 사이 서버의 물음이 바뀌어 비밀값을 보내지 않았습니다":
    "Step {0} stopped: the server's prompt changed while you were typing, so the secret was not sent",
  "{0}단계 중단: 저장된 비밀값을 읽을 수 없습니다":
    "Step {0} stopped: the saved secret cannot be read",
  "다음 명령을 입력해 두었습니다. 확인하고 Enter 를 누르면 실행하고 이어 갑니다 (Ctrl+C 를 누르면 중단)":
    "The next command has been typed but not run. Check it and press Enter to run it and continue (Ctrl+C stops)",
  "[점프] ":
    "[jump] ",
  "{0}{1}@{2}:{3} 연결 중...":
    "{0}Connecting to {1}@{2}:{3}...",
  "점프 실패 ({0}:{1}): {2}":
    "Jump failed ({0}:{1}): {2}",
  "직접 입력이 있어 남은 단계를 중단했습니다":
    "You typed something, so the remaining steps were stopped",
  "exec (터미널 위치 조회에 쓰는 명령 전문)\n{0}":
    "exec (full command used to look up the terminal's folder)\n{0}",
  "exec 터미널 위치 조회 -> 실패: {0}":
    "exec terminal folder lookup -> failed: {0}",
  "알 수 없음":
    "unknown",
  "exec 터미널 위치 조회 -> {0}":
    "exec terminal folder lookup -> {0}",
  "연결되지 않은 세션입니다":
    "Session is not connected",
  "자동 입력이 아직 진행 중입니다":
    "Auto input is still running",
  "subsystem sftp (SFTP 통로 열기)":
    "subsystem sftp (open SFTP channel)",
  "SFTP를 열 수 없습니다: {0}":
    "Cannot open SFTP: {0}",
  " ({0}개)":
    " ({0} items)",
  "{0} -> 실패: {1}":
    "{0} -> failed: {1}",
  "잘못된 파일 이름: {0}":
    "Invalid file name: {0}",
  "파일만 올릴 수 있습니다 (폴더는 안 됩니다)":
    "Only files can be uploaded (not folders)",
  "이 경로는 삭제할 수 없습니다":
    "This path cannot be deleted",
  "이 Mac에서 Keychain 암호화를 쓸 수 없습니다":
    "Keychain encryption is not available on this Mac",
  "저장된 세션 파일을 복호화할 수 없습니다 ({0})":
    "Cannot decrypt the saved session file ({0})",
  "자동 입력은 {0}단계까지 넣을 수 있습니다":
    "Auto input can have up to {0} steps",
  "비밀값 단계에 보낼 값을 입력하세요":
    "Enter the value to send for the secret step",
  "호스트를 입력하세요":
    "Enter a host",
  "사용자를 입력하세요":
    "Enter a user",
  "포트는 1~65535 사이여야 합니다":
    "Port must be between 1 and 65535",
  "키 파일을 지정하세요":
    "Choose a key file",
  "점프 호스트 세션을 찾을 수 없습니다":
    "Jump host session not found",
  "{0} (복사)":
    "{0} (copy)",
  "폴더 이름을 입력하세요":
    "Enter a folder name",
  "명령을 입력하세요":
    "Enter a command",
  "명령은 {0}개까지 저장할 수 있습니다":
    "Up to {0} commands can be saved",
  "반복할 서버는 {0}대까지 넣을 수 있습니다":
    "Up to {0} servers to repeat for can be added",
  "반복할 서버 이름에 쓸 수 없는 글자가 있습니다: {0}":
    "A server name to repeat for contains characters that are not allowed: {0}",
  "올릴 폴더 경로에 제어 문자가 들어 있습니다":
    "The upload folder path contains control characters",
  "입력할 단계를 하나 이상 넣으세요":
    "Add at least one step",
  "비밀값 단계에는 \"기다릴 문구\"를 적으세요 (예: [sudo]). 그 문구가 나온 물음에만 보냅니다":
    "Secret steps need \"Text to wait for\" (e.g. [sudo]). The secret is sent only to a prompt containing that text",
  "{host} 를 쓰려면 \"반복할 서버\"를 적으세요":
    "To use {host}, fill in \"Servers to repeat for\"",
  "작업은 {0}개까지 저장할 수 있습니다":
    "Up to {0} tasks can be saved",
  "파일 이름이나 경로에 제어 문자가 들어 있어 실행하지 않았습니다":
    "The file name or path contains control characters, so nothing was run",
  "파일: {0}":
    "File: {0}",
  "홈 폴더":
    "home folder",
  "올릴 곳: 접속한 서버의 {0} (같은 이름이 있으면 덮어씁니다)":
    "Upload to: {0} on the connected server (an existing file with the same name is overwritten)",
  "반복할 서버 ({0}대, 차례로): {1}":
    "Servers to repeat for ({0}, in order): {1}",
  "서버마다 터미널에 입력할 내용:":
    "Typed into the terminal for each server:",
  "터미널에 입력할 내용:":
    "Typed into the terminal:",
  "(비밀값, 그때 물어봄)":
    "(secret, asked at that time)",
  "(비밀값)":
    "(secret)",
  "   <- 입력만 하고 Enter 는 직접":
    "   <- typed only; you press Enter",
  "터미널이 접속한 서버의 셸 프롬프트에 있어야 합니다. 진행 중에 키를 누르면 남은 단계를 중단합니다.":
    "The terminal must be at the shell prompt of the connected server. Pressing a key while it runs stops the remaining steps.",
  "  (점프: {0})":
    "  (jump: {0})",
  "  (자동 입력 {0}단계)":
    "  (auto input: {0} steps)",
  "검색 결과가 없습니다.":
    "No results.",
  "세션이 없습니다. 위의 \"+ 세션\"으로 추가하거나 아래에서 ~/.ssh/config 를 가져오세요.":
    "No sessions. Add one with \"+ Session\" above, or import ~/.ssh/config below.",
  "새 탭에서 열기":
    "Open in New Tab",
  "오른쪽에 분할로 열기":
    "Open in Split to the Right",
  "아래에 분할로 열기":
    "Open in Split Below",
  "복제":
    "Duplicate",
  "전체를 한 탭에 분할로 열기 ({0}개)":
    "Open All as Splits in One Tab ({0})",
  "여기에 새 세션":
    "New Session Here",
  "하위 폴더 만들기":
    "New Subfolder",
  "폴더 삭제":
    "Delete Folder",
  "\"{0}\" 아래 새 폴더 이름":
    "Name of new folder under \"{0}\"",
  "새 폴더 이름":
    "New folder name",
  "터미널에 넣기":
    "Insert into Terminal",
  "\"+ 명령\"으로 자주 쓰는 명령을 저장하세요.":
    "Save frequently used commands with \"+ Command\".",
  "연결된 터미널이 없습니다":
    "No connected terminal",
  "SFTP 패널에서 파일을 먼저 선택하세요 ({file} 자리에 들어갑니다)":
    "Select a file in the SFTP panel first (it replaces {file})",
  "고른 파일 이름에 제어 문자가 들어 있어 명령에 넣지 않았습니다":
    "A selected file name contains control characters, so it was not inserted",
  "SFTP 패널을 열어 폴더를 정하세요 ({dir} 자리에 들어갑니다)":
    "Open the SFTP panel to choose a folder (it replaces {dir})",
  "폴더 경로에 제어 문자가 들어 있어 명령에 넣지 않았습니다":
    "The folder path contains control characters, so it was not inserted",
  "명령에 제어 문자가 들어 있어 넣지 않았습니다":
    "The command contains control characters, so it was not inserted",
  "명령 편집: {0}":
    "Edit Command: {0}",
  "새 명령":
    "New Command",
  "반복할 서버: {0}\n":
    "Repeat for: {0}\n",
  "현재 터미널에서 실행":
    "Run in Current Terminal",
  "{0}대":
    "{0} servers",
  "\"+ 작업\"으로 파일 올리기부터 명령 실행까지 한 번에 할 작업을 만드세요. (예: jar 배포)":
    "Use \"+ Task\" to create a task that uploads a file and runs commands in one go. (e.g. deploying a jar)",
  "연결된 터미널이 없습니다. 파일을 올릴 서버(베스천) 세션을 먼저 여세요":
    "No connected terminal. Open the session of the server to upload to (the bastion) first",
  "작업 편집: {0}":
    "Edit Task: {0}",
  "폴더 모두 접기":
    "Collapse All Folders",
  "폴더 모두 펴기":
    "Expand All Folders",
  "보관함":
    "Archive",
  "보관":
    "Archive",
  "보관함에서 꺼내기":
    "Restore from Archive",
  "새 작업 폴더":
    "New task folder",
  "{0}자를 복사했습니다":
    "Copied {0} characters",
  "새 작업":
    "New Task",
  "새 명령...":
    "New Command...",
  "새 작업...":
    "New Task...",
  "세션 편집: {0}":
    "Edit Session: {0}",
  "저장됨 (바꿀 때만 입력)":
    "Saved (type only to change)",
  "없음 (직접 접속)":
    "None (direct connection)",
  "기다릴 문구 (선택)":
    "Text to wait for (optional)",
  "적으면 화면 마지막 줄에 이 문구가 나올 때만 보냅니다. 비우면 알아서 때를 맞춥니다.":
    "If set, the step is sent only when this text appears on the last line of the screen. If empty, timing is chosen automatically.",
  "비밀번호처럼 숨길 값. 암호화해 저장하고, 서버가 입력을 요청할 때만 보냅니다.":
    "A value to hide, like a password. It is stored encrypted and sent only when the server asks for input.",
  "비밀값":
    "Secret",
  "비밀값을 저장하지 않습니다. 실행 중 서버가 물으면 그때 입력받아 보내고, 그 실행이 끝나면 잊습니다.":
    "The secret is not stored. When the server asks during a run, you are prompted, the value is sent, and it is forgotten when the run ends.",
  "매번 묻기":
    "Ask every time",
  "입력만 해 두고 멈춥니다. 확인한 뒤 Enter 를 누르면 실행하고 다음 단계로 이어 갑니다.":
    "The command is typed and then waits. After checking it, press Enter to run it and continue with the next step.",
  "Enter 직접":
    "Enter manually",
  "단계 삭제":
    "Remove step",
  "저장하지 않음 (실행할 때 묻습니다)":
    "Not stored (asked when run)",
  "비밀번호":
    "Password",
  "보낼 내용 (예: sudo su -)":
    "Text to send (e.g. sudo su -)",
  "자주 쓰는 명령과 작업...":
    "Commands and Tasks...",
  "자주 쓰는 명령과 작업을 이 터미널에 넣습니다":
    "Insert frequently used commands and tasks into this terminal",
  "명령":
    "Command",
  "닫기 (Cmd+W)":
    "Close (Cmd+W)",
  "동시 입력이 켜져 있습니다. {0}개 창에 {1}줄을 붙여넣을까요?":
    "Broadcast input is on. Paste {1} lines into {0} panes?",
  "줄바꿈이 들어 있어, 셸 설정에 따라 붙여넣는 즉시 모든 창에서 실행될 수 있습니다.":
    "The text contains line breaks, so depending on shell settings it may run in every pane as soon as it is pasted.",
  "붙여넣기":
    "Paste",
  "연결 중":
    "Connecting",
  "연결 끊김":
    "Disconnected",
  "\r\n\u001b[31m[연결 실패] {0}\u001b[0m":
    "\r\n\u001b[31m[Connection failed] {0}\u001b[0m",
  "\u001b[90mEnter 키를 누르면 다시 접속합니다.\u001b[0m":
    "\u001b[90mPress Enter to reconnect.\u001b[0m",
  "\r\n\u001b[33m[연결 종료]\u001b[0m \u001b[90mEnter 키를 누르면 다시 접속합니다.\u001b[0m":
    "\r\n\u001b[33m[Connection closed]\u001b[0m \u001b[90mPress Enter to reconnect.\u001b[0m",
  "동시 입력 켜짐":
    "Broadcast On",
  "동시 입력":
    "Broadcast",
  "기록: {0}":
    "Log: {0}",
  "기록":
    "Log",
  "아직 보낸 요청이 없습니다.":
    "No requests sent yet.",
  "열린 세션이 없습니다":
    "No open sessions",
  "세션이 연결되면 파일 목록이 표시됩니다.":
    "The file list appears once the session is connected.",
  "세션을 열면 그 서버의 파일을 볼 수 있습니다.":
    "Open a session to browse that server's files.",
  "불러오는 중...":
    "Loading...",
  "빈 폴더입니다.":
    "Empty folder.",
  "열기":
    "Open",
  "다운로드 ({0}개)":
    "Download ({0})",
  "다운로드":
    "Download",
  "이름 변경":
    "Rename",
  "삭제 ({0}개)":
    "Delete ({0})",
  "다운로드할 항목을 먼저 선택하세요.":
    "Select items to download first.",
  "새 이름":
    "New name",
  "이름에 / 를 쓸 수 없습니다.":
    "Names cannot contain /.",
  "업로드":
    "Upload",
  "실패: {0}":
    "Failed: {0}",
  "완료 (파일 {0}개)":
    "Done ({0} files)",
  " (이미 있는 {0}개는 건너뜀)":
    " ({0} already existing were skipped)",
  "~/.ssh/config 에서 {0}개를 가져왔습니다.{1}":
    "Imported {0} from ~/.ssh/config.{1}",
  "점프 호스트를 연결하지 못함: {0}":
    "Could not link jump hosts: {0}",
  "새 폴더":
    "New Folder",
  "+ 세션":
    "+ Session",
  "+ 폴더":
    "+ Folder",
  "이름 또는 호스트 검색":
    "Search by name or host",
  "눌러서 접거나 폅니다. 명령을 누르면 현재 터미널에 넣고, Enter 는 직접 눌러야 실행됩니다. 터미널 창의 \"명령\" 버튼으로도 쓸 수 있습니다.":
    "Click to collapse or expand. Clicking a command inserts it into the current terminal; press Enter yourself to run it. Also available from the \"Command\" button on each terminal pane.",
  "자주 쓰는 명령":
    "Commands",
  "+ 명령":
    "+ Command",
  "누르면 파일을 골라 서버에 올리고, 저장해 둔 명령을 그 터미널에 차례로 입력합니다. (예: jar 배포) 제목을 눌러 접거나 폅니다.":
    "Click a task to choose a file, upload it to the current terminal's server, and type the saved commands for each target server in order. (e.g. deploying a jar) Click the title to collapse or expand.",
  "+ 작업":
    "+ Task",
  "~/.ssh/config 의 Host 를 세션으로 가져옵니다":
    "Import the Host entries in ~/.ssh/config as sessions",
  "~/.ssh/config 가져오기":
    "Import ~/.ssh/config",
  "좌우 분할 (Cmd+D)":
    "Split to the right (Cmd+D)",
  "상하 분할 (Cmd+Shift+D)":
    "Split downward (Cmd+Shift+D)",
  "현재 탭의 모든 분할 창에 같은 입력을 보냅니다 (Cmd+Shift+I)":
    "Send the same input to every pane in the current tab (Cmd+Shift+I)",
  "SFTP 파일 브라우저 (Cmd+B)":
    "SFTP file browser (Cmd+B)",
  "왼쪽 목록에서 세션을 더블클릭하면 새 탭으로 접속합니다.":
    "Double-click a session on the left to connect in a new tab.",
  "세션이나 폴더를 우클릭하면 분할로 열 수 있습니다.":
    "Right-click a session or folder to open it as a split.",
  "상위 폴더":
    "Parent folder",
  "상위":
    "Up",
  "새로고침":
    "Refresh",
  "앱이 이 서버에 실제로 보낸 요청(SFTP 동작, 위치 조회 명령)을 봅니다":
    "Show the requests the app actually sent to this server (SFTP operations, folder lookup command)",
  "터미널에서 폴더를 옮기면(cd) 파일 목록도 그 폴더로 따라갑니다":
    "When you change folders in the terminal (cd), the file list follows",
  "터미널 따라가기":
    "Follow Terminal",
  "Finder 에서 파일이나 폴더를 여기로 끌어다 놓으면 업로드됩니다.":
    "Drop files or folders from Finder here to upload.",
  "이름":
    "Name",
  "비우면 호스트 이름을 씁니다":
    "Leave empty to use the host name",
  "폴더":
    "Folder",
  "예: 회사/dev":
    "e.g. work/dev",
  "호스트":
    "Host",
  "포트":
    "Port",
  "사용자":
    "User",
  "인증 방식":
    "Authentication",
  "키 파일":
    "Key file",
  "SSH agent / 기본 키 (~/.ssh/id_*)":
    "SSH agent / default key (~/.ssh/id_*)",
  "저장된 비밀번호 지우기":
    "Remove saved password",
  "찾기":
    "Browse",
  "키 암호 (passphrase)":
    "Key passphrase",
  "저장된 키 암호 지우기":
    "Remove saved key passphrase",
  "점프 호스트":
    "Jump host",
  "접속 후 자동 입력":
    "Auto input after connecting",
  "+ 단계":
    "+ Step",
  "접속하면 위에서부터 한 줄씩 입력하고 Enter 를 누릅니다. 비밀번호는 \"비밀값\"을 체크하세요. 서버가 입력을 요청할 때만 보내고, 거부되면 멈춥니다. 직접 키를 누르면 남은 단계는 중단됩니다.":
    "After connecting, each line is typed from the top and Enter is pressed. Check \"Secret\" for passwords: they are sent only when the server asks for input, and the steps stop if one is rejected. Pressing a key yourself stops the remaining steps.",
  "SHA-1 기반 ssh-rsa 호스트 키와 hmac-sha1 을 허용합니다. 오래된 서버에만 켜세요.":
    "Allows SHA-1 based ssh-rsa host keys and hmac-sha1. Turn on only for old servers.",
  "구형 서버 호환 (ssh-rsa, hmac-sha1 허용)":
    "Legacy server compatibility (allow ssh-rsa, hmac-sha1)",
  "세션 정보는 모두 macOS Keychain 키로 암호화해 저장합니다. 비밀번호를 비워 두면 접속할 때 묻습니다.":
    "All session data is stored encrypted with a macOS Keychain key. Leave the password empty to be asked when connecting.",
  "저장":
    "Save",
  "비우면 명령 앞부분을 씁니다":
    "Leave empty to use the start of the command",
  "예: scp {file} app@target:/data/":
    "e.g. scp {file} app@target:/data/",
  "누르면 현재 터미널에 그대로 넣고, 실행은 Enter 를 직접 눌러야 합니다.":
    "Clicking inserts it into the current terminal as is; press Enter yourself to run it.",
  "{file} 은 SFTP 패널에서 고른 파일의 경로로, {dir} 은 SFTP 패널의 현재 폴더로 바뀝니다.":
    "{file} becomes the path of the file selected in the SFTP panel, and {dir} the SFTP panel's current folder.",
  "비밀번호는 여기에 적지 마세요. 화면에 그대로 보입니다.":
    "Do not put passwords here. They are shown on screen as is.",
  "예: API 서버 배포":
    "e.g. Deploy API server",
  "파일을 올릴 폴더 (접속한 서버, 예: 베스천)":
    "Folder to upload to (on the connected server, e.g. the bastion)",
  "비우면 홈 폴더":
    "Home folder if empty",
  "반복할 서버 ({host})":
    "Servers to repeat for ({host})",
  "여기에 적은 이름마다 아래 단계를 처음부터 끝까지 한 번씩 되풀이하고, 명령의 {host} 자리에 그 이름을 넣습니다. 앱이 이 서버에 직접 접속하지는 않습니다. 서버가 한 대면 비워 두고 명령에 이름을 직접 적어도 됩니다.":
    "The steps below run from start to finish once for each name listed here, with {host} in the commands replaced by that name. The app does not connect to these servers itself. With a single server, you can leave this empty and write the name directly in the commands.",
  "예: was01, was02 (비우면 한 번만 실행)":
    "e.g. was01, was02 (leave empty to run once)",
  "터미널에 입력할 내용 (반복할 서버마다 한 번씩)":
    "Typed into the terminal (once per server to repeat for)",
  "{file} 은 올라간 파일의 경로, {name} 은 파일 이름, {host} 는 반복할 서버 이름으로 바뀝니다.":
    "{file} becomes the uploaded file's path, {name} the file name, and {host} the name of the server being repeated for.",
  "명령은 앞 명령이 끝나 셸 프롬프트($, #)가 다시 나오면 입력합니다. 프롬프트 모양이 다르면 \"기다릴 문구\"에 적으세요.":
    "Each command is typed once the previous one finishes and the shell prompt ($, #) is back. If your prompt looks different, put it in \"Text to wait for\".",
  "비밀번호는 \"비밀값\"을 체크하고 \"기다릴 문구\"에 [sudo] 처럼 그 물음에만 나오는 글자를 적으세요. 그 물음이 나올 때만 보내고, 묻지 않으면 건너뛰며, 거부되면 멈춥니다.":
    "For passwords, check \"Secret\" and put text that appears only in that prompt, like [sudo], in \"Text to wait for\". It is sent only when that prompt appears, skipped if not asked, and the steps stop if it is rejected.",
  "\"매번 묻기\"를 체크하면 비밀값을 저장하지 않고, 실행 중 그 물음이 나왔을 때 입력받습니다.":
    "With \"Ask every time\" checked, the secret is not stored; you are asked when the prompt appears during a run.",
  "\"Enter 직접\"을 체크한 명령은 입력만 해 두고, Enter 를 누르면 실행한 뒤 이어 갑니다. 운영 서버를 바꾸는 명령에 권합니다.":
    "A command with \"Enter manually\" checked is typed only; press Enter to run it and continue. Recommended for commands that change production servers.",
  "진행 중에 키를 누르면 남은 단계를 중단합니다.":
    "Pressing a key while it runs stops the remaining steps.",
  "SFTP 패널에서 한 동작을 앱이 서버에 실제로 어떤 요청으로 보냈는지 보여 줍니다. 터미널에 직접 친 명령은 기록하지 않습니다. 앱을 끄면 사라지고 파일로 저장하지 않습니다.":
    "Shows what requests the app actually sent to the server for your SFTP panel actions. Commands you type in the terminal are not logged. The log is cleared when the app quits and is never saved to a file.",
  "지우기":
    "Clear",
  "닫기":
    "Close",
  "닫기 (Esc)":
    "Close (Esc)",
  "언어":
    "Language",
  "왼쪽 사이드바 표시/숨기기 (Cmd+Shift+B)":
    "Show/hide the left sidebar (Cmd+Shift+B)",
  "SFTP 패널 표시/숨기기 (Cmd+B)":
    "Show/hide the SFTP panel (Cmd+B)",
  "왼쪽 사이드바":
    "Left Sidebar",
  "명령 관리...":
    "Manage Commands...",
  "터미널 창의 \"명령\" 버튼에서 고르면 그 터미널에 넣습니다. 실행은 Enter 를 직접 눌러야 합니다.":
    "Pick one from the \"Command\" button on a terminal pane to insert it into that terminal. Press Enter yourself to run it.",
  "{0} 건너뜀 (서버가 묻지 않음)":
    "{0} skipped (the server did not ask)",
  "{0} 입력만 함 (Enter 대기): {1}":
    "{0} typed only (waiting for Enter): {1}",
  "{0} Enter 로 실행":
    "{0} run with Enter",
  "{0} 입력: {1}":
    "{0} typed: {1}",
  "끝: 모든 단계 입력":
    "end: all steps typed",
  "끝: 중단됨":
    "end: stopped",
  "끝: 비밀값이 거부되어 중단":
    "end: stopped because a secret was rejected",
  "끝: 기다리던 문구가 나오지 않아 중단":
    "end: stopped because the expected text did not appear",
  "끝: 오류로 중단":
    "end: stopped by an error",
  "자동 입력 {0}":
    "Auto input {0}",
  "작업 \"{0}\"의 실행 기록을 지울까요?":
    "Clear the run history of task \"{0}\"?",
  "완료":
    "done",
  "비밀값 거부":
    "secret rejected",
  "시간 초과":
    "timed out",
  "오류":
    "error",
  "업로드 실패":
    "upload failed",
  "{0}/{1} 단계":
    "step {0}/{1}",
  "{0}초":
    "{0}s",
  "실행 기록: {0}":
    "Run History: {0}",
  "실행 기록":
    "Run History",
  "이 작업을 언제 실행했고 어떻게 끝났는지 보여 줍니다. 명령의 출력과 비밀값은 남기지 않습니다. 다른 설정과 같이 암호화해 저장하며, 최근 300건까지 둡니다.":
    "Shows when this task was run and how it ended. Command output and secrets are not recorded. It is stored encrypted like the other settings, keeping the latest 300 runs.",
  "아직 실행한 적이 없습니다.":
    "Not run yet.",
  "SFTP 패널에서 한 동작과, 작업이나 자동 입력이 대신 입력한 내용을 보여 줍니다. 터미널에 직접 친 명령은 기록하지 않습니다. 앱을 끄면 사라지고 파일로 저장하지 않습니다.":
    "Shows your SFTP panel actions and what tasks or auto input typed for you. Commands you type in the terminal are not logged. The log is cleared when the app quits and is never saved to a file.",
  "터미널 셸을 찾지 못했습니다":
    "the terminal shell was not found",
  "셸의 위치를 읽을 권한이 없습니다":
    "no permission to read the shell's folder",
  "서버가 조회 명령을 실행하지 못했습니다{0}":
    "the server could not run the lookup command{0}",
  "알 수 없음 ({0})":
    "unknown ({0})",
  "올릴 폴더가 서버에 없습니다: {0} (접속한 서버에 먼저 만들거나, 작업 편집에서 폴더를 고치세요)":
    "The upload folder does not exist on the server: {0} (create it on the connected server first, or fix the folder in the task editor)",
  "파일을 올리지 못했습니다 ({0}): {1}":
    "Could not upload the file ({0}): {1}",
  "현재 터미널":
    "current terminal",
  "중단":
    "Stop",
  "남은 단계를 중단합니다":
    "Stop the remaining steps",
  "남은 단계를 중단했습니다":
    "The remaining steps were stopped",
  " · Enter 를 눌러 실행":
    " · press Enter to run",
  " · 비밀값 입력 대기":
    " · waiting for a secret",
  "명령 (Enter 는 직접)":
    "Command (you press Enter)",
  "비밀값 (저장)":
    "Secret (stored)",
  "비밀값 (매번 묻기)":
    "Secret (ask every time)",
  "작업 내보내기, 가져오기":
    "Export or import tasks",
  "내보내기...":
    "Export...",
  "가져오기...":
    "Import...",
  "전체 내보내기... ({0}개)":
    "Export all... ({0})",
  "작업 {0}개를 암호를 걸어 내보냈습니다":
    "Exported {0} task(s), encrypted with your passphrase",
  "작업 {0}개를 평문으로 내보냈습니다":
    "Exported {0} task(s) as plain text",
  "작업 {0}개를 가져왔습니다":
    "Imported {0} task(s)",
  "작업 {0}개를 가져왔습니다. 가져오지 못한 작업:\n{1}":
    "Imported {0} task(s). Could not import:\n{1}",
  "내보낼 작업이 없습니다":
    "There are no tasks to export",
  "작업 {0}개를 파일로 내보냅니다":
    "Export {0} task(s) to a file",
  "저장된 비밀값은 파일에 넣지 않습니다. 가져올 때 다시 입력합니다.\n\n암호를 걸면 파일 전체를 암호화합니다. 평문으로 저장하면 명령, 서버 이름, 폴더 경로가 파일에 그대로 보입니다.":
    "Saved secrets are never written to the file; you enter them again when importing.\n\nWith a passphrase the whole file is encrypted. As plain text, the commands, server names and folder paths are readable in the file.",
  "암호를 걸어 저장":
    "Save with a passphrase",
  "평문으로 저장":
    "Save as plain text",
  "내보내기 파일에 걸 암호 ({0}자 이상)":
    "Passphrase for the export file (at least {0} characters)",
  "암호는 {0}자 이상으로 정하세요":
    "Use a passphrase of at least {0} characters",
  "암호를 한 번 더 입력하세요":
    "Enter the passphrase again",
  "두 암호가 서로 다릅니다. 내보내지 않았습니다":
    "The two passphrases differ. Nothing was exported",
  "작업 내보내기":
    "Export tasks",
  "작업 가져오기":
    "Import tasks",
  "파일이 너무 큽니다":
    "The file is too large",
  "이 파일에 건 암호":
    "Passphrase of this file",
  "작업 {0}개를 가져올까요?":
    "Import {0} task(s)?",
  "{0}단계":
    "{0} steps",
  "{0}\n\n다른 사람이 준 파일이면, 실행하기 전에 작업을 열어 명령을 확인하세요. 비밀값 단계는 이어서 값을 입력받습니다.":
    "{0}\n\nIf someone else gave you this file, open each task and check its commands before running it. You will be asked for the values of secret steps next.",
  "가져오기":
    "Import",
  "가져오기: 작업 \"{0}\" {1}단계 (\"{2}\" 물음)에 보낼 비밀값. 비워 두면 실행할 때마다 묻습니다":
    "Import: secret to send at step {1} of task \"{0}\" (prompt \"{2}\"). Leave empty to be asked on every run",
  "{0} (가져옴)":
    "{0} (imported)",
  "{0} (가져옴 {1})":
    "{0} (imported {1})",
  "SolDeck 작업 내보내기 파일이 아닙니다":
    "This is not a SolDeck task export file",
  "파일에 보이지 않는 문자나 제어 문자가 들어 있어 처리하지 않았습니다":
    "The file contains invisible or control characters, so the file was not processed",
  "파일에 작업이 없습니다":
    "The file contains no tasks",
  "파일의 작업이 너무 많습니다 ({0}개까지)":
    "The file has too many tasks (up to {0})",
  "이 파일은 다른 버전의 SolDeck 에서 만든 것이라 읽을 수 없습니다 (형식 {0})":
    "This file was made by a different version of SolDeck and cannot be read (format {0})",
  "이 파일은 암호가 걸려 있습니다":
    "This file is protected with a passphrase",
  "암호가 맞지 않거나 파일이 손상되었습니다":
    "Wrong passphrase, or the file is damaged",
  "세션: 지금 선택된 터미널\n":
    "Session: the currently selected terminal\n",
  "끌어서 순서를 바꾸거나 폴더로 옮기기":
    "Drag to reorder or move into a folder",
  "이름 바꾸기":
    "Rename",
  "폴더 \"{0}\"의 새 이름":
    "New name for folder \"{0}\"",
  "폴더를 찾을 수 없습니다":
    "Folder not found",
  "폴더 이름에 / 는 쓸 수 없습니다":
    "A folder name cannot contain /",
  "폴더를 자기 자신이나 하위 폴더 안으로 옮길 수 없습니다":
    "A folder cannot be moved into itself or one of its subfolders",
  "옮길 수 없는 항목입니다":
    "This item cannot be moved",
  "끌어서 순서를 바꾸거나 다른 폴더로 옮기기":
    "Drag to reorder or move into another folder",
  "같은 이름의 폴더가 이미 있습니다":
    "A folder with that name already exists",
  "새 버전 자동 확인 (하루 한 번)":
    "Check for new versions automatically (once a day)",
  "업데이트 {0}":
    "Update {0}",
  "새 버전이 나왔습니다. 누르면 업데이트 창을 엽니다.":
    "A new version is available. Click to open the update dialog.",
  "환경":
    "Environment",
  "지정 안 함":
    "Not set",
  "개발":
    "Dev",
  "운영":
    "Prod",
  "목록, 탭, 터미널 창에 색으로 표시합니다. 운영으로 정하면 작업 실행, 동시 입력, 여러 줄 붙여넣기 전에 한 번 더 확인받습니다.":
    "Shown as a color in the list, tabs and terminal panes. For Prod, you are asked once more before running a task, turning on broadcast input, or pasting several lines.",
  "운영 세션에 {0}줄을 붙여넣을까요?":
    "Paste {0} line(s) into a Prod session?",
  "동시 입력이 켜져 있습니다. 운영 세션 {0}개를 포함한 {1}개 창에 {2}줄을 붙여넣을까요?":
    "Broadcast input is on. Paste {2} line(s) into {1} panes, including {0} Prod session(s)?",
  "줄바꿈이 들어 있어, 셸 설정에 따라 붙여넣는 즉시 실행될 수 있습니다.":
    "The text contains line breaks, so depending on the shell it may run as soon as it is pasted.",
  "운영 세션이 있는 탭에서 동시 입력을 켤까요?":
    "Turn on broadcast input in a tab that has a Prod session?",
  "입력한 내용이 운영 세션 {0}개를 포함해 이 탭의 모든 창에 함께 들어갑니다.":
    "What you type goes to every pane in this tab, including {0} Prod session(s).",
  "동시 입력 켜기":
    "Turn On Broadcast",
  "운영 세션에서 작업 \"{0}\"을(를) 실행할까요?":
    "Run task \"{0}\" in a Prod session?",
  "세션 \"{0}\"은(는) 운영으로 표시돼 있습니다. 계속하면 입력할 내용을 한 번 더 보여 줍니다.":
    "Session \"{0}\" is marked as Prod. If you continue, the commands to be typed are shown once more.",
  "계속":
    "Continue",
  "새 폴더...":
    "New Folder...",
  "새 작업 폴더 이름":
    "Name of the new task folder",
  "여기에 새 작업":
    "New Task Here",
  "폴더 이름에 제어 문자가 들어 있습니다":
    "The folder name contains control characters",
  "작업 폴더는 {0}개까지 만들 수 있습니다":
    "You can create up to {0} task folders",
  "폴더 안에 폴더를 넣을 수 없습니다":
    "A folder cannot be placed inside another folder",
  "작업 폴더 \"{0}\"을(를) 삭제할까요?":
    "Delete task folder \"{0}\"?",
  "안에 있는 작업은 삭제되지 않고 폴더 밖으로 나옵니다.":
    "The tasks inside are not deleted; they move out of the folder.",
  "위아래로 끌어 작업 구역의 높이를 바꿉니다. 두 번 누르면 내용에 맞춥니다.":
    "Drag up or down to resize the task area. Double-click to fit the content.",
  "SolDeck 정보":
    "About SolDeck",
  "버전 {0}":
    "Version {0}",
  "macOS용 SSH 클라이언트입니다. 세션 트리, 탭과 분할 터미널, 동시 입력, SFTP, 작업 자동화를 제공합니다.":
    "An SSH client for macOS, with a session tree, tabs and split terminals, broadcast input, SFTP and task automation.",
  "구성 요소":
    "Component",
  "버전":
    "Version",
  "라이선스":
    "License",
  "Electron 에 포함":
    "Part of Electron",
  "{0} 라이선스":
    "{0} License",
  "이 앱은 위 오픈소스를 포함해 배포합니다. 각 라이선스 전문은 앱 안에 함께 들어 있습니다.":
    "This app is distributed with the open-source software above. The full text of each license is included in the app.",
  "GitHub 열기":
    "Open GitHub",
  "업데이트 확인":
    "Check for Updates",
  "출력 보기":
    "Show output",
  "출력 접기":
    "Hide output",
  "... (가운데 생략) ...":
    "... (middle omitted) ...",
  "이 실행의 출력은 남아 있지 않습니다":
    "The output of this run is no longer kept",
  "저장된 출력을 읽을 수 없습니다":
    "The saved output could not be read",
  "이 작업을 언제 실행했고 어떻게 끝났는지 보여 줍니다(최근 300건). 실행하는 동안 터미널에 나온 출력도 함께 남기며, \"출력 보기\"로 펼칩니다(최근 50건, 길면 가운데를 줄임). 비밀값은 남기지 않습니다. 모두 암호화해 저장합니다.":
    "Shows when this task ran and how it ended (latest 300). The terminal output during each run is kept too; expand it with \"Show output\" (latest 50 runs, long output is trimmed in the middle). Secrets are never kept. Everything is stored encrypted.",
  "출력 확인 (보내지 않음)":
    "Check output (sends nothing)",
  "찾을 문구 (예: 기동 완료)":
    "Text to find (e.g. started)",
  "보내지 않음 (앞 명령의 출력에서 문구를 찾습니다)":
    "Nothing is sent (looks for the text in the previous command's output)",
  " · 출력 확인 중":
    " · checking output",
  "확인 실패":
    "check failed",
  "(출력 확인: {0})":
    "(check output: {0})",
  "(출력에 \"{0}\" 가 나오는지 확인)":
    "(check that \"{0}\" appears in the output)",
  "출력 확인 단계에는 찾을 문구를 적으세요 (예: 기동 완료)":
    "Enter the text to find for a check-output step (e.g. started)",
  "출력 확인은 첫 단계로 둘 수 없습니다. 출력을 낼 명령 뒤에 두세요":
    "A check-output step cannot be first. Put it after the command that prints the output",
  "{0}단계 중단: 출력에 \"{1}\" 문구가 {2}초 안에 나오지 않았습니다":
    "Step {0} stopped: \"{1}\" did not appear in the output within {2} seconds",
  "{0}단계 중단: 명령이 끝나 셸로 돌아왔지만 출력에 \"{1}\" 문구가 없었습니다. 남은 단계를 중단했습니다":
    "Step {0} stopped: the command finished and returned to the shell, but \"{1}\" was not in the output. Remaining steps were cancelled",
  "{0} 확인: \"{1}\" 나옴":
    "{0} check: \"{1}\" appeared",
  "출력에서 \"{0}\" 확인":
    "Found \"{0}\" in the output",
  "끝: 확인할 문구가 나오지 않아 중단":
    "end: stopped because the expected text did not appear",
  "\"출력 확인\"은 아무것도 보내지 않고, 앞 명령의 출력에 \"기다릴 문구\" 칸에 적은 글자가 나오면 다음으로 넘어갑니다. 글자 없이 명령이 끝나 셸로 돌아오면 남은 단계를 중단합니다. (예: 재기동 스크립트 뒤에 두고 \"기동 완료\")":
    "\"Check output\" sends nothing; it moves on when the text in the \"Wait for\" box appears in the previous command's output. If the command finishes and returns to the shell without it, the remaining steps are cancelled. (e.g. put it after a restart script with \"started\")",
  "명령은 그대로 입력하고 Enter 를 누릅니다. 비밀값은 암호화해 저장하고 서버가 물을 때만 보냅니다.":
    "A command is typed as is, followed by Enter. A secret is stored encrypted and sent only when the server asks.",
  "보낼 내용":
    "Text to send",
  "기다릴 문구":
    "Text to wait for",
  "종류":
    "Type",
  "도움말":
    "Help",
  "누르면 지금 고른 줄의 보낼 내용에 넣습니다":
    "Click to insert into the text to send of the selected row",
  "비밀번호는 종류를 \"비밀값\"으로 고르고 \"기다릴 문구\"에 [sudo] 처럼 그 물음에만 나오는 글자를 적으세요. 그 물음이 나올 때만 보내고, 묻지 않으면 건너뛰며, 거부되면 멈춥니다.":
    "For passwords, choose the type \"Secret\" and put text that appears only in that prompt, like [sudo], in \"Text to wait for\". It is sent only when that prompt appears, skipped if not asked, and the steps stop if it is rejected.",
  "\"비밀값 (매번 묻기)\"는 값을 저장하지 않고, 실행 중 그 물음이 나왔을 때 입력받습니다.":
    "\"Secret (ask every time)\" does not store the value; you are asked when the prompt appears during a run.",
  "\"명령 (Enter 는 직접)\"은 입력만 해 두고, Enter 를 누르면 실행한 뒤 이어 갑니다. 운영 서버를 바꾸는 명령에 권합니다.":
    "\"Command (you press Enter)\" is typed only; press Enter to run it and continue. Recommended for commands that change production servers.",
  "줄 왼쪽의 손잡이를 끌어 순서를 바꾸고, 오른쪽 버튼으로 복사하거나 지웁니다.":
    "Drag the handle on the left of a row to reorder; use the buttons on the right to duplicate or remove.",
  "접속하면 위에서부터 한 줄씩 입력하고 Enter 를 누릅니다. 비밀번호는 종류를 \"비밀값\"으로 고르세요. 서버가 입력을 요청할 때만 보내고, 거부되면 멈춥니다. 줄 왼쪽의 손잡이를 끌어 순서를 바꿀 수 있습니다. 직접 키를 누르면 남은 단계는 중단됩니다.":
    "After connecting, each line is typed from the top and Enter is pressed. Choose the type \"Secret\" for passwords: they are sent only when the server asks for input, and the steps stop if one is rejected. Drag the handle on the left of a row to reorder. Pressing a key yourself stops the remaining steps.",
  "끌어서 순서 바꾸기":
    "Drag to reorder",
  "단계 복사":
    "Duplicate step",
  "내 Mac 의 파일 올리기":
    "Upload a file from my Mac",
  "켜면 작업을 누를 때 파일을 골라 접속한 서버에 먼저 올립니다. 끄면 파일 없이 명령만 차례로 입력합니다.":
    "When on, clicking the task lets you choose a file and uploads it to the connected server first. When off, only the commands are typed, with no file.",
  "{file}, {name} 을 쓰려면 \"내 Mac 의 파일 올리기\"를 켜세요":
    "To use {file} or {name}, turn on \"Upload a file from my Mac\"",
  "작업 \"{0}\"을(를) 실행할까요?":
    "Run task \"{0}\"?",
  "업데이트 확인...":
    "Check for Updates...",
  "릴리스 정보를 읽을 수 없습니다":
    "Could not read the release information",
  "업데이트를 확인하지 못했습니다":
    "Could not check for updates",
  "최신 버전입니다 ({0})":
    "You are up to date ({0})",
  "새 버전 {0} 이 있습니다 (지금 {1})":
    "Version {0} is available (you have {1})",
  "\"지금 업데이트\"를 누르면 SolDeck 을 종료하고, 터미널 창에서 최신 소스 받기, 빌드, 설치를 한 뒤 다시 엽니다.\n\n직접 하려면 SolDeck 을 종료하고 터미널에서 아래 명령을 실행합니다.\n{0}":
    "\"Update Now\" quits SolDeck, then pulls the latest source, builds, and installs in a Terminal window, and reopens the app.\n\nTo do it yourself, quit SolDeck and run this command in a terminal.\n{0}",
  "지금 업데이트":
    "Update Now",
  "연결된 세션 {0}개가 끊깁니다. 업데이트를 시작할까요?":
    "{0} connected sessions will be closed. Start the update?",
  "업데이트를 시작하지 못했습니다":
    "Could not start the update",
  "명령 복사":
    "Copy Command",
  "릴리스 페이지 열기":
    "Open Release Page",
  "실행할 세션":
    "Session to run in",
  "지정하면 실행할 때마다 이 세션을 새 탭으로 열고 그 터미널에서 실행합니다. 지정하지 않으면 지금 선택된 터미널에서 실행합니다.":
    "If set, every run opens this session in a new tab and runs there. If not set, the task runs in the currently selected terminal.",
  "지정 안 함 (지금 선택된 터미널에서 실행)":
    "Not set (run in the currently selected terminal)",
  "작업에 지정한 세션을 찾을 수 없습니다":
    "The session set for this task was not found",
  "\"접속 후 자동 입력\"이 있는 세션은 작업에 지정할 수 없습니다. 터미널이 다른 서버로 넘어가면 파일과 명령이 어긋납니다":
    "A session with \"Auto input after connecting\" cannot be set for a task. If the terminal moves to another server, the file and the commands end up on different servers",
  "세션: {0}\n":
    "Session: {0}\n",
  };

  const LANGS = { ko: '한국어', en: 'English' };
  let lang = 'ko';
  const lookup = (key) => (lang === 'en' && Object.hasOwn(EN, key) ? EN[key] : key);

  // tr`문구 ${값}` 또는 tr('문구')
  function tr(strings, ...args) {
    if (typeof strings === 'string') return lookup(strings);
    let key = strings[0];
    for (let i = 1; i < strings.length; i++) key += `{${i - 1}}${strings[i]}`;
    return lookup(key).replace(/\{(\d+)\}/g, (m, n) => (n < args.length ? String(args[n]) : m));
  }

  return {
    tr,
    LANGS,
    getLang: () => lang,
    setLang(next) { lang = Object.hasOwn(LANGS, next) ? next : 'ko'; },
    has: (key) => Object.hasOwn(EN, key),
  };
});
