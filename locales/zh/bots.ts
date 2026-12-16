// the stream of events a token listens on, and the api's reference (0.8)
export const bots: Record<string, string> = {
  "A token can also listen: {stream} sends what happens in the rooms it reads, as it happens. Every route, and which of them a token reaches, is in {reference}; this server gives the same as {spec}.":
    "令牌还可以监听：{stream} 会实时发送它能阅读的频道里发生的事情。每个接口，以及令牌能访问哪些，都写在 {reference} 里；此服务器也以 {spec} 的形式提供同样的内容。",
  "the api's reference":
    "api 参考文档",
  "the stream of events is for a token: a page hears its rooms on its own socket":
    "事件流是给令牌用的：页面通过自己的 socket 接收频道动态",
  "ask for events the stream sends, by name, separated by commas":
    "请按名称列出事件流会发送的事件，用逗号分隔",
  "that is as many streams as a token, or an account, holds at once: close one first":
    "一个令牌或一个账户同时能保持的事件流已经到上限了：请先关闭一个",
  "A bot of the workspace, and a script somebody runs with a token of their own, may listen to the rooms they can read as things happen there: the messages, the reactions and, when it asks for them, who is typing and who is around - what that bot or that person would see on the page, and only while they may see it. Nothing more is kept for them.":
    "工作区的机器人，以及有人用自己的令牌运行的脚本，可以在频道里发生事情时实时收听它们能阅读的频道：消息、回应，以及在它请求时，谁正在输入、谁在线——也就是那个机器人或那个人在页面上会看到的内容，并且仅限于它仍有权看到的时候。不会为它们额外保存任何东西。",
};
