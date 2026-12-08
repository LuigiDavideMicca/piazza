// Chinese: the sections of the sidebar, drafts that follow a person to their other devices, and the statistics of a workspace
export const more: Record<string, string> = {
  // refusals
  "a section's name is 1 to 40 characters": "分组名称为 1 到 40 个字符",
  "up to 50 sections in a workspace": "一个工作区最多 50 个分组",
  "you have a section by that name already": "你已经有一个同名的分组",
  "could not read your sections": "无法读取你的分组",
  "no such section": "没有这个分组",
  "could not read the draft": "无法读取草稿",
  "could not save the draft": "无法保存草稿",
  "you keep your drafts on this device only: Settings says so": "你已在设置中选择只在此设备上保存草稿",
  "thread must be a number": "话题必须是数字",
  "the message answered is not in this room": "你回复的消息不在这个频道中",
  "could not read the statistics": "无法读取统计数据",
  '"day" or "week"': '"day" 或 "week"',
  '"periods" or "rooms"': '"periods" 或 "rooms"',
  "a day written as 2026-12-31": "日期格式须为 2026-12-31",
  "a range of up to two years, its first day before its last": "范围最长两年，且开始日期须早于结束日期",

  // the sections of the sidebar
  "Name of the section": "分组名称",
  "Options of the section {section}": "分组 {section} 的选项",
  "Move up": "上移",
  "Move down": "下移",
  "yes, delete it: its rooms go back where they were": "是，删除：其中的频道会回到原来的位置",
  "Delete the section": "删除分组",
  "Drag a room here, or move it from its header.": "把频道拖到这里，或通过频道顶部栏移到这里。",
  "Move a room here from its header.": "通过频道顶部栏把频道移到这里。",
  "Name of the new section": "新分组的名称",
  "New section": "新建分组",
  "Clients, Team…": "客户、团队…",
  Cancel: "取消",
  "The section of your sidebar {room} is in": "{room} 在侧边栏中所在的分组",
  "in no section": "不在任何分组",

  // drafts
  "Keep drafts on this device only": "只在此设备上保存草稿",
  "What you start writing stays in the browser you write it in, and nowhere else. Another device does not see it.":
    "你开始写的内容只保留在当前浏览器中，不会存到别处。其他设备看不到。",
  "What you start writing is kept for you on this server, so that you can finish it on another device. Only you can read it; it goes when you send it, and after {n} days untouched.":
    "你开始写的内容会为你保存在此服务器上，方便你在另一台设备上写完。只有你能读到；发送后或 {n} 天未改动后即删除。",
  "Your profile, the workspaces you are in, every message you wrote, the sections of your sidebar and your drafts, as one JSON file.":
    "你的个人资料、你所在的工作区、你写的每条消息、侧边栏的分组和你的草稿，合成一个 JSON 文件。",

  // statistics
  Statistics: "统计",
  "How {workspace} is used, in counts: what was written and sent, by how many people, and how it grows.":
    "{workspace} 的使用情况，只有数字：写了和发了什么、有多少人参与、以及如何增长。",
  "{title}: {last} at the end of the range, at most {most}.": "{title}：范围结束时为 {last}，最多 {most}。",
  "{title}: {sum} over {n} periods, at most {most} in one.": "{title}：{n} 个时段共 {sum}，单个时段最多 {most}。",
  "fewer than {n}": "少于 {n}",
  "Dashed: fewer than {n}, held back so that nobody can be picked out.": "虚线：少于 {n}，为避免识别出具体的人而隐藏。",
  "30 days": "30 天",
  "90 days": "90 天",
  "A year": "一年",
  Accounts: "账号",
  "People who wrote": "发言人数",
  "each person once, in however many workspaces": "每人只计一次，不论在多少个工作区",
  "Files sent": "发送的文件",
  "Size of all files sent": "已发送文件的总大小",
  "Voice messages": "语音消息",
  Calls: "通话",
  By: "按",
  day: "天",
  week: "周",
  "Counts only: nobody's own messages, no list of who wrote most, nothing that was said. Where fewer than {n} people wrote in a room on a day, nothing of what happened there is shown, and it is left out of every total. Days are in UTC, and counted every hour.":
    "只有计数：没有任何人的消息，没有谁发言最多的排行，也没有说过的内容。某一天某个频道里发言少于 {n} 人时，那里发生的一切都不会显示，也不计入任何总数。日期按 UTC 计算，每小时统计一次。",
  "Nothing counted in this range yet. The first count is made within an hour of the start.": "这个范围内还没有统计数据。首次统计会在启动后一小时内完成。",
  "The same numbers as a table": "以表格查看同样的数字",
  "By {period}": "按{period}",
  "Week of": "周起始日",
  Day: "日期",
  "New accounts": "新账号",
  Joined: "新加入",
  "By workspace": "按工作区",
  "By room": "按频道",
  "The workspaces where something was written in the range, the busiest first.": "这个范围内有人发言的工作区，最活跃的在前。",
  "Public rooms by name. Private rooms are counted together, and so are conversations: none of them is named here.":
    "公开频道按名称列出。私密频道合并计算，私信也一样：这里不会列出它们的名字。",
  "Nothing was written in the range.": "这个范围内没有人发言。",
  "a room since deleted": "已删除的频道",
  "Private rooms, together": "私密频道（合计）",
  "Conversations, together": "私信（合计）",
  "Download as CSV": "下载 CSV",
  "The workspaces as CSV": "工作区 CSV",
  "The rooms as CSV": "频道 CSV",

  // the privacy page
  "Your drafts": "你的草稿",
  "{label}: what you have started writing in a room or a thread and not sent yet, so that you can finish it on another device: words only, never a file. Only you can read it. It goes when you send it, when you can no longer read the room, and after {n} days untouched. If you choose in your settings to keep drafts on your device only, it never reaches this server.":
    "{label}：你在频道或话题中开始写但还没发送的内容，方便你在另一台设备上写完：只有文字，从不包括文件。只有你能读到。发送后、你不再能访问该频道时、或 {n} 天未改动后即删除。如果你在设置中选择只在自己的设备上保存草稿，草稿就不会上传到此服务器。",
  "How you arranged your sidebar": "你的侧边栏布局",
  "{label}: the sections you made of it and the rooms in each. Only you see them, and they are in your copy of your data.":
    "{label}：你创建的分组以及每个分组里的频道。只有你能看到，它们也包含在你的数据副本中。",
  "A copy of a draft is kept on this server too, for your other devices, unless you choose otherwise in your settings; signing out forgets the drafts this browser kept.":
    "草稿的一份副本也会保存在此服务器上，供你的其他设备使用，除非你在设置中另有选择；退出登录时，此浏览器会忘记它保存的草稿。",
  "A workspace's owners and admins see statistics of it, which are counts: messages, files, calls and members by day or week, and by public room. They never say who wrote what or how much any one person wrote, and a count among fewer than {n} people is held back, and left out of every total.":
    "工作区的所有者和管理员可以看到它的统计数据，这些只是计数：按天或按周、按公开频道统计的消息、文件、通话和成员。统计从不显示谁写了什么，也不显示某一个人写了多少；涉及少于 {n} 人的计数会被隐藏，也不计入任何总数。",

  // the security log
  "downloaded the statistics": "下载了统计数据",
};
