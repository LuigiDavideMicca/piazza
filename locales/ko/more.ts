// Korean: the sections of the sidebar, drafts that follow a person to their other devices, and the statistics of a workspace
export const more: Record<string, string> = {
  // refusals
  "a section's name is 1 to 40 characters": "섹션 이름은 1~40자여야 해요",
  "up to 50 sections in a workspace": "워크스페이스 하나에 섹션은 최대 50개까지 만들 수 있어요",
  "you have a section by that name already": "같은 이름의 섹션이 이미 있어요",
  "could not read your sections": "섹션을 불러오지 못했어요",
  "no such section": "섹션을 찾을 수 없어요",
  "could not read the draft": "임시 저장된 글을 불러오지 못했어요",
  "could not save the draft": "임시 저장하지 못했어요",
  "you keep your drafts on this device only: Settings says so": "임시 저장 글을 이 기기에만 보관하도록 설정되어 있어요. 설정을 확인해 주세요",
  "thread must be a number": "스레드 ID는 숫자여야 해요",
  "the message answered is not in this room": "답글을 달려는 메시지가 이 채널에 없어요",
  "could not read the statistics": "통계를 불러오지 못했어요",
  '"day" or "week"': "\"day\" 또는 \"week\" 중 하나여야 해요",
  '"periods" or "rooms"': "\"periods\" 또는 \"rooms\" 중 하나여야 해요",
  "a day written as 2026-12-31": "날짜는 2026-12-31 형식으로 입력해 주세요",
  "a range of up to two years, its first day before its last": "기간은 최대 2년이며, 시작일이 종료일보다 앞서야 해요",

  // the sections of the sidebar
  "Name of the section": "섹션 이름",
  "Options of the section {section}": "{section} 섹션 옵션",
  "Move up": "위로 이동",
  "Move down": "아래로 이동",
  "yes, delete it: its rooms go back where they were": "네, 삭제할게요. 안에 있던 채널은 원래 자리로 돌아가요",
  "Delete the section": "섹션 삭제",
  "Drag a room here, or move it from its header.": "채널을 여기로 끌어 오거나, 채널 상단에서 옮기세요.",
  "Move a room here from its header.": "채널 상단에서 여기로 옮기세요.",
  "Name of the new section": "새 섹션 이름",
  "New section": "새 섹션",
  "Clients, Team…": "고객, 팀…",
  Cancel: "취소",
  "The section of your sidebar {room} is in": "{room} 채널이 속한 사이드바 섹션",
  "in no section": "섹션 없음",

  // drafts
  "Keep drafts on this device only": "임시 저장 글을 이 기기에만 보관",
  "What you start writing stays in the browser you write it in, and nowhere else. Another device does not see it.":
    "쓰기 시작한 글은 지금 쓰고 있는 브라우저에만 남고, 다른 곳에는 저장되지 않아요. 다른 기기에서는 보이지 않아요.",
  "What you start writing is kept for you on this server, so that you can finish it on another device. Only you can read it; it goes when you send it, and after {n} days untouched.":
    "쓰기 시작한 글은 이 서버에 보관되어 다른 기기에서 이어 쓸 수 있어요. 나만 읽을 수 있고, 보내거나 {n}일 동안 손대지 않으면 사라져요.",
  "Your profile, the workspaces you are in, every message you wrote, the sections of your sidebar and your drafts, as one JSON file.":
    "프로필, 속한 워크스페이스, 내가 쓴 모든 메시지, 사이드바 섹션과 임시 저장 글을 하나의 JSON 파일로.",

  // statistics
  Statistics: "통계",
  "How {workspace} is used, in counts: what was written and sent, by how many people, and how it grows.":
    "{workspace} 워크스페이스가 얼마나 쓰이는지 숫자로 보여 줘요. 무엇을 쓰고 보냈는지, 몇 명이 참여했는지, 얼마나 커 가는지요.",
  "{title}: {last} at the end of the range, at most {most}.": "{title}: 기간 마지막 값 {last}, 최대 {most}.",
  "{title}: {sum} over {n} periods, at most {most} in one.": "{title}: {n}개 구간 합계 {sum}, 구간당 최대 {most}.",
  "fewer than {n}": "{n} 미만",
  "Dashed: fewer than {n}, held back so that nobody can be picked out.": "점선: {n} 미만이라 누구인지 드러나지 않도록 숨긴 값이에요.",
  "30 days": "30일",
  "90 days": "90일",
  "A year": "1년",
  Accounts: "계정",
  "People who wrote": "글을 쓴 사람 수",
  "each person once, in however many workspaces": "몇 개의 워크스페이스에 있든 한 사람은 한 번만",
  "Files sent": "보낸 파일",
  "Size of all files sent": "보낸 모든 파일의 크기",
  "Voice messages": "음성 메시지",
  Calls: "통화",
  By: "단위",
  day: "일",
  week: "주",
  "Counts only: nobody's own messages, no list of who wrote most, nothing that was said. Where fewer than {n} people wrote in a room on a day, nothing of what happened there is shown, and it is left out of every total. Days are in UTC, and counted every hour.":
    "숫자만 보여 줘요. 개인의 메시지도, 누가 가장 많이 썼는지 목록도, 오간 내용도 없어요. 어느 날 한 채널에서 글을 쓴 사람이 {n}명 미만이면 그 채널의 그날 기록은 전혀 표시되지 않고, 어떤 합계에도 포함되지 않아요. 날짜는 UTC 기준이며 매시간 집계돼요.",
  "Nothing counted in this range yet. The first count is made within an hour of the start.": "이 기간에는 아직 집계된 것이 없어요. 첫 집계는 시작 후 1시간 안에 이루어져요.",
  "The same numbers as a table": "같은 숫자를 표로 보기",
  "By {period}": "{period} 단위",
  "Week of": "주 시작일",
  Day: "날짜",
  "New accounts": "새 계정",
  Joined: "참여",
  "By workspace": "워크스페이스별",
  "By room": "채널별",
  "The workspaces where something was written in the range, the busiest first.": "이 기간에 글이 작성된 워크스페이스, 가장 활발한 순.",
  "Public rooms by name. Private rooms are counted together, and so are conversations: none of them is named here.":
    "공개 채널은 이름으로 보여 줘요. 비공개 채널과 대화는 각각 하나로 합쳐 세고, 여기서는 이름을 표시하지 않아요.",
  "Nothing was written in the range.": "이 기간에는 작성된 글이 없어요.",
  "a room since deleted": "삭제된 채널",
  "Private rooms, together": "비공개 채널(합계)",
  "Conversations, together": "대화(합계)",
  "Download as CSV": "CSV로 다운로드",
  "The workspaces as CSV": "워크스페이스를 CSV로",
  "The rooms as CSV": "채널을 CSV로",

  // the privacy page
  "Your drafts": "임시 저장 글",
  "{label}: what you have started writing in a room or a thread and not sent yet, so that you can finish it on another device: words only, never a file. Only you can read it. It goes when you send it, when you can no longer read the room, and after {n} days untouched. If you choose in your settings to keep drafts on your device only, it never reaches this server.":
    "{label}: 채널이나 스레드에서 쓰기 시작했지만 아직 보내지 않은 글로, 다른 기기에서 이어 쓸 수 있도록 보관합니다. 텍스트만 보관하며 파일은 절대 보관하지 않습니다. 나만 읽을 수 있습니다. 글을 보내거나, 그 채널을 더 이상 읽을 수 없게 되거나, {n}일 동안 손대지 않으면 삭제됩니다. 설정에서 임시 저장 글을 내 기기에만 보관하도록 선택하면 이 서버로 전송되지 않습니다.",
  "How you arranged your sidebar": "사이드바를 정리한 방식",
  "{label}: the sections you made of it and the rooms in each. Only you see them, and they are in your copy of your data.":
    "{label}: 내가 만든 섹션과 각 섹션의 채널. 나만 볼 수 있으며, 내 데이터 사본에 포함됩니다.",
  "A copy of a draft is kept on this server too, for your other devices, unless you choose otherwise in your settings; signing out forgets the drafts this browser kept.":
    "설정에서 다르게 고르지 않는 한, 다른 기기를 위해 임시 저장 글의 사본이 이 서버에도 보관됩니다. 로그아웃하면 이 브라우저에 보관된 임시 저장 글은 지워집니다.",
  "A workspace's owners and admins see statistics of it, which are counts: messages, files, calls and members by day or week, and by public room. They never say who wrote what or how much any one person wrote, and a count among fewer than {n} people is held back, and left out of every total.":
    "워크스페이스의 소유자와 관리자는 그 워크스페이스의 통계를 볼 수 있습니다. 통계는 숫자뿐입니다: 일별 또는 주별, 그리고 공개 채널별 메시지, 파일, 통화, 멤버 수. 누가 무엇을 썼는지, 한 사람이 얼마나 썼는지는 절대 보여 주지 않으며, {n}명 미만에게서 나온 숫자는 표시하지 않고 어떤 합계에도 포함하지 않습니다.",

  // the security log
  "downloaded the statistics": "통계 다운로드",
};
