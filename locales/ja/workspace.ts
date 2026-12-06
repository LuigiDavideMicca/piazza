// Japanese: the pages of a workspace - a room's head and its door, people,
// rooms, search, settings, what waits, what was kept, later, files
export const workspace: Record<string, string> = {
  // said in more than one place
  Name: "名前",
  Topic: "トピック",
  Save: "保存",
  set: "設定",
  remove: "削除",
  leave: "退出",
  archived: "アーカイブ済み",
  "choose…": "選択…",
  "yes, remove {name}": "はい、{name} を削除する",
  "that did not work": "うまくいきませんでした",
  "unknown action": "不明な操作です",
  "the connection dropped": "接続が切れました",
  someone: "誰か",
  "Back to the latest": "最新に戻る",
  People: "ユーザー",
  Files: "ファイル",

  // the roles, where they are read as words
  owner: "オーナー",
  admin: "管理者",
  member: "メンバー",
  guest: "ゲスト",

  // a room: its head and its door
  announcements: "アナウンス",
  "face to face": "ダイレクトメッセージ",
  "no topic yet: give it one from the door": "トピック未設定（ルーム設定から追加できます）",
  "1 inside": "参加者1人",
  "{n} inside": "参加者{n}人",
  "1 reader": "閲覧者1人",
  "{n} readers": "閲覧者{n}人",
  "Take {room} off the top": "{room} の上部固定を解除",
  "Keep {room} at the top": "{room} を上部に固定",
  "Kept at the top of your rooms. Click to let it go back": "ルーム一覧の上部に固定されています。クリックで解除",
  "Keep this room at the top of yours": "このルームを一覧の上部に固定",
  "How {room} rings for you": "{room} の通知",
  "rings for everything": "すべてのメッセージを通知",
  "only when you are named": "メンションされたときだけ",
  "never rings": "通知しない",
  "Room settings": "ルーム設定",
  Inside: "参加者",
  "Added by name": "個別に追加されたユーザー",
  "yes, leave": "はい、退出する",
  "yes, remove": "はい、削除する",
  "Let a guest in": "ゲストを追加",
  "Let somebody in": "ユーザーを追加",
  Add: "追加",
  "let everybody write here again": "全員が書き込めるように戻す",
  "make it a room of announcements: only admins write": "アナウンス用のルームにする（書き込みは管理者のみ）",
  "yes, open it: every member will read it, its past included": "はい、公開する（過去のやり取りも含め、メンバー全員が読めるようになります）",
  "open this room to the workspace": "このルームをワークスペース全体に公開する",
  "yes, close it: only whoever has been in it stays": "はい、プライベートにする（いま参加しているユーザーだけが残ります）",
  "make this room private": "このルームをプライベートにする",
  "reopen this room": "このルームのアーカイブを解除する",
  "yes, archive it: it can be read, and nothing more is said in it": "はい、アーカイブする（読むことはできますが、書き込みはできなくなります）",
  "archive this room": "このルームをアーカイブする",
  "yes, delete it: everything said in it and every file will be gone for good":
    "はい、削除する（すべてのメッセージとファイルが完全に失われます）",
  "delete this room": "このルームを削除する",

  // people
  "pick at least two people: with one, write to them from their row": "2人以上選んでください。相手が1人の場合は、その人の行からメッセージを送れます",
  "Write to several people at once": "複数のユーザーにまとめてメッセージを送る",
  "A conversation between you and up to eight others. The same people always find the same one.":
    "自分とほかの最大8人による会話です。同じ顔ぶれなら、いつも同じ会話が開きます。",
  "Open the conversation": "会話を開く",
  "(you)": "（自分）",
  "Role of {name}": "{name} さんのロール",
  "yes, leave the workspace": "はい、ワークスペースから退出する",
  Groups: "グループ",
  "A name for several people: {handle} in a message names each of them who reads that room.":
    "複数のユーザーをまとめた名前です。メッセージに {handle} と書くと、そのうちルームを読めるユーザー全員にメンションが届きます。",
  "Who is in it": "グループのメンバー",
  "nobody yet": "まだ誰もいません",
  "remove this group": "このグループを削除する",
  "Make a group": "グループを作成",
  "Handle, as it is typed after @": "ハンドル（@ のあとに入力する名前）",
  strings: "design",
  "The strings": "デザインチーム",
  "Make the group": "グループを作成",
  "What each role may do": "ロールごとにできること",
  "Does everything an admin does, and also names owners and admins, changes or removes them, invites admins, renames, exports and closes the workspace.":
    "管理者にできることすべてに加えて、オーナーと管理者の任命・変更・削除、管理者の招待、ワークスペースの名前変更・エクスポート・閉鎖ができます。",
  "Invites members and guests, changes their roles and removes them, opens private rooms, adds people to rooms and removes them, archives rooms, deletes any message in a room.":
    "メンバーとゲストの招待・ロール変更・削除、プライベートルームの作成、ルームへのユーザーの追加と削除、ルームのアーカイブ、ルーム内のあらゆるメッセージの削除ができます。",
  "Reads and writes in every public room, opens public rooms, pins messages, talks to anybody face to face.":
    "すべての公開ルームでの閲覧と書き込み、公開ルームの作成、メッセージのピン留め、すべてのユーザーとのダイレクトメッセージができます。",
  "Sees only the rooms they were added to, and the people in them. Does not open rooms or conversations.":
    "追加されたルームと、そこにいるユーザーだけが見えます。ルームの作成や会話の開始はできません。",
  "Invite somebody": "ユーザーを招待",
  "A link opens the door once, for a week.": "招待リンクは1回だけ、1週間有効です。",
  "Write an address and it is sent there; leave it empty and send the link yourself.":
    "メールアドレスを入力するとそこにリンクが送られます。空欄のままなら、リンクを自分で渡してください。",
  "Send it however you like.": "好きな方法で渡してください。",
  "Their email (optional)": "相手のメールアドレス（任意）",
  "They join as": "参加時のロール",
  Invite: "招待",
  "Write an invite": "招待を作成",
  "Sent to {email}. The same link, if you want to pass it on yourself:": "{email} に送信しました。自分でも渡したい場合は、こちらの同じリンクを使えます：",
  "Copy this link and send it:": "このリンクをコピーして送ってください：",
  "Invite link": "招待リンク",
  "Waiting to be used": "未使用の招待",
  "for {email}, by {name}, until {date}": "{email} 宛て、作成者：{name}、有効期限：{date}",
  "by {name}, until {date}": "作成者：{name}、有効期限：{date}",
  revoke: "取り消す",

  // rooms
  Rooms: "ルーム",
  "No room is open to you yet. An admin can add you to one.": "参加できるルームがまだありません。管理者に追加してもらえます。",
  "no topic yet": "トピック未設定",
  "Open a room": "ルームを作成",
  "design review": "デザインレビュー",
  "what gets talked about here": "ここで話す内容",
  "Who walks in": "参加できるユーザー",
  "everyone in the workspace": "ワークスペースの全員",
  "only the people you add": "追加したユーザーのみ",
  "Open the room": "ルームを作成",
  "could not open the room": "ルームを作成できませんでした",

  // search
  Search: "検索",
  "Words to look for": "検索する言葉",
  "Nothing earlier matches {q}": "{q} に一致する、これより前のメッセージはありません",
  "Nothing in the rooms you can read matches {q}": "読めるルームの中に、{q} に一致するメッセージはありません",
  "Earlier messages matching {q}": "{q} に一致する、これより前のメッセージ",
  "The latest {n} messages matching {q}": "{q} に一致する最新のメッセージ{n}件",
  "1 found for {q}": "{q} の検索結果：1件",
  "{n} found for {q}": "{q} の検索結果：{n}件",
  "Among the words:": "検索に使える条件：",
  Messages: "メッセージ",
  "{who} in a conversation with {peer}": "{who}（{peer} さんとのダイレクトメッセージ）",
  "{who} in #{room}": "{who}（#{room}）",
  "Earlier matches": "以前の検索結果",

  // settings
  "Workspace settings": "ワークスペース設定",
  "{n} of {max}": "{n} / {max}",
  people: "ユーザー",
  rooms: "ルーム",
  messages: "メッセージ",
  files: "ファイル",
  "What it weighs": "使用容量",
  "{used} of {max} used": "{max} 中 {used} を使用",
  "{size} of files, of the {max} a workspace may keep on this server.":
    "ファイルの合計は {size} です。このサーバーでは、1つのワークスペースに {max} まで保存できます。",
  "When it is full no more files are taken. Deleting a message deletes its files and makes room.":
    "上限に達すると、新しいファイルは受け付けられません。メッセージを削除すると添付ファイルも削除され、空きができます。",
  "{size} of files. This server sets no limit.": "ファイルの合計は {size} です。このサーバーに上限はありません。",
  "How long things are kept": "保存期間",
  "Messages are kept": "メッセージの保存期間",
  "for good": "無期限",
  "{n} days": "{n}日間",
  "a year": "1年間",
  "two years": "2年間",
  "yes: what is older goes now, with its files, and does not come back": "はい（期間を過ぎたものはファイルごと今すぐ削除され、元に戻せません）",
  "Messages are kept {n} days.": "メッセージは{n}日間保存されます。",
  "Everything is kept.": "すべて保存されます。",
  "Its owner decides.": "保存期間はオーナーが決めます。",
  "Past that time a message is deleted with its files, for everybody and for good. A pinned message stays: pinning is how something is said to matter past its day.":
    "期間を過ぎたメッセージは、ファイルごと、全員の画面から完全に削除されます。ピン留めされたメッセージは残ります。あとあとまで大切なものは、ピン留めしておいてください。",
  "Saved.": "保存しました。",
  "What was done here": "操作の記録",
  "Who was let in and shown out, which rooms opened and closed, what was changed: written when it happens, read by admins.":
    "誰が参加し、誰が外されたか、どのルームが作成・削除されたか、何が変更されたか。その都度記録され、管理者が読めます。",
  joined: "が参加：",
  left: "が退出",
  removed: "がワークスペースから削除：",
  "changed a role:": "がロールを変更：",
  "wrote an invite": "が招待を作成：",
  "took an invite back": "が招待を取り消し",
  "renamed the workspace": "がワークスペース名を変更：",
  opened: "がルームを作成：",
  changed: "がルームを変更：",
  deleted: "がルームを削除：",
  let: "がルームに追加：",
  took: "がルームから削除：",
  "added the emoji": "が絵文字を追加：",
  "removed the emoji": "が絵文字を削除：",
  "made the group": "がグループを作成：",
  "changed the group": "がグループを変更：",
  "removed a group:": "がグループを削除：",
  "decided that": "が保存期間を変更：",
  Earlier: "以前の分を表示",
  "The name on the square": "ワークスペースの名前",
  "Workspace name": "ワークスペース名",
  Rename: "名前を変更",
  "Its address, /w/{slug}, stays as it is: links people saved keep working.":
    "アドレス /w/{slug} は変わりません。保存済みのリンクは引き続き使えます。",
  "Renamed.": "名前を変更しました。",
  "Take it with you": "データをエクスポート",
  "Every public room, and the private rooms you are in, with their messages and the names of their files, as one JSON file. Conversations face to face are not in it: they belong to the two people in them.":
    "すべての公開ルームと、参加しているプライベートルームについて、メッセージとファイル名を1つの JSON ファイルにまとめます。ダイレクトメッセージは含まれません。当事者だけのものだからです。",
  "Download the export": "エクスポートをダウンロード",
  "Close the workspace": "ワークスペースを閉鎖",
  "Every room, every message and every file in {name} is deleted. There is no undo: take the export first if anything here is worth keeping.":
    "{name} のすべてのルーム、メッセージ、ファイルが削除されます。元には戻せません。残しておきたいものがあれば、先にエクスポートしてください。",
  "Every room, every message and every file in {name} is deleted for all {n} people in it. There is no undo: take the export first if anything here is worth keeping.":
    "{name} のすべてのルーム、メッセージ、ファイルが、参加している{n}人全員について削除されます。元には戻せません。残しておきたいものがあれば、先にエクスポートしてください。",
  "I want to close it": "閉鎖に進む",
  "Type its address, {slug}, to confirm": "確認のため、アドレス {slug} を入力してください",
  "Delete this workspace for good": "このワークスペースを完全に削除",

  // its own emoji
  "Its own emoji": "カスタム絵文字",
  "Small pictures this workspace types as {name} in a message. Up to 200, each a png, jpeg, webp or gif under 256 KB.":
    "このワークスペースで、メッセージに {name} と入力して使える小さな画像です。200個まで登録でき、形式は png、jpeg、webp、gif、サイズは1つ 256 KB 未満です。",
  "adding…": "追加中…",
  "Choose its picture": "画像を選択",
  "that picture is over 256 KB": "画像が 256 KB を超えています",
  "could not remove it": "削除できませんでした",

  // bots and webhooks
  "Bots and webhooks": "ボットと Webhook",
  "{name} is made. {what} is shown now and never again.":
    "{name} を作成しました。{what}が表示されるのは今回だけです。",
  "{name} is made. {what} is shown now and never again: only a fingerprint of it is kept.":
    "{name} を作成しました。{what}が表示されるのは今回だけです。保存されるのは、そのフィンガープリントのみです。",
  "Its new token": "新しいトークン",
  "Its token": "トークン",
  "Its address": "アドレス",
  "Its secret": "シークレット",
  "I have kept it": "控えました",
  Room: "ルーム",
  "last used {when}": "最終使用：{when}",
  "never used": "未使用",
  Bots: "ボット",
  "An account nobody signs in to. A script speaks as it by sending {header} and its token to the same api this page uses; it reads and writes where a member may, and keeps nothing of the workspace.":
    "誰もログインしないアカウントです。スクリプトが、このページと同じ API に {header} とトークンを送ることで、ボットとして発言します。読み書きできる範囲はメンバーと同じで、ワークスペースのデータは何も保持しません。",
  "yes: the token in use stops working": "はい（いま使っているトークンは使えなくなります）",
  "new token": "トークンを再発行",
  "A bot called": "ボットの名前",
  "Make the bot": "ボットを作成",
  "Addresses that write in a room": "ルームに投稿できるアドレス",
  "Whatever is posted to the address as {json} is said in its room, in its name. Whoever holds the address can write there: give it to the service that should, and to nobody else.":
    "このアドレスに {json} の形式で送られた内容が、その名前でルームに投稿されます。アドレスを知っていれば誰でも投稿できるので、連携するサービス以外には渡さないでください。",
  "Tools that speak Slack's webhook format can post to the same address as it is; with {slack} added at its end, everything posted there is read as Slack's.":
    "Slack の Webhook 形式に対応したツールは、同じアドレスにそのまま送信できます。末尾に {slack} を付けると、送られた内容はすべて Slack 形式として読み取られます。",
  "{name} writes in #{room}": "{name}：#{room} に投稿",
  Called: "名前",
  "Make the address": "アドレスを作成",
  "Addresses piazza posts to": "piazza からの送信先アドレス",
  "Whoever runs this server turned these off.": "このサーバーの運営者によって無効にされています。",
  "When something is said in the room - everything, or what begins with a word, like {word} - it is posted to the address, signed with a secret. If the address answers {json}, that is said in the room.":
    "ルームにメッセージが投稿されると、シークレットで署名してアドレスに送信します。対象は、すべてのメッセージか、{word} のような特定の言葉で始まるメッセージです。アドレスが {json} を返すと、その内容がルームに投稿されます。",
  "The address must be on the public internet.": "アドレスは、インターネットから到達できる必要があります。",
  "{name} hears {word} in #{room}": "{name}：#{room} で {word} に反応",
  "{name} hears everything in #{room}": "{name}：#{room} のすべてのメッセージに反応",
  "last answered {status}, {when}": "前回の応答：{status}（{when}）",
  "last answered nothing, {when}": "前回は応答なし（{when}）",
  "not called yet": "まだ呼び出されていません",
  "stopped after twenty failures in a row: remove it and make it again once the address answers":
    "20回連続で失敗したため停止しました。アドレスが応答するようになったら、削除して作り直してください",
  "The word, or nothing": "言葉（空欄ならすべて）",
  "Posts to": "送信先",
  "Make it": "作成",

  // waiting for you
  "Waiting for you": "自分宛て",
  "Nothing is waiting. Where you are named shows here until you have read it; the answers in conversations you follow are under Threads.":
    "自分宛てのものはありません。メンションされたメッセージは、読むまでここに表示されます。フォロー中のスレッドへの返信は「スレッド」で確認できます。",
  "Where you were named and have not read yet: in a room since you last read it, in a thread until you open it. The answers in conversations you follow are under Threads.":
    "メンションされた未読のメッセージです。ルームのものはそのルームを最後に読んだあとの分、スレッドのものはスレッドを開くまで表示されます。フォロー中のスレッドへの返信は「スレッド」で確認できます。",

  // the conversations one follows
  "No conversation to follow yet. One you answer in, are named in or ask to follow shows here, with what is new in it.":
    "フォロー中のスレッドはまだありません。返信したスレッド、メンションされたスレッド、フォローしたスレッドが、新しい返信とともにここに表示されます。",
  "The conversations you follow, those with something new first. Opening one reads it; where an answer names you, it waits in Waiting for you instead.":
    "フォロー中のスレッドです。新しい返信があるものが先に表示されます。開くと既読になります。メンションされた返信は「自分宛て」に表示されます。",
  "Mark all as read": "すべて既読にする",
  "mark as read": "既読にする",
  "Words that call you": "通知キーワード",
  "A message that says one of these waits for you as if it named you. Up to twenty, each on a line or with commas between.":
    "ここに登録した言葉を含むメッセージは、メンションと同じように「自分宛て」に届きます。20個まで、1行に1つ、または半角カンマ区切りで入力します。",
  "invoice, purchase order, your project's name": "請求書, 発注書, プロジェクト名",
  "could not save your words": "キーワードを保存できませんでした",

  // kept for later
  "Kept for later": "あとで読む",
  "Nothing kept yet. The three dots on a message keep it here, for you alone.":
    "まだ何もありません。メッセージの「…」メニューから、自分だけのためにここに取っておけます。",
  "What you kept, newest first. Only you see this list; a message is let go from its three dots.":
    "取っておいたメッセージを新しい順に表示します。この一覧は自分にしか見えません。外すときは、メッセージの「…」メニューから操作します。",

  // later
  Later: "予定",
  "choose a time": "日時を選んでください",
  Reminders: "リマインダー",
  "None. The three dots on a message remind you of it at a time you choose; a note of your own is set below.":
    "リマインダーはありません。メッセージの「…」メニューから、指定した日時にそのメッセージを知らせるよう設定できます。自分用のメモは下で設定します。",
  "It is time": "時間です",
  "about a message you can no longer read": "閲覧できなくなったメッセージについて",
  done: "完了",
  "forget it": "取り消す",
  "Remind me to": "リマインダーの内容",
  "call the notary": "税理士に電話する",
  At: "日時",
  "Remind me": "リマインダーを設定",
  "Waiting to be said": "送信待ち",
  "Nothing. The clock beside the composer keeps what you have written for a time you choose.":
    "送信待ちのメッセージはありません。入力欄の横にある時計アイコンから、入力した内容を指定した日時に送信できます。",
  "{when} · in {room}": "{when} · {room}",
  "a conversation with {peer}": "{peer} さんとのダイレクトメッセージ",
  "It was not said: {why}.": "送信されませんでした：{why}。",
  "put it away": "削除",
  "let it go": "送信を取り消す",

  // files
  Of: "対象",
  "every room you can read": "読めるすべてのルーム",
  Show: "表示",
  "Nothing earlier.": "これより前のものはありません。",
  "No file has been said here yet.": "ここにはまだファイルがありません。",
  "Earlier files": "以前のファイル",
};
