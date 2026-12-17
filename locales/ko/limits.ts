// Korean: 0.9 - the attack round: limits on uploads, sign-ins and archives, and the export that skips a file it cannot read
export const limits: Record<string, string> = {
  "a NUL character is not text": "NUL 문자는 텍스트가 아니에요",
  "too many failed sign-ins for this account": "이 계정의 로그인 실패가 너무 많아요",
  "a piece of this import is already on its way": "이 가져오기의 조각이 이미 전송 중이에요",
  "could not read the piece": "조각을 읽지 못했어요",
  "this server is short of disk space: no file is taken until some is freed": "이 서버의 디스크 공간이 부족해요. 공간이 생길 때까지 파일을 받지 않아요",
  "you have uploaded the {n} MB of files one person may upload here in a day: try again tomorrow": "한 사람이 하루에 올릴 수 있는 {n}MB를 모두 올렸어요. 내일 다시 시도해 주세요",
  "an emoji is at most {n} pixels on a side": "이모지는 가로세로 최대 {n}픽셀이에요",
  "a face is at most {n} pixels on a side": "프로필 사진은 가로세로 최대 {n}픽셀이에요",
  "The most one person may upload in a day, in every workspace together (0: no limit)": "한 사람이 하루에 올릴 수 있는 최대량, 모든 워크스페이스 합계 (0: 제한 없음)",
  "{n} files could not be read on this server and are not in the export: their messages still name them, and the server's log says which.": "파일 {n}개는 이 서버에서 읽을 수 없어 내보내기에 포함되지 않았어요. 메시지에는 파일 이름이 그대로 남아 있고, 어떤 파일인지는 서버 로그에서 확인할 수 있어요.",
  "1 file could not be read on this server and is not in the export: its message still names it, and the server's log says which.": "파일 1개는 이 서버에서 읽을 수 없어 내보내기에 포함되지 않았어요. 메시지에는 파일 이름이 그대로 남아 있고, 어떤 파일인지는 서버 로그에서 확인할 수 있어요.",
};
