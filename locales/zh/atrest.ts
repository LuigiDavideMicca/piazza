// Chinese: files encrypted where they are kept - the privacy page's sentence and the admin page's line
export const atrest: Record<string, string> = {
  "Files - attachments, pictures, emoji, and the words read out of documents for search - are kept encrypted where this server stores them, with a key kept apart from them: a copy of the disk or of the storage alone does not open them. The server opens a file to show it to whoever may see it, so {operator} can read them too. Their names and sizes, and the messages themselves, are not encrypted this way.":
    "文件——附件、图片、表情，以及为搜索从文档中读取的文字——在本服务器存放它们的地方以加密形式保存，密钥另行保管：仅凭磁盘或存储空间的副本无法打开它们。服务器会打开文件，展示给有权查看的人，因此 {operator} 也能读取它们。文件的名称和大小，以及消息本身，并不以这种方式加密。",
  "Files are kept as they were sent, on this server's disk or in the storage it uses.":
    "文件按发送时的原样保存在本服务器的磁盘或它所使用的存储空间中。",
  "Files at rest: {state}":
    "存储中的文件：{state}",
  "kept as they were sent - set DATA_KEY to seal them":
    "按发送时的原样保存——设置 DATA_KEY 即可加密",
  "sealed with key {key}, and what was kept before is being sealed":
    "已用密钥 {key} 加密，之前保存的文件正在加密中",
  "sealed with key {key}":
    "已用密钥 {key} 加密",
  "files that cannot be opened: {n}, named in the log":
    "无法打开的文件：{n} 个，日志中列出了它们",
};
