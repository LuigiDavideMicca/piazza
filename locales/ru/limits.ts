// Russian: 0.9 - the attack round: limits on uploads, sign-ins and archives, and the export that skips a file it cannot read
export const limits: Record<string, string> = {
  "a NUL character is not text": "символ NUL не является текстом",
  "too many failed sign-ins for this account": "слишком много неудачных попыток входа в этот аккаунт",
  "a piece of this import is already on its way": "часть этого импорта уже передаётся",
  "could not read the piece": "не удалось прочитать часть",
  "this server is short of disk space: no file is taken until some is freed": "на сервере заканчивается место на диске: файлы не принимаются, пока его не освободят",
  "you have uploaded the {n} MB of files one person may upload here in a day: try again tomorrow": "вы загрузили {n} МБ файлов — столько один человек может загрузить здесь за день: попробуйте завтра",
  "an emoji is at most {n} pixels on a side": "эмодзи — не больше {n} пикселей по стороне",
  "a face is at most {n} pixels on a side": "фото профиля — не больше {n} пикселей по стороне",
  "The most one person may upload in a day, in every workspace together (0: no limit)": "Объём файлов, который один человек может загрузить за день во всех рабочих пространствах вместе (0: без ограничения)",
  "{n} files could not be read on this server and are not in the export: their messages still name them, and the server's log says which.": "Файлы, которые не удалось прочитать на этом сервере, не вошли в экспорт (их {n}): сообщения по-прежнему упоминают их, а какие именно — указано в журнале сервера.",
  "1 file could not be read on this server and is not in the export: its message still names it, and the server's log says which.": "Один файл не удалось прочитать на этом сервере, и он не вошёл в экспорт: сообщение по-прежнему упоминает его, а какой именно — указано в журнале сервера.",
};
