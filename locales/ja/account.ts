// Japanese: signing in and up, the account's own page, the list of workspaces, the instance's admin page
export const account: Record<string, string> = {
  // said in more than one place
  Admin: "管理",
  Workspaces: "ワークスペース",
  You: "マイページ",
  "log out": "ログアウト",
  "Your workspaces": "ワークスペース一覧",
  "Back to your workspaces": "ワークスペース一覧に戻る",
  "Create an account": "アカウントを作成",
  "Continue with {sso}": "{sso} で続ける",
  Email: "メールアドレス",
  Password: "パスワード",
  Name: "名前",
  "Your password": "パスワード",
  "New password": "新しいパスワード",
  "at least 10 characters": "10文字以上",
  "Change the password": "パスワードを変更",
  "This link is spent": "このリンクは無効です",
  "that did not work": "うまくいきませんでした",
  "unknown action": "不明な操作です",
  "the connection dropped": "接続が切れました",
  "too much is happening at once. Try again in a moment": "アクセスが集中しています。しばらくしてからもう一度お試しください",
  owner: "オーナー",
  admin: "管理者",
  member: "メンバー",
  guest: "ゲスト",

  // log in
  "Welcome back": "おかえりなさい",
  "Username or email": "ユーザー名またはメールアドレス",
  "The code your authenticator shows": "認証アプリに表示されるコード",
  "Six digits, or one of the codes you kept for a lost phone. Type your password again with it.":
    "6桁の数字、またはスマートフォンが手元にないときのために控えておいたコードのいずれかを入力します。あわせて、パスワードももう一度入力してください。",
  "Forgot your password?": "パスワードをお忘れですか？",
  "New here? {link}.": "はじめての方は{link}してください。",
  "Password changed. Log in with the new one.": "パスワードを変更しました。新しいパスワードでログインしてください。",
  "Address confirmed. Log in to carry on.": "メールアドレスを確認しました。ログインして続けてください。",
  "Your account and what was only yours are deleted. Arrivederci.": "アカウントと、自分だけのものだったデータを削除しました。またいつか。",
  "That sign-in did not complete. Try it again.": "ログインが完了しませんでした。もう一度お試しください。",
  "That sign-in ran out of time. Begin it again.": "ログインの制限時間が過ぎました。もう一度最初からやり直してください。",
  "The sign-in service has confirmed who you are. This server asks for your second step as well.": "ログインサービスで本人確認が完了しました。このサーバーでは、さらに2段階認証が必要です。",
  "Six digits, or one of the codes you kept for a lost phone.": "6桁の数字、またはスマートフォンが手元にないときのために控えておいたコードのいずれかを入力します。",
  "this server asks for a second step at sign-in: set yours up to go on": "このサーバーではログイン時に2段階認証が必要です。続けるには設定してください",
  "The sign-in service could not be reached. Try again in a moment, or use your password.":
    "ログインサービスに接続できませんでした。しばらくしてからもう一度試すか、パスワードでログインしてください。",
  "The sign-in service has not confirmed your email address, so it names no account here.":
    "ログインサービス側でメールアドレスが確認されていないため、ここのアカウントと照合できません。",
  "Accounts on this server are for other addresses than the one you signed in with.":
    "このサーバーでは、ログインに使ったメールアドレスではアカウントを利用できません。",
  "There is no account here for that address. This server makes new ones from an invite link: follow yours and create the account there, then sign in this way.":
    "このメールアドレスのアカウントはありません。このサーバーでは、新しいアカウントは招待リンクから作成します。受け取った招待リンクを開いてアカウントを作成してから、この方法でログインしてください。",
  "wrong name or password": "ユーザー名またはパスワードが違います",
  "too many attempts. Try again in a minute": "試行回数が多すぎます。1分後にもう一度お試しください",
  "too many people are signing in at once. Try again in a moment": "ログインが集中しています。しばらくしてからもう一度お試しください",

  // sign up
  "By invitation": "招待制です",
  "The square is full": "新規登録は受け付けていません",
  "Accounts on this server start from an invite link. Ask somebody who is already inside to write you one, and open it.":
    "このサーバーでは、アカウントは招待リンクから作成します。すでに参加している人に招待リンクを作ってもらい、それを開いてください。",
  "This server is not taking new accounts.": "このサーバーでは、新しいアカウントを作成できません。",
  "Whoever runs it answers at {link}.": "運営者の連絡先は {link} です。",
  "Already have an account? {link}.": "アカウントをお持ちの方は{link}してください。",
  "Already have one? {link}.": "すでにアカウントをお持ちの方は{link}してください。",
  "Take a house on the square": "piazza をはじめる",
  "This is the first account of this server: it will be its admin.": "このサーバーで最初のアカウントです。このアカウントがサーバーの管理者になります。",
  "Your name": "名前",
  Username: "ユーザー名",
  "a letter goes there to confirm it is yours": "本人確認のメールが届きます",
  "how you get back in if the password is lost": "パスワードを忘れたときの復旧に使います",
  "what people type after @ to call you": "ほかの人が @ のあとに入力してメンションする名前です",
  "Create the account": "アカウントを作成",
  "Accounts here are for addresses at {domains}.": "ここでアカウントを作成できるのは、{domains} のメールアドレスだけです。",
  "By creating an account you agree to the {terms} of this server and to how it handles what you write, which the {privacy} page sets out.":
    "アカウントを作成すると、このサーバーの{terms}と、{privacy}に記載された書き込み内容の取り扱いに同意したものとみなされます。",
  terms: "利用規約",
  privacy: "プライバシーポリシー",
  "could not create the account": "アカウントを作成できませんでした",
  "too many people are signing up at once. Try again in a moment": "アカウント作成が集中しています。しばらくしてからもう一度お試しください",

  // a forgotten password
  "This server sends no mail, so a reset link has to be handed to you. Ask whoever runs it at {link}: they can write you one from the admin page.":
    "このサーバーはメールを送信しないため、パスワード再設定リンクは直接受け取る必要があります。運営者（{link}）に依頼してください。管理ページからリンクを作成してもらえます。",
  "This server sends no mail, so a reset link has to be handed to you. Ask whoever runs it: they can write you one from the admin page.":
    "このサーバーはメールを送信しないため、パスワード再設定リンクは直接受け取る必要があります。運営者に依頼してください。管理ページからリンクを作成してもらえます。",
  "Back to log in": "ログインに戻る",
  "check your inbox": "メールをご確認ください",
  "A letter is on its way": "メールを送信しました",
  "If {email} has an account here, a link to choose a new password was just sent to it. It works once, for an hour.":
    "{email} のアカウントがある場合、新しいパスワードを設定するためのリンクをそのアドレスに送信しました。リンクは1回だけ、1時間有効です。",
  "Nothing after a few minutes? Look in the spam folder, or {link}.": "数分待っても届かない場合は、迷惑メールフォルダーを確認してください。{link}こともできます。",
  "try again": "もう一度試す",
  "Write the address your account was made with, and a link to choose a new password will go to it.":
    "アカウントの作成に使ったメールアドレスを入力してください。新しいパスワードを設定するためのリンクを送信します。",
  "Send the link": "リンクを送信",
  "Remembered it? {link}.": "思い出した場合は{link}してください。",
  "A reset link works once, and for a limited time. This one was used already, or has expired.":
    "パスワード再設定リンクは、1回だけ、限られた時間内に使えます。このリンクはすでに使用されたか、期限が切れています。",
  "Ask for a new one": "新しいリンクを依頼",
  "Choose a new password": "新しいパスワードを設定",
  "Ciao {name}. Every browser signed in with the old one will be signed out.":
    "{name} さん、こんにちは。これまでのパスワードでログインしていたブラウザーは、すべてログアウトされます。",
  "And again": "もう一度入力",
  "the two passwords are not the same": "2つのパスワードが一致しません",

  // confirming an address
  "It was used already, or it has expired. A new one is a click away, from your workspaces page.":
    "すでに使用されたか、期限が切れています。新しいリンクは、ワークスペース一覧のページからワンクリックで送信できます。",
  "one more step": "あと1ステップ",
  "Is this address yours?": "このメールアドレスで間違いありませんか？",
  "Confirm it, and this server knows where to reach you if the password is ever lost.":
    "確認しておくと、パスワードを忘れたときに、このサーバーからの連絡を受け取れます。",
  "Yes, confirm it": "はい、確認する",

  // an invite
  "No room yet": "まだ空きがありません",
  "{workspace} is full. Your invite still stands: ask {person} to make room, then open this link again.":
    "{workspace} は満員です。招待は有効なままです。{person} さんに空きを作ってもらってから、このリンクをもう一度開いてください。",
  "This door is closed": "この招待は使えません",
  "The invite was used, revoked, or has expired. Ask whoever sent it for a new one.":
    "この招待は、使用済みか、取り消されたか、期限が切れています。送ってくれた人に新しい招待を依頼してください。",
  "{person} invites you to": "{person} さんからの招待",
  "You would join as {role}, and see the rooms you are let into.": "{role} として参加し、追加されたルームを閲覧できます。",
  "You would join as {role}.": "{role} として参加します。",
  "Walk in as {name}": "{name} として参加",
  "I have one": "アカウントを持っています",

  // the list of workspaces
  "Address confirmed.": "メールアドレスを確認しました。",
  "Confirm your address.": "メールアドレスを確認してください。",
  "A letter went to {email} with a link: it is how you get back in if the password is lost, and it is asked before you open a workspace.":
    "{email} にリンク付きのメールを送信しました。パスワードを忘れたときの復旧に必要で、ワークスペースを作成する前にも確認を求められます。",
  "A letter went to {email} with a link: it is how you get back in if the password is lost.":
    "{email} にリンク付きのメールを送信しました。パスワードを忘れたときの復旧に必要です。",
  "Sent again: look in the spam folder too.": "再送しました。迷惑メールフォルダーも確認してください。",
  "Send it again": "再送する",
  "wrong address?": "メールアドレスが違いますか？",
  "You are not in a workspace yet.": "まだどのワークスペースにも参加していません。",
  "Open one below, or follow an invite link somebody sent you.": "下から作成するか、受け取った招待リンクを開いてください。",
  "Follow an invite link somebody sent you.": "受け取った招待リンクを開いてください。",
  "Open a new one": "新しく作成",
  "A workspace is a square of your own: you own it, you invite who walks in, and you can take it with you or close it.":
    "ワークスペースは、自分たちの広場です。作成した人がオーナーになり、参加するユーザーを招待できます。データのエクスポートも、閉鎖もできます。",
  Address: "アドレス",
  "2 to 39 characters: letters, digits and dashes": "2〜39文字（半角の英字、数字、ハイフン）",
  Open: "作成",
  "Opening a workspace: {why}.": "ワークスペースの作成：{why}。",
  "the letter could not be sent": "メールを送信できませんでした",
  "could not create the workspace": "ワークスペースを作成できませんでした",

  // the page nobody finds, and the one that broke
  "No such street": "ページが見つかりません",
  "This address leads nowhere on the square. It may have been a room that closed, or a link somebody mistyped.":
    "このアドレスの先には何もありません。削除されたルームか、入力ミスのあるリンクかもしれません。",
  "The bell cracked": "問題が発生しました",
  "Something failed on our side while answering. Nothing you wrote was lost by reloading; try again in a moment.":
    "サーバー側で応答中にエラーが発生しました。再読み込みしても、書いた内容は失われません。しばらくしてからもう一度お試しください。",

  // you: the face and the name
  "Your face": "プロフィール画像",
  "uploading…": "アップロード中…",
  "Change the picture": "画像を変更",
  "Upload a picture": "画像をアップロード",
  "remove it": "削除する",
  "A png, jpeg, webp or gif up to 4 MB. Without one you keep your maiolica tile.":
    "4 MB までの png、jpeg、webp、gif を使えます。設定しない場合は、マヨリカタイル柄のアイコンが表示されます。",
  "a picture may weigh up to 4 MB": "画像は 4 MB までです",
  "that picture could not be saved": "画像を保存できませんでした",
  "How people see you": "ほかの人に見えるプロフィール",
  Status: "ステータス",
  "Pick a status emoji": "ステータスの絵文字を選択",
  "At lunch, back at three": "昼食中、3時に戻ります",
  "Status text": "ステータスのテキスト",
  clear: "クリア",
  "It stays": "表示期間",
  "until you change it": "変更するまで",
  "for half an hour": "30分",
  "for an hour": "1時間",
  "for four hours": "4時間",
  "for a day": "1日",
  "for a week": "1週間",
  "this one ends by itself": "いまのステータスは自動で消えます",
  "About you": "自己紹介",
  "What you do, where you are, what to ask you about": "担当している仕事、いる場所、相談に乗れること",
  "Your username is @{username}. It is how people mention you, and it does not change.":
    "ユーザー名は @{username} です。ほかの人がメンションするときに使う名前で、変更はできません。",
  "Saved. Everyone sees it now.": "保存しました。全員に表示されます。",
  Save: "保存",
  "Saved.": "保存しました。",

  // you: the address and the password
  "Email address": "メールアドレス",
  confirmed: "確認済み",
  "not confirmed": "未確認",
  "Nobody in your workspaces sees it.": "ワークスペースのほかの人には表示されません。",
  "It is where a password reset goes.": "パスワード再設定のメールはここに届きます。",
  "This server sends no mail: it is how whoever runs it knows the account is yours.":
    "このサーバーはメールを送信しません。メールアドレスは、運営者が本人のアカウントであることを確かめるために使います。",
  "Send the confirmation again": "確認メールを再送",
  "Sent. Look in the spam folder too.": "送信しました。迷惑メールフォルダーも確認してください。",
  "Change it": "変更する",
  "New address": "新しいメールアドレス",
  "Change the address": "メールアドレスを変更",
  "Changed. A letter went to the new address to confirm it.": "変更しました。新しいアドレスに確認メールを送信しました。",
  "Changed.": "変更しました。",
  "Current password": "現在のパスワード",
  "New password, again": "新しいパスワード（確認）",
  "Changed. Every other browser was signed out.": "変更しました。ほかのブラウザーはすべてログアウトされました。",
  "the two new passwords are not the same": "2つの新しいパスワードが一致しません",

  // you: this browser, and the others
  "This browser, and the others": "このブラウザーとほかのブラウザー",
  Notifications: "通知",
  "When somebody mentions you or writes to you face to face and you are not looking: with a tab in the background, and with every tab closed, on this device. What is sent is sealed for this browser alone.":
    "メンションされたときや、ダイレクトメッセージが届いたときに、画面を見ていなければこのデバイスで通知します。タブがバックグラウンドにあるときも、すべてのタブを閉じているときも届きます。送信される内容は、このブラウザーだけが読めるように暗号化されます。",
  "this browser has no notifications": "このブラウザーは通知に対応していません",
  "the browser said no: allow notifications for this site to switch them on": "ブラウザーで通知がブロックされています。有効にするには、このサイトの通知を許可してください",
  "On while a tab is open. With every tab closed: {why}.": "タブを開いている間は有効です。すべてのタブを閉じているとき：{why}。",
  "this browser cannot be reached while it is closed": "このブラウザーは、閉じている間は通知を受け取れません",
  "this server cannot reach closed browsers right now": "このサーバーは現在、閉じているブラウザーに通知を送れません",
  "the browser did not let itself be subscribed": "ブラウザーが通知の登録を受け付けませんでした",
  "A letter when you are away": "不在時のメール通知",
  "When somebody mentions you or writes to you and you are not here, an email goes to {email}. One per room every quarter of an hour, at most.":
    "不在の間にメンションされたりメッセージが届いたりすると、{email} にメールを送ります。1つのルームにつき、多くても15分に1通です。",
  "When somebody mentions you or writes to you and you are not here. It needs a confirmed address: confirm yours above.":
    "不在の間にメンションされたりメッセージが届いたりしたときに送ります。確認済みのメールアドレスが必要です。上で確認してください。",
  "A letter a day about what waits": "未読のまとめメール（1日1通）",
  "Once a day at most, and only when something is unread: how much, in which rooms, and the way there. Nothing of what was said is in the letter.":
    "多くても1日1回、未読があるときだけ送ります。件数、ルーム、そこへのリンクをお知らせします。メッセージの内容はメールに含まれません。",
  "Once a day at most, when something is unread. It needs a confirmed address: confirm yours above.":
    "多くても1日1回、未読があるときに送ります。確認済みのメールアドレスが必要です。上で確認してください。",
  "Not to be rung": "おやすみモード",
  "Between these hours, every day, nothing rings and no letter is written: what is said is still counted and waits for you. The hours are read on the clock of the place you name.":
    "毎日この時間帯は、通知もメールも届きません。その間のメッセージは未読として数えられ、あとで読めます。時刻は、指定したタイムゾーンで判断されます。",
  From: "開始",
  To: "終了",
  "Where you are": "タイムゾーン",
  "And right now": "いまから",
  "ring again": "通知を再開",
  "ring as usual": "通常どおり通知",
  "quiet for an hour": "1時間通知しない",
  "quiet for two hours": "2時間通知しない",
  "quiet for eight hours": "8時間通知しない",
  "quiet for a day": "1日通知しない",
  "You asked for quiet, and it is on now.": "通知の一時停止が有効になっています。",
  "The language piazza speaks to you in. What people write is theirs, in theirs.":
    "piazza の表示に使う言語です。ほかの人が書いたメッセージは、書かれた言語のまま表示されます。",
  "as your browser asks": "ブラウザーの設定に合わせる",
  "The hour of the square": "画面の時間帯",
  "It follows the clock on your wall, unless you would rather it always be one hour.":
    "現地の時刻に合わせて変わります。いつも同じ時間帯に固定することもできます。",
  "Signed in somewhere you should not be?": "心当たりのないログインがありますか？",
  "Sign every other browser out. This one stays.": "ほかのブラウザーをすべてログアウトします。このブラウザーはそのままです。",
  "Done. Only this browser is signed in.": "完了しました。ログインしているのはこのブラウザーだけです。",
  "Sign the others out": "ほかのブラウザーをログアウト",

  // you: the second step, and where you are signed in
  "A second step at sign-in": "2段階認証",
  "It is on. These ten codes are for the day the phone is not with you: each signs you in once, in place of the app's digits. Keep them somewhere that is not this computer. They are shown now and never again.":
    "有効になりました。この10個のコードは、スマートフォンが手元にないときのためのものです。アプリの数字の代わりに、それぞれ1回だけログインに使えます。このコンピューター以外の場所に保管してください。表示されるのは今回だけです。",
  "Recovery codes": "リカバリーコード",
  "I have kept them": "控えました",
  "On: after your password, the six digits your authenticator app shows are asked. Turning it off takes your password.":
    "有効：パスワードのあとに、認証アプリに表示される6桁の数字の入力が求められます。無効にするにはパスワードが必要です。",
  "Turn it off": "無効にする",
  "In your authenticator app, add an account by scanning this code, by {link}, or by typing this key:":
    "認証アプリで、この QR コードを読み取るか、{link}を開くか、次のキーを入力してアカウントを追加してください：",
  "QR code to scan with your authenticator app": "認証アプリで読み取る QR コード",
  "This server asks for it: once it is off, you set it up again before anything else opens.": "このサーバーでは2段階認証が必須です。無効にすると、再設定するまでほかの操作はできません。",
  "Set up your second step": "2段階認証を設定する",
  "This server asks every account for a second step at sign-in. Set yours up to go on: until then, nothing else here opens.":
    "このサーバーでは、すべてのアカウントにログイン時の2段階認証が必要です。続けるには設定してください。設定が済むまで、ほかのページは開けません。",
  "This server asks its admins for a second step at sign-in. Set yours up to go on: until then, nothing else here opens.":
    "このサーバーでは、管理者にログイン時の2段階認証が必要です。続けるには設定してください。設定が済むまで、ほかのページは開けません。",
  "this link": "このリンク",
  "The six digits it shows now": "いま表示されている6桁の数字",
  "Turn it on": "有効にする",
  "Other browsers you are signed in with will be signed out.": "ログイン中のほかのブラウザーは、ログアウトされます。",
  "Off: your password alone signs you in. With a second step, whoever learns the password still needs your phone. It works with any authenticator app.":
    "無効：パスワードだけでログインできます。2段階認証を有効にすると、パスワードを知られても、スマートフォンがなければログインできません。どの認証アプリでも使えます。",
  "Set it up": "設定する",
  "{browser} on {system}": "{system} の {browser}",
  "a browser that does not say": "不明なブラウザー",
  "Where you are signed in": "ログイン中のブラウザー",
  "this one": "このブラウザー",
  "signed in {when}": "ログイン：{when}",
  "last here {when}": "最終アクセス：{when}",
  "yes, sign it out": "はい、ログアウトさせる",
  "sign it out": "ログアウトさせる",

  // you: your data
  "Your data": "自分のデータ",
  "Take a copy": "コピーを取得",
  "Your profile, the workspaces you are in and every message you wrote, as one JSON file.":
    "プロフィール、参加しているワークスペース、自分が書いたすべてのメッセージを、1つの JSON ファイルにまとめます。",
  Download: "ダウンロード",
  "Delete your account": "アカウントを削除",
  'Your account, your profile and your place in every workspace go, and so do the workspaces only you are in. What you said in rooms other people still read stays, signed "deleted user". There is no undo.':
    "アカウント、プロフィール、各ワークスペースへの参加がすべて失われ、自分しかいないワークスペースも削除されます。ほかの人が読めるルームに書いたメッセージは、「deleted user」の名前で残ります。元には戻せません。",
  "I want to delete it": "削除に進む",
  'Type "delete" to confirm': "確認のため「delete」と入力してください",
  'type "delete" to confirm': "確認のため「delete」と入力してください",
  "Delete my account for good": "アカウントを完全に削除",

  // the instance's admin page
  "this instance": "このインスタンス",
  people: "ユーザー",
  workspaces: "ワークスペース",
  messages: "メッセージ",
  files: "ファイル",
  "Accounts: {state}": "アカウント作成：{state}",
  "anybody may create one": "誰でも作成可能",
  "by invite link only": "招待リンクのみ",
  closed: "受付終了",
  "Mail: {state}": "メール：{state}",
  on: "有効",
  "off - resets are handed over as links, from this page": "無効（パスワード再設定は、このページで作成したリンクを直接渡します）",
  "Attempt limits: {state}": "試行回数の制限：{state}",
  "off - switch RATE_LIMITS back on before anybody else can reach this server":
    "無効（ほかの人がこのサーバーにアクセスできるようになる前に、RATE_LIMITS を有効に戻してください）",
  "Suspended accounts: {n}": "停止中のアカウント：{n}",
  "Second step at sign-in: {state}": "2段階認証：{state}",
  "asked of every account": "すべてのアカウントに必須",
  "asked of instance admins": "インスタンスの管理者に必須",
  "each account decides for itself": "各アカウントの任意",
  "accounts without one: {n}": "未設定のアカウント：{n}件",
  "After {sso}: {state}": "{sso} でのログイン後：{state}",
  "piazza asks for its own second step too": "piazza の2段階認証も求める",
  "the second step is left to the sign-in service: piazza asks for none": "2段階認証はログインサービスに任せ、piazza では求めない",
  "A reset link for @{username}.": "@{username} のパスワード再設定リンクです。",
  "Hand it over yourself: it works once, for a day, and whoever holds it sets the password.":
    "直接渡してください。1回だけ、1日間有効で、リンクを持っている人がパスワードを設定できます。",
  "Reset link": "再設定リンク",
  "What to look at": "表示する項目",
  People: "ユーザー",
  "What was done": "操作の記録",
  "Nothing earlier.": "これより前のものはありません。",
  "Nothing has been done from this page yet.": "このページからの操作はまだありません。",
  "What admins did from this page, newest first. Actions are recorded, never what anybody said.":
    "管理者がこのページで行った操作を、新しい順に表示します。記録されるのは操作だけで、誰かが書いた内容は記録されません。",
  Earlier: "以前の分を表示",
  "A name, a username or an address": "名前、ユーザー名、メールアドレス",
  "A name or an address": "名前またはアドレス",
  Find: "検索",
  "Nothing by that name.": "該当するものがありません。",
  "{shown} earlier, of {total}.": "全{total}件中、以前の{shown}件。",
  "The latest {shown} of {total}.": "全{total}件中、最新の{shown}件。",
  "{total} in all.": "全{total}件。",
  "(you)": "（自分）",
  suspended: "停止中",
  "(not confirmed)": "（未確認）",
  "since {when}": "登録：{when}",
  "1 workspace": "ワークスペース1件",
  "{n} workspaces": "ワークスペース{n}件",
  "1 message": "メッセージ1件",
  "{n} messages": "メッセージ{n}件",
  "reset link": "再設定リンク",
  "yes, remove admin": "はい、管理者から外す",
  "yes, make admin": "はい、管理者にする",
  "remove admin": "管理者から外す",
  "make admin": "管理者にする",
  "let back in": "停止を解除",
  "yes, suspend": "はい、停止する",
  suspend: "停止",
  "yes: they lost the phone and the codes": "はい（スマートフォンもコードも紛失したため）",
  "second step off": "2段階認証を無効化",
  "yes, delete the account": "はい、アカウントを削除する",
  delete: "削除",
  "owned by {owners}": "オーナー：{owners}",
  "owned by nobody": "オーナーなし",
  "{n} people": "{n}人",
  "{size} of files": "ファイル {size}",
  "last word {when}": "最終メッセージ：{when}",
  "silent so far": "メッセージなし",
  "yes, delete it and its files": "はい、ファイルごと削除する",
  "Suspended: signed out everywhere, and kept out.": "停止しました。すべてのブラウザーからログアウトされ、ログインできなくなります。",
  "Let back in.": "停止を解除しました。",
  "They are an instance admin now.": "インスタンスの管理者になりました。",
  "No longer an instance admin.": "インスタンスの管理者ではなくなりました。",
  "Their second step is off: the password alone signs them in, until they set it up again.":
    "2段階認証を無効にしました。本人が再設定するまで、パスワードだけでログインできます。",
  "Account deleted.": "アカウントを削除しました。",
  "Workspace deleted, with its rooms and files.": "ワークスペースを、ルームとファイルごと削除しました。",

  // a guest's invite, with a last day
  "You would join as {role} until {date}, and see the rooms you are let into.": "{role} として {date} まで参加し、招き入れられたルームを見ることになります。",
};
