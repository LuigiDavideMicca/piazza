// Korean: talking aloud - a call in a room, its stage and what it says when something goes wrong
export const voice: Record<string, string> = {
  "Show the call": "통화 보기",
  "Join the call": "통화 참여",
  "Start a call": "통화 시작",
  "Talk aloud: call {name}": "말로 이야기하기: {name} 님에게 전화 걸기",
  "Talk aloud: start a call in this room": "말로 이야기하기: 이 채널에서 통화 시작",
  "A call is on here": "여기서 통화가 진행 중이에요",
  "1 in the call": "통화 중 1명",
  "{n} in the call": "통화 중 {n}명",
  "It is full: {n} people at most.": "자리가 다 찼어요. 최대 {n}명까지 참여할 수 있어요.",
  "Started a call. It is on now.": "통화를 시작했어요. 지금 진행 중이에요.",
  "Started a call that nobody joined.": "통화를 시작했지만 아무도 참여하지 않았어요.",
  "Started a call. It lasted {time}, with up to {n} people.": "통화를 시작했어요. {time} 동안 이어졌고, 가장 많을 때 {n}명이 함께했어요.",
  "{name}'s screen": "{name} 님의 화면",
  "muted": "음소거됨",
  "connecting…": "연결 중…",
  "reconnecting…": "다시 연결 중…",
  "could not connect": "연결하지 못했어요",
  "What you are sending": "내가 보내고 있는 것",
  "Your microphone is on": "내 마이크가 켜져 있어요",
  "You are muted": "내 마이크가 음소거되어 있어요",
  "Your camera is on": "내 카메라가 켜져 있어요",
  "You are sharing your screen": "내 화면을 공유하고 있어요",
  "Microphone and camera": "마이크 및 카메라",
  "Microphone": "마이크",
  "the browser's choice": "브라우저 선택에 따름",
  "Camera": "카메라",
  "Sound and picture go from browser to browser, encrypted between them. The server does not receive them, and nothing is recorded.":
    "소리와 영상은 브라우저에서 브라우저로 전달되고, 두 브라우저 사이에서 암호화돼요. 서버는 이를 받지 않고, 아무것도 녹음·녹화되지 않아요.",
  "A call holds up to {n} people: every browser sends to every other. A larger call needs a media server, which this piazza does not have.":
    "통화에는 최대 {n}명까지 참여할 수 있어요. 모든 브라우저가 다른 모든 브라우저에 보내기 때문이에요. 인원이 더 많은 통화에는 미디어 서버가 필요한데, 이 piazza에는 미디어 서버가 없어요.",
  "Mute your microphone": "마이크 음소거",
  "Unmute your microphone": "마이크 음소거 해제",
  "Turn your camera off": "카메라 끄기",
  "Turn your camera on": "카메라 켜기",
  "Stop sharing your screen": "화면 공유 중지",
  "Share your screen": "화면 공유",
  "Leave the call": "통화 나가기",
  "Talking aloud": "말로 이야기하는 중",
  "Make the call small": "통화 창 작게 보기",
  "Joining the call…": "통화에 참여하는 중…",
  "Waiting for an answer…": "응답을 기다리는 중…",
  "Nobody else is here yet. Whoever reads the room can join.":
    "아직 다른 사람이 없어요. 이 채널을 읽을 수 있는 사람은 누구나 참여할 수 있어요.",
  "Your browser and theirs could not reach each other. A call goes from browser to browser, and some networks do not let that through.":
    "내 브라우저와 상대방의 브라우저가 서로 연결되지 못했어요. 통화는 브라우저에서 브라우저로 전달되는데, 일부 네트워크는 이를 통과시키지 않아요.",
  "This server has no relay for such networks.": "이 서버에는 그런 네트워크를 위한 중계 서버가 없어요.",
  "Open the call": "통화 열기",
  "{name} is calling you": "{name} 님에게서 전화가 왔어요",
  "Not now": "나중에",
  "You are no longer in this room, so you left its call.": "이제 이 채널에 참여하고 있지 않아서 이 채널의 통화에서 나갔어요.",
  "You joined this call from another tab or device.": "다른 탭이나 기기에서 이 통화에 참여했어요.",
  "The call was cut off: the server lost it, as happens when it restarts. Start it again.":
    "통화가 끊겼어요. 서버가 다시 시작될 때처럼 서버에서 통화 정보가 사라졌어요. 통화를 다시 시작해 주세요.",
  "The browser was not allowed to use the microphone. You can listen, and nobody hears you. Allow the microphone for this site in the browser, then press the microphone button.":
    "브라우저에 마이크 사용이 허용되지 않았어요. 들을 수는 있지만, 내 목소리는 아무에게도 들리지 않아요. 브라우저에서 이 사이트의 마이크를 허용한 다음 마이크 버튼을 눌러 주세요.",
  "No microphone was found. You can listen, and nobody hears you.": "마이크를 찾지 못했어요. 들을 수는 있지만, 내 목소리는 아무에게도 들리지 않아요.",
  "The microphone and the camera need a secure connection (https), which this page does not have. You can listen, and nobody hears you.":
    "마이크와 카메라에는 보안 연결(https)이 필요한데, 이 페이지는 보안 연결이 아니에요. 들을 수는 있지만, 내 목소리는 아무에게도 들리지 않아요.",
  "You are already in a call. Leave it first.": "이미 통화 중이에요. 먼저 그 통화에서 나가 주세요.",
  "This browser cannot make calls.": "이 브라우저에서는 통화할 수 없어요.",
  "This call is full: {n} people is the most a call holds here. A larger call needs a media server, which this piazza does not have.":
    "이 통화는 자리가 다 찼어요. 여기서는 통화 하나에 최대 {n}명까지 참여할 수 있어요. 인원이 더 많은 통화에는 미디어 서버가 필요한데, 이 piazza에는 미디어 서버가 없어요.",
  "Could not join the call.": "통화에 참여하지 못했어요.",
  "The server stopped hearing from this browser, and you left the call.":
    "서버가 이 브라우저로부터 더 이상 신호를 받지 못해서 통화에서 나갔어요.",
  "They cannot talk right now.": "상대방이 지금은 통화할 수 없어요.",
  "The browser was not allowed to use the camera. Allow it for this site in the browser, then press the camera button.":
    "브라우저에 카메라 사용이 허용되지 않았어요. 브라우저에서 이 사이트의 카메라를 허용한 다음 카메라 버튼을 눌러 주세요.",
  "No camera was found.": "카메라를 찾지 못했어요.",
  "Somebody is already sharing a screen: one at a time.": "이미 다른 사람이 화면을 공유하고 있어요. 화면 공유는 한 번에 한 명만 할 수 있어요.",
  "The screen was not shared.": "화면이 공유되지 않았어요.",
  "{label}: who started it, in which room, when it began and ended, and how many people were in it at most. It is kept with the line the call leaves in the room, and deleted with that line. Who else joined is held in memory while the call lasts and is never written down.":
    "{label}: 누가 시작했는지, 어느 채널에서였는지, 언제 시작하고 끝났는지, 가장 많을 때 몇 명이 참여했는지. 통화가 채널에 남기는 한 줄과 함께 보관되고, 그 줄과 함께 삭제됩니다. 그 밖에 누가 참여했는지는 통화가 이어지는 동안에만 메모리에 있고, 어디에도 기록되지 않습니다.",
  "That a call took place": "통화가 있었다는 사실",
  "{label} never reaches this server: sound, picture and a shared screen go from browser to browser, encrypted between them (DTLS-SRTP). Nothing is recorded.":
    "{label}은 이 서버에 전혀 전달되지 않습니다. 소리, 영상, 공유된 화면은 브라우저에서 브라우저로 전달되고, 두 브라우저 사이에서 암호화됩니다(DTLS-SRTP). 아무것도 녹음·녹화되지 않습니다.",
  "What is said and shown in a call": "통화에서 말하고 보여 주는 내용",
  "{label}: to connect, the browsers in a call tell each other the network addresses they can be reached at. Those pass through this server, which hands them on and does not keep them, and the browsers of the other people in the call receive them.":
    "{label}: 연결하기 위해, 통화에 참여한 브라우저들은 자신에게 연결할 수 있는 네트워크 주소를 서로 알려 줍니다. 이 주소는 이 서버를 거쳐 가며, 서버는 주소를 전달만 하고 보관하지 않습니다. 통화에 참여한 다른 사람들의 브라우저가 이 주소를 받습니다.",
  "Network addresses in a call": "통화 중의 네트워크 주소",
  "When you join a call, your browser asks a STUN server chosen by whoever runs this server which address it is seen at. That server sees your address, and nothing of the call.":
    "통화에 참여하면, 내 브라우저는 이 서버의 운영자가 선택한 STUN 서버에 자신이 어떤 주소로 보이는지 물어봅니다. 그 STUN 서버는 내 주소를 볼 수 있지만, 통화의 내용은 전혀 볼 수 없습니다.",
  "A call between browsers that cannot reach each other directly goes through a relay (TURN) set up for this server. It sees the addresses of the two browsers and how much passes between them. What passes is encrypted between the browsers: the relay cannot hear or see it.":
    "서로 직접 연결할 수 없는 브라우저 사이의 통화는 이 서버용으로 설정된 중계 서버(TURN)를 거칩니다. 중계 서버는 두 브라우저의 주소와 그 사이를 오가는 데이터의 양을 볼 수 있습니다. 오가는 내용은 브라우저 사이에서 암호화되어 있어, 중계 서버는 이를 듣거나 볼 수 없습니다.",
  "Take the call": "받기",
};
