// Korean: files encrypted where they are kept - the privacy page's sentence and the admin page's line
export const atrest: Record<string, string> = {
  "Files - attachments, pictures, emoji, and the words read out of documents for search - are kept encrypted where this server stores them, with a key kept apart from them: a copy of the disk or of the storage alone does not open them. The server opens a file to show it to whoever may see it, so {operator} can read them too. Their names and sizes, and the messages themselves, are not encrypted this way.":
    "파일(첨부 파일, 사진, 이모지, 검색을 위해 문서에서 읽어 낸 글자)은 이 서버가 보관하는 곳에 암호화되어 저장되며, 키는 따로 보관됩니다. 디스크나 저장소의 복사본만으로는 열 수 없습니다. 서버는 볼 수 있는 사람에게 보여 주기 위해 파일을 열기 때문에 {operator}도 읽을 수 있습니다. 파일의 이름과 크기, 그리고 메시지 자체는 이 방식으로 암호화되지 않습니다.",
  "Files are kept as they were sent, on this server's disk or in the storage it uses.":
    "파일은 보낸 그대로 이 서버의 디스크나 서버가 쓰는 저장소에 보관됩니다.",
  "Files at rest: {state}":
    "보관된 파일: {state}",
  "kept as they were sent - set DATA_KEY to seal them":
    "보낸 그대로 보관됨 - 암호화하려면 DATA_KEY를 설정하세요",
  "sealed with key {key}, and what was kept before is being sealed":
    "키 {key}로 암호화됨, 이전에 보관된 파일을 암호화하는 중",
  "sealed with key {key}":
    "키 {key}로 암호화됨",
  "files that cannot be opened: {n}, named in the log":
    "열 수 없는 파일: {n}개, 로그에 기록됨",
};
