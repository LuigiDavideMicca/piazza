// Chinese: 0.9 - the attack round: limits on uploads, sign-ins and archives, and the export that skips a file it cannot read
export const limits: Record<string, string> = {
  "a NUL character is not text": "NUL 字符不算文本",
  "too many failed sign-ins for this account": "此账号登录失败次数过多",
  "a piece of this import is already on its way": "此导入的一个分片已在传输中",
  "could not read the piece": "无法读取该分片",
  "this server is short of disk space: no file is taken until some is freed": "此服务器磁盘空间不足：在腾出空间之前不再接收任何文件",
  "you have uploaded the {n} MB of files one person may upload here in a day: try again tomorrow": "你已上传了每人每天在此可上传的 {n} MB 文件：请明天再试",
  "an emoji is at most {n} pixels on a side": "自定义表情每边最多 {n} 像素",
  "a face is at most {n} pixels on a side": "头像每边最多 {n} 像素",
  "The most one person may upload in a day, in every workspace together (0: no limit)": "每人每天可上传的总量上限，所有工作区合计（0：不限）",
  "{n} files could not be read on this server and are not in the export: their messages still name them, and the server's log says which.": "有 {n} 个文件在此服务器上无法读取，未包含在导出中：相关消息仍会提到它们，服务器日志会列出是哪些。",
  "1 file could not be read on this server and is not in the export: its message still names it, and the server's log says which.": "有 1 个文件在此服务器上无法读取，未包含在导出中：相关消息仍会提到它，服务器日志会列出是哪一个。",
};
