// the stream of events a token listens on, and the api's reference (0.8)
export const bots: Record<string, string> = {
  "A token can also listen: {stream} sends what happens in the rooms it reads, as it happens. Every route, and which of them a token reaches, is in {reference}; this server gives the same as {spec}.":
    "トークンは聞くこともできます。{stream} は、読めるルームで起きたことを起きたその時に送ります。すべてのルートと、そのうちトークンが届くものは {reference} にあります。このサーバーは同じ内容を {spec} としても提供しています。",
  "the api's reference":
    "api リファレンス",
  "the stream of events is for a token: a page hears its rooms on its own socket":
    "イベントのストリームはトークン用です。ページは自分のソケットでルームの動きを受け取ります",
  "ask for events the stream sends, by name, separated by commas":
    "ストリームが送るイベントを、名前でカンマ区切りで指定してください",
  "that is as many streams as a token, or an account, holds at once: close one first":
    "1つのトークン、または1つのアカウントが同時に開けるストリームの上限です。先に1つ閉じてください",
  "A bot of the workspace, and a script somebody runs with a token of their own, may listen to the rooms they can read as things happen there: the messages, the reactions and, when it asks for them, who is typing and who is around - what that bot or that person would see on the page, and only while they may see it. Nothing more is kept for them.":
    "ワークスペースのボットや、誰かが自分のトークンで動かすスクリプトは、読めるルームで起きていることをその場で聞くことができます。メッセージ、リアクション、そして求めた場合は誰が入力中か、誰がいるか。これはそのボットやその人がページで見られるものと同じで、見られる間に限られます。それ以上のものは何も保存されません。",
};
