// the stream of events a token listens on, and the api's reference (0.8)
export const bots: Record<string, string> = {
  "A token can also listen: {stream} sends what happens in the rooms it reads, as it happens. Every route, and which of them a token reaches, is in {reference}; this server gives the same as {spec}.":
    "토큰으로 이벤트를 받을 수도 있어요. {stream} 경로는 토큰이 읽을 수 있는 채널에서 일어나는 일을 바로바로 보내요. 모든 경로와 그중 토큰으로 쓸 수 있는 경로는 {reference}에 있고, 같은 내용을 {spec} 형식으로도 제공해요.",
  "the api's reference":
    "API 레퍼런스",
  "the stream of events is for a token: a page hears its rooms on its own socket":
    "이벤트 스트림은 토큰용이에요. 페이지는 자체 소켓으로 채널 소식을 받아요",
  "ask for events the stream sends, by name, separated by commas":
    "스트림이 보내는 이벤트를 이름으로, 쉼표로 구분해 요청해 주세요",
  "that is as many streams as a token, or an account, holds at once: close one first":
    "토큰 하나, 또는 계정 하나가 동시에 열 수 있는 스트림을 모두 쓰고 있어요. 먼저 하나를 닫아 주세요",
  "A bot of the workspace, and a script somebody runs with a token of their own, may listen to the rooms they can read as things happen there: the messages, the reactions and, when it asks for them, who is typing and who is around - what that bot or that person would see on the page, and only while they may see it. Nothing more is kept for them.":
    "워크스페이스의 봇과, 누군가 자기 토큰으로 실행하는 스크립트는 읽을 수 있는 채널에서 일어나는 일을 실시간으로 들을 수 있어요. 메시지, 반응, 그리고 요청하면 누가 입력 중인지와 누가 있는지까지요. 그 봇이나 그 사람이 페이지에서 볼 수 있는 것과 같고, 볼 수 있는 동안에만이에요. 그 밖에는 아무것도 따로 보관하지 않아요.",
};
