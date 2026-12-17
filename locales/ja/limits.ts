// Japanese: 0.9 - the attack round: limits on uploads, sign-ins and archives, and the export that skips a file it cannot read
export const limits: Record<string, string> = {
  "a NUL character is not text": "NUL 文字はテキストではありません",
  "too many failed sign-ins for this account": "このアカウントへのサインインの失敗が多すぎます",
  "a piece of this import is already on its way": "このインポートの一部がすでに送信中です",
  "could not read the piece": "その一部を読み取れませんでした",
  "this server is short of disk space: no file is taken until some is freed": "このサーバーのディスク容量が不足しています：空きができるまでファイルは受け付けません",
  "you have uploaded the {n} MB of files one person may upload here in a day: try again tomorrow": "1 人が 1 日にここでアップロードできる {n} MB のファイルをアップロードしました：明日もう一度お試しください",
  "an emoji is at most {n} pixels on a side": "絵文字は 1 辺 {n} ピクセルまでです",
  "a face is at most {n} pixels on a side": "プロフィール画像は 1 辺 {n} ピクセルまでです",
  "The most files one person may upload in a day, in every workspace together (0: no limit)": "1 人が 1 日にアップロードできるファイルの上限、すべてのワークスペースの合計（0：無制限）",
  "{n} files could not be read on this server and are not in the export: their messages still name them, and the server's log says which.": "{n} 件のファイルはこのサーバーで読み取れず、エクスポートに含まれていません：メッセージには名前が残っており、どのファイルかはサーバーのログに記録されています。",
};
