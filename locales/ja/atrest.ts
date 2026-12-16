// Japanese: files encrypted where they are kept - the privacy page's sentence and the admin page's line
export const atrest: Record<string, string> = {
  "Files - attachments, pictures, emoji, and the words read out of documents for search - are kept encrypted where this server stores them, with a key kept apart from them: a copy of the disk or of the storage alone does not open them. The server opens a file to show it to whoever may see it, so {operator} can read them too. Their names and sizes, and the messages themselves, are not encrypted this way.":
    "ファイル（添付ファイル、画像、絵文字、検索のために文書から読み取った文字）は、このサーバーが保存する場所で暗号化して保管され、鍵はそれとは別に保管されます。ディスクやストレージのコピーだけでは開けません。サーバーは、閲覧できる人に見せるためにファイルを開くので、{operator} も読むことができます。ファイルの名前とサイズ、そしてメッセージ自体は、この方法では暗号化されません。",
  "Files are kept as they were sent, on this server's disk or in the storage it uses.":
    "ファイルは送信されたときのまま、このサーバーのディスクまたは使用しているストレージに保管されます。",
  "Files at rest: {state}":
    "保管中のファイル：{state}",
  "kept as they were sent - set DATA_KEY to seal them":
    "送信されたときのまま保管 - 暗号化するには DATA_KEY を設定してください",
  "sealed with key {key}, and what was kept before is being sealed":
    "鍵 {key} で暗号化済み。以前から保管されていたものを暗号化中",
  "sealed with key {key}":
    "鍵 {key} で暗号化済み",
  "files that cannot be opened: {n}, named in the log":
    "開けないファイル：{n} 件（ログに記載）",
};
