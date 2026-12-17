// Japanese: the sections of the sidebar, drafts that follow a person to their other devices, and the statistics of a workspace
export const more: Record<string, string> = {
  // refusals
  "a section's name is 1 to 40 characters": "セクション名は1〜40文字です",
  "up to 50 sections in a workspace": "1つのワークスペースにつきセクションは50個までです",
  "you have a section by that name already": "同じ名前のセクションがすでにあります",
  "could not read your sections": "セクションを読み込めませんでした",
  "no such section": "そのセクションはありません",
  "could not read the draft": "下書きを読み込めませんでした",
  "could not save the draft": "下書きを保存できませんでした",
  "you keep your drafts on this device only: Settings says so": "設定で、下書きをこのデバイスだけに保存するようにしています",
  "thread must be a number": "thread は数値で指定してください",
  "the message answered is not in this room": "返信先のメッセージはこのルームにありません",
  "could not read the statistics": "統計を読み込めませんでした",
  '"day" or "week"': '"day" または "week"',
  '"periods" or "rooms"': '"periods" または "rooms"',
  "a day written as 2026-12-31": "2026-12-31 の形式で日付を指定してください",
  "a range of up to two years, its first day before its last": "期間は2年以内にし、開始日を終了日より前にしてください",

  // the sections of the sidebar
  "Name of the section": "セクション名",
  "Options of the section {section}": "セクション「{section}」のオプション",
  "Move up": "上へ移動",
  "Move down": "下へ移動",
  "yes, delete it: its rooms go back where they were": "はい、削除する（中のルームは元の場所に戻ります）",
  "Delete the section": "セクションを削除",
  "Drag a room here, or move it from its header.": "ここにルームをドラッグするか、ルームのヘッダーから移動してください。",
  "Move a room here from its header.": "ルームのヘッダーからここへ移動してください。",
  "Name of the new section": "新しいセクションの名前",
  "New section": "新しいセクション",
  "Clients, Team…": "顧客、チーム…",
  Cancel: "キャンセル",
  "The section of your sidebar {room} is in": "{room} が入っているサイドバーのセクション",
  "in no section": "セクションなし",

  // drafts
  "Keep drafts on this device only": "下書きをこのデバイスだけに保存",
  "What you start writing stays in the browser you write it in, and nowhere else. Another device does not see it.":
    "書きかけのメッセージは、書いているブラウザーにだけ残り、ほかには保存されません。別のデバイスからは見えません。",
  "What you start writing is kept for you on this server, so that you can finish it on another device. Only you can read it; it goes when you send it, and after {n} days untouched.":
    "書きかけのメッセージはこのサーバーに保存されるので、別のデバイスで続きを書けます。読めるのはあなただけです。送信したとき、または{n}日間変更がないと削除されます。",
  "Your profile, the workspaces you are in, every message you wrote, the sections of your sidebar and your drafts, as one JSON file.":
    "プロフィール、参加しているワークスペース、書いたすべてのメッセージ、サイドバーのセクション、下書きを、1つの JSON ファイルにまとめます。",

  // statistics
  Statistics: "統計",
  "How {workspace} is used, in counts: what was written and sent, by how many people, and how it grows.":
    "{workspace} の利用状況を数で示します。書かれたもの・送られたもの、関わった人数、そしてその推移。",
  "{title}: {last} at the end of the range, at most {most}.": "{title}：期間の終わりに {last}、最大 {most}。",
  "{title}: {sum} over {n} periods, at most {most} in one.": "{title}：{n}期間で合計 {sum}、1期間の最大 {most}。",
  "fewer than {n}": "{n}未満",
  "Dashed: fewer than {n}, held back so that nobody can be picked out.": "破線：{n}未満のため、個人が特定されないよう非表示にしています。",
  "30 days": "30日",
  "90 days": "90日",
  "A year": "1年",
  Accounts: "アカウント",
  "People who wrote": "書き込んだ人数",
  "each person once, in however many workspaces": "いくつのワークスペースにいても1人は1回だけ数えます",
  "Files sent": "送信されたファイル",
  "Size of all files sent": "送信されたファイルの合計サイズ",
  "Voice messages": "ボイスメッセージ",
  Calls: "通話",
  By: "集計単位",
  day: "日",
  week: "週",
  "Counts only: nobody's own messages, no list of who wrote most, nothing that was said. Where fewer than {n} people wrote in a room on a day, nothing of what happened there is shown, and it is left out of every total. Days are in UTC, and counted every hour.":
    "示すのは数だけです。個々のメッセージも、誰が最も多く書いたかの一覧も、話された内容もありません。ある日にあるルームで書き込んだ人が{n}人未満の場合、そこで起きたことは何も表示されず、どの合計にも含まれません。日付は UTC 基準で、1時間ごとに集計されます。",
  "Nothing counted in this range yet. The first count is made within an hour of the start.": "この期間にはまだ集計がありません。最初の集計は起動から1時間以内に行われます。",
  "The same numbers as a table": "同じ数字を表で見る",
  "By {period}": "{period}ごと",
  "Week of": "週（開始日）",
  Day: "日付",
  "New accounts": "新規アカウント",
  Joined: "参加",
  "By workspace": "ワークスペース別",
  "By room": "ルーム別",
  "The workspaces where something was written in the range, the busiest first.": "この期間に書き込みがあったワークスペース（活発な順）。",
  "Public rooms by name. Private rooms are counted together, and so are conversations: none of them is named here.":
    "公開ルームは名前で表示します。プライベートルームとダイレクトメッセージはそれぞれまとめて数え、ここで名前を出すことはありません。",
  "Nothing was written in the range.": "この期間には書き込みがありません。",
  "a room since deleted": "削除されたルーム",
  "Private rooms, together": "プライベートルーム（合計）",
  "Conversations, together": "ダイレクトメッセージ（合計）",
  "Download as CSV": "CSV でダウンロード",
  "The workspaces as CSV": "ワークスペース別（CSV）",
  "The rooms as CSV": "ルーム別（CSV）",

  // the privacy page
  "Your drafts": "下書き",
  "{label}: what you have started writing in a room or a thread and not sent yet, so that you can finish it on another device: words only, never a file. Only you can read it. It goes when you send it, when you can no longer read the room, and after {n} days untouched. If you choose in your settings to keep drafts on your device only, it never reaches this server.":
    "{label}：ルームやスレッドで書き始めてまだ送信していない内容で、別のデバイスで続きを書けるようにするためのものです。テキストだけで、ファイルは含みません。読めるのはあなただけです。送信したとき、そのルームを読めなくなったとき、または{n}日間変更がないと削除されます。設定で下書きをデバイスだけに保存すると選んだ場合、このサーバーには届きません。",
  "How you arranged your sidebar": "サイドバーの並べ方",
  "{label}: the sections you made of it and the rooms in each. Only you see them, and they are in your copy of your data.":
    "{label}：作成したセクションと、それぞれに入れたルーム。見えるのはあなただけで、あなたのデータのコピーにも含まれます。",
  "A copy of a draft is kept on this server too, for your other devices, unless you choose otherwise in your settings; signing out forgets the drafts this browser kept.":
    "設定で変更しない限り、下書きのコピーはほかのデバイスで使えるよう、このサーバーにも保存されます。ログアウトすると、このブラウザーに保存されていた下書きは消去されます。",
  "A workspace's owners and admins see statistics of it, which are counts: messages, files, calls and members by day or week, and by public room. They never say who wrote what or how much any one person wrote, and a count among fewer than {n} people is held back, and left out of every total.":
    "ワークスペースのオーナーと管理者はその統計を見られますが、示されるのは数だけです。日ごと・週ごと、公開ルームごとのメッセージ、ファイル、通話、メンバーの数です。誰が何を書いたか、1人がどれだけ書いたかは決して示さず、{n}人未満の中での数は表示せず、どの合計にも含めません。",

  // the security log
  "downloaded the statistics": "が統計をダウンロード",
};
