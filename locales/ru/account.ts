// Russian: signing in and up, the account's own page, the list of workspaces, the instance's admin page
export const account: Record<string, string> = {
  // said in more than one place
  Admin: "Администрирование",
  Workspaces: "Пространства",
  You: "Аккаунт",
  "log out": "выйти",
  "Your workspaces": "Ваши рабочие пространства",
  "Back to your workspaces": "К вашим рабочим пространствам",
  "Create an account": "Создать аккаунт",
  "Continue with {sso}": "Продолжить через {sso}",
  Email: "Электронная почта",
  Password: "Пароль",
  Name: "Имя",
  "Your password": "Ваш пароль",
  "New password": "Новый пароль",
  "at least 10 characters": "не меньше 10 символов",
  "Change the password": "Сменить пароль",
  "This link is spent": "Эта ссылка уже не действует",
  "that did not work": "не получилось",
  "unknown action": "неизвестное действие",
  "the connection dropped": "связь прервалась",
  "too much is happening at once. Try again in a moment": "слишком много запросов сразу. Попробуйте ещё раз чуть позже",
  owner: "владелец",
  admin: "администратор",
  member: "участник",
  guest: "гость",

  // log in
  "Welcome back": "С возвращением",
  "Username or email": "Имя пользователя или почта",
  "The code your authenticator shows": "Код из приложения-аутентификатора",
  "Six digits, or one of the codes you kept for a lost phone. Type your password again with it.":
    "Шесть цифр или один из кодов, сохранённых на случай потери телефона. Вместе с кодом введите пароль ещё раз.",
  "Forgot your password?": "Забыли пароль?",
  "New here? {link}.": "Впервые здесь? {link}.",
  "Password changed. Log in with the new one.": "Пароль изменён. Войдите с новым.",
  "Address confirmed. Log in to carry on.": "Адрес подтверждён. Войдите, чтобы продолжить.",
  "Your account and what was only yours are deleted. Arrivederci.": "Ваш аккаунт и всё, что было только вашим, удалены. Arrivederci.",
  "That sign-in did not complete. Try it again.": "Вход не завершился. Попробуйте ещё раз.",
  "That sign-in ran out of time. Begin it again.": "Время на вход истекло. Начните заново.",
  "The sign-in service has confirmed who you are. This server asks for your second step as well.":
    "Сервис входа подтвердил, кто вы. Этот сервер запрашивает ещё и ваш второй шаг.",
  "Six digits, or one of the codes you kept for a lost phone.": "Шесть цифр или один из кодов, сохранённых на случай потери телефона.",
  "this server asks for a second step at sign-in: set yours up to go on":
    "этот сервер требует второй шаг при входе: настройте его, чтобы продолжить",
  "The sign-in service could not be reached. Try again in a moment, or use your password.":
    "Сервис входа недоступен. Попробуйте чуть позже или войдите с паролем.",
  "The sign-in service has not confirmed your email address, so it names no account here.":
    "Сервис входа не подтвердил ваш адрес электронной почты, поэтому ему здесь не соответствует ни один аккаунт.",
  "Accounts on this server are for other addresses than the one you signed in with.":
    "Аккаунты на этом сервере предназначены для других адресов — не для того, с которым вы вошли.",
  "There is no account here for that address. This server makes new ones from an invite link: follow yours and create the account there, then sign in this way.":
    "Для этого адреса здесь нет аккаунта. Новые аккаунты на этом сервере создаются по ссылке-приглашению: откройте свою, создайте по ней аккаунт, а затем входите этим способом.",
  "wrong name or password": "неверное имя или пароль",
  "too many attempts. Try again in a minute": "слишком много попыток. Попробуйте через минуту",
  "too many people are signing in at once. Try again in a moment": "сейчас входит слишком много людей. Попробуйте чуть позже",

  // sign up
  "By invitation": "По приглашению",
  "The square is full": "Площадь полна",
  "Accounts on this server start from an invite link. Ask somebody who is already inside to write you one, and open it.":
    "Аккаунты на этом сервере создаются по ссылке-приглашению. Попросите того, кто уже внутри, создать её для вас и откройте её.",
  "This server is not taking new accounts.": "Этот сервер не принимает новые аккаунты.",
  "Whoever runs it answers at {link}.": "С его администраторами можно связаться по адресу {link}.",
  "Already have an account? {link}.": "Уже есть аккаунт? {link}.",
  "Already have one? {link}.": "Аккаунт уже есть? {link}.",
  "Take a house on the square": "Поселитесь на площади",
  "This is the first account of this server: it will be its admin.": "Это первый аккаунт на сервере: он станет его администратором.",
  "Your name": "Ваше имя",
  Username: "Имя пользователя",
  "a letter goes there to confirm it is yours": "туда придёт письмо, чтобы подтвердить, что адрес ваш",
  "how you get back in if the password is lost": "так вы восстановите доступ, если забудете пароль",
  "what people type after @ to call you": "то, что набирают после @, чтобы обратиться к вам",
  "Create the account": "Создать аккаунт",
  "Accounts here are for addresses at {domains}.": "Аккаунты здесь — только для адресов в доменах: {domains}.",
  "By creating an account you agree to the {terms} of this server and to how it handles what you write, which the {privacy} page sets out.":
    "Создавая аккаунт, вы принимаете {terms} этого сервера и то, как он обращается с написанным вами, — это описано на странице «{privacy}».",
  terms: "условия",
  privacy: "Конфиденциальность",
  "could not create the account": "не удалось создать аккаунт",
  "too many people are signing up at once. Try again in a moment": "сейчас регистрируется слишком много людей. Попробуйте чуть позже",

  // a forgotten password
  "This server sends no mail, so a reset link has to be handed to you. Ask whoever runs it at {link}: they can write you one from the admin page.":
    "Этот сервер не отправляет писем, поэтому ссылку для сброса пароля вам должны передать лично. Напишите его администраторам по адресу {link}: её создают на странице администрирования.",
  "This server sends no mail, so a reset link has to be handed to you. Ask whoever runs it: they can write you one from the admin page.":
    "Этот сервер не отправляет писем, поэтому ссылку для сброса пароля вам должны передать лично. Обратитесь к его администраторам: её создают на странице администрирования.",
  "Back to log in": "Назад ко входу",
  "check your inbox": "проверьте почту",
  "A letter is on its way": "Письмо уже в пути",
  "If {email} has an account here, a link to choose a new password was just sent to it. It works once, for an hour.":
    "Если для {email} здесь есть аккаунт, на этот адрес только что ушла ссылка для выбора нового пароля. Она сработает один раз и действует час.",
  "Nothing after a few minutes? Look in the spam folder, or {link}.": "Прошло несколько минут, а письма нет? Загляните в папку «Спам» или {link}.",
  "try again": "попробуйте ещё раз",
  "Write the address your account was made with, and a link to choose a new password will go to it.":
    "Укажите адрес, с которым создан ваш аккаунт, — на него придёт ссылка для выбора нового пароля.",
  "Send the link": "Отправить ссылку",
  "Remembered it? {link}.": "Вспомнили пароль? {link}.",
  "A reset link works once, and for a limited time. This one was used already, or has expired.":
    "Ссылка для сброса пароля работает один раз и ограниченное время. Эта уже использована или истекла.",
  "Ask for a new one": "Запросить новую",
  "Choose a new password": "Выберите новый пароль",
  "Ciao {name}. Every browser signed in with the old one will be signed out.": "Ciao, {name}. Во всех браузерах, где вы вошли со старым паролем, сеанс будет завершён.",
  "And again": "И ещё раз",
  "the two passwords are not the same": "пароли не совпадают",

  // confirming an address
  "It was used already, or it has expired. A new one is a click away, from your workspaces page.":
    "Она уже использована или истекла. Новую можно получить одним нажатием на странице ваших рабочих пространств.",
  "one more step": "ещё один шаг",
  "Is this address yours?": "Это ваш адрес?",
  "Confirm it, and this server knows where to reach you if the password is ever lost.":
    "Подтвердите его — и сервер будет знать, куда вам написать, если вы забудете пароль.",
  "Yes, confirm it": "Да, подтвердить",

  // an invite
  "No room yet": "Мест пока нет",
  "{workspace} is full. Your invite still stands: ask {person} to make room, then open this link again.":
    "В пространстве «{workspace}» нет свободных мест. Приглашение остаётся в силе: попросите того, кто вас пригласил ({person}), освободить место, а затем откройте эту ссылку снова.",
  "This door is closed": "Эта дверь закрыта",
  "The invite was used, revoked, or has expired. Ask whoever sent it for a new one.":
    "Приглашение использовано, отозвано или истекло. Попросите новое у того, кто его прислал.",
  "{person} invites you to": "{person} приглашает вас в пространство",
  "You would join as {role}, and see the rooms you are let into.": "Ваша роль здесь: {role}. Вы увидите комнаты, в которые вас впустят.",
  "You would join as {role}.": "Ваша роль здесь: {role}.",
  "Walk in as {name}": "Войти как {name}",
  "I have one": "Аккаунт уже есть",

  // the list of workspaces
  "Address confirmed.": "Адрес подтверждён.",
  "Confirm your address.": "Подтвердите свой адрес.",
  "A letter went to {email} with a link: it is how you get back in if the password is lost, and it is asked before you open a workspace.":
    "На {email} ушло письмо со ссылкой: по этому адресу вы восстановите доступ, если забудете пароль, и подтвердить его нужно до того, как создавать рабочее пространство.",
  "A letter went to {email} with a link: it is how you get back in if the password is lost.":
    "На {email} ушло письмо со ссылкой: по этому адресу вы восстановите доступ, если забудете пароль.",
  "Sent again: look in the spam folder too.": "Отправлено ещё раз: загляните и в папку «Спам».",
  "Send it again": "Отправить ещё раз",
  "wrong address?": "не тот адрес?",
  "You are not in a workspace yet.": "Вы пока не состоите ни в одном рабочем пространстве.",
  "Open one below, or follow an invite link somebody sent you.": "Создайте своё ниже или перейдите по ссылке-приглашению, которую вам прислали.",
  "Follow an invite link somebody sent you.": "Перейдите по ссылке-приглашению, которую вам прислали.",
  "Open a new one": "Создать новое",
  "A workspace is a square of your own: you own it, you invite who walks in, and you can take it with you or close it.":
    "Рабочее пространство — это ваша собственная площадь: вы её владелец, вы приглашаете тех, кто на неё войдёт, и можете забрать её с собой или закрыть.",
  Address: "Адрес",
  "2 to 39 characters: letters, digits and dashes": "От 2 до 39 символов: латинские буквы, цифры и дефисы",
  Open: "Создать",
  "Opening a workspace: {why}.": "Создание рабочего пространства: {why}.",
  "the letter could not be sent": "не удалось отправить письмо",
  "could not create the workspace": "не удалось создать рабочее пространство",

  // the page nobody finds, and the one that broke
  "No such street": "Такой улицы нет",
  "This address leads nowhere on the square. It may have been a room that closed, or a link somebody mistyped.":
    "На площади этот адрес никуда не ведёт. Возможно, это была комната, которую закрыли, или в ссылке опечатка.",
  "The bell cracked": "Колокол треснул",
  "Something failed on our side while answering. Nothing you wrote was lost by reloading; try again in a moment.":
    "Пока мы готовили ответ, что-то сломалось на нашей стороне. Перезагрузка не сотрёт ничего из написанного вами; попробуйте ещё раз чуть позже.",

  // you: the face and the name
  "Your face": "Ваш аватар",
  "uploading…": "загружаем…",
  "Change the picture": "Сменить картинку",
  "Upload a picture": "Загрузить картинку",
  "remove it": "убрать",
  "A png, jpeg, webp or gif up to 4 MB. Without one you keep your maiolica tile.":
    "Файл png, jpeg, webp или gif до 4 МБ. Без картинки у вас остаётся ваша майоликовая плитка.",
  "a picture may weigh up to 4 MB": "картинка может весить не больше 4 МБ",
  "that picture could not be saved": "не удалось сохранить картинку",
  "How people see you": "Как вас видят другие",
  Status: "Статус",
  "Pick a status emoji": "Выберите эмодзи для статуса",
  "At lunch, back at three": "На обеде, вернусь к трём",
  "Status text": "Текст статуса",
  clear: "убрать",
  "It stays": "Держится",
  "until you change it": "пока вы его не смените",
  "for half an hour": "полчаса",
  "for an hour": "час",
  "for four hours": "четыре часа",
  "for a day": "день",
  "for a week": "неделю",
  "this one ends by itself": "этот статус снимется сам",
  "About you": "О вас",
  "What you do, where you are, what to ask you about": "Чем вы занимаетесь, где находитесь, с какими вопросами к вам идти",
  "Your username is @{username}. It is how people mention you, and it does not change.":
    "Ваше имя пользователя — @{username}. По нему вас упоминают, и оно не меняется.",
  "Saved. Everyone sees it now.": "Сохранено. Теперь это видят все.",
  Save: "Сохранить",
  "Saved.": "Сохранено.",

  // you: the address and the password
  "Email address": "Адрес электронной почты",
  confirmed: "подтверждён",
  "not confirmed": "не подтверждён",
  "Nobody in your workspaces sees it.": "В ваших рабочих пространствах его никто не видит.",
  "It is where a password reset goes.": "На него приходит ссылка для сброса пароля.",
  "This server sends no mail: it is how whoever runs it knows the account is yours.":
    "Этот сервер не отправляет писем: по адресу его администраторы понимают, что аккаунт ваш.",
  "Send the confirmation again": "Отправить подтверждение ещё раз",
  "Sent. Look in the spam folder too.": "Отправлено. Загляните и в папку «Спам».",
  "Change it": "Сменить",
  "New address": "Новый адрес",
  "Change the address": "Сменить адрес",
  "Changed. A letter went to the new address to confirm it.": "Адрес изменён. На новый адрес ушло письмо для подтверждения.",
  "Changed.": "Адрес изменён.",
  "Current password": "Текущий пароль",
  "New password, again": "Новый пароль ещё раз",
  "Changed. Every other browser was signed out.": "Пароль изменён. Во всех остальных браузерах сеанс завершён.",
  "the two new passwords are not the same": "новые пароли не совпадают",

  // you: this browser, and the others
  "This browser, and the others": "Этот браузер и остальные",
  Notifications: "Уведомления",
  "When somebody mentions you or writes to you face to face and you are not looking: with a tab in the background, and with every tab closed, on this device. What is sent is sealed for this browser alone.":
    "Когда вас упоминают или пишут вам лично, а вы не смотрите: при вкладке в фоне и даже при закрытых вкладках — на этом устройстве. Всё отправляемое зашифровано только для этого браузера.",
  "this browser has no notifications": "этот браузер не поддерживает уведомления",
  "the browser said no: allow notifications for this site to switch them on": "браузер отказал: разрешите уведомления для этого сайта, чтобы их включить",
  "On while a tab is open. With every tab closed: {why}.": "Включены, пока открыта вкладка. При закрытых вкладках: {why}.",
  "this browser cannot be reached while it is closed": "этот браузер недоступен, пока он закрыт",
  "this server cannot reach closed browsers right now": "сейчас сервер не может связаться с закрытыми браузерами",
  "the browser did not let itself be subscribed": "браузер не дал оформить подписку",
  "A letter when you are away": "Письмо, когда вас нет",
  "When somebody mentions you or writes to you and you are not here, an email goes to {email}. One per room every quarter of an hour, at most.":
    "Когда вас упоминают или пишут вам, а вас здесь нет, на {email} уходит письмо. Не чаще одного на комнату за четверть часа.",
  "When somebody mentions you or writes to you and you are not here. It needs a confirmed address: confirm yours above.":
    "Когда вас упоминают или пишут вам, а вас здесь нет. Нужен подтверждённый адрес: подтвердите свой выше.",
  "A letter a day about what waits": "Письмо раз в день о том, что ждёт",
  "Once a day at most, and only when something is unread: how much, in which rooms, and the way there. Nothing of what was said is in the letter.":
    "Не чаще раза в день и только если есть непрочитанное: сколько, в каких комнатах и как туда попасть. Самих сообщений в письме нет.",
  "Once a day at most, when something is unread. It needs a confirmed address: confirm yours above.":
    "Не чаще раза в день, если есть непрочитанное. Нужен подтверждённый адрес: подтвердите свой выше.",
  "Not to be rung": "Не беспокоить",
  "Between these hours, every day, nothing rings and no letter is written: what is said is still counted and waits for you. The hours are read on the clock of the place you name.":
    "Каждый день в эти часы не приходят ни уведомления, ни письма: написанное всё равно учитывается и ждёт вас. Время считается по часовому поясу места, которое вы укажете.",
  From: "С",
  To: "До",
  "Where you are": "Где вы находитесь",
  "And right now": "А прямо сейчас",
  "ring again": "снова уведомлять",
  "ring as usual": "уведомлять как обычно",
  "quiet for an hour": "тишина на час",
  "quiet for two hours": "тишина на два часа",
  "quiet for eight hours": "тишина на восемь часов",
  "quiet for a day": "тишина на день",
  "You asked for quiet, and it is on now.": "Вы просили тишины — сейчас она включена.",
  "The language piazza speaks to you in. What people write is theirs, in theirs.":
    "Язык, на котором piazza говорит с вами. То, что пишут люди, остаётся на их языке.",
  "as your browser asks": "как просит ваш браузер",
  "The hour of the square": "Час на площади",
  "It follows the clock on your wall, unless you would rather it always be one hour.":
    "Он идёт по вашим часам, если только вы не хотите, чтобы на площади всегда был один и тот же час.",
  "Signed in somewhere you should not be?": "Вошли там, где не следовало?",
  "Sign every other browser out. This one stays.": "Завершите сеанс во всех остальных браузерах. Этот останется.",
  "Done. Only this browser is signed in.": "Готово. Вход выполнен только в этом браузере.",
  "Sign the others out": "Завершить остальные сеансы",

  // you: the second step, and where you are signed in
  "A second step at sign-in": "Второй шаг при входе",
  "It is on. These ten codes are for the day the phone is not with you: each signs you in once, in place of the app's digits. Keep them somewhere that is not this computer. They are shown now and never again.":
    "Включён. Эти десять кодов — на тот день, когда телефона не окажется под рукой: каждый позволяет войти один раз вместо цифр из приложения. Храните их где-нибудь не на этом компьютере. Они показываются сейчас и больше никогда.",
  "Recovery codes": "Коды восстановления",
  "I have kept them": "Коды сохранены",
  "On: after your password, the six digits your authenticator app shows are asked. Turning it off takes your password.":
    "Включён: после пароля запрашиваются шесть цифр из вашего приложения-аутентификатора. Чтобы отключить его, понадобится пароль.",
  "Turn it off": "Отключить",
  "In your authenticator app, add an account by scanning this code, by {link}, or by typing this key:":
    "В приложении-аутентификаторе добавьте аккаунт: отсканируйте этот код, откройте {link} или введите этот ключ:",
  "QR code to scan with your authenticator app": "QR-код для сканирования приложением-аутентификатором",
  "This server asks for it: once it is off, you set it up again before anything else opens.":
    "Этот сервер его требует: если отключить второй шаг, его придётся настроить заново, прежде чем делать что-либо ещё.",
  "Set up your second step": "Настройте второй шаг",
  "This server asks every account for a second step at sign-in. Set yours up to go on: until then, nothing else here opens.":
    "Этот сервер требует второй шаг при входе от каждого аккаунта. Настройте свой, чтобы продолжить: до тех пор здесь больше ничего не откроется.",
  "This server asks its admins for a second step at sign-in. Set yours up to go on: until then, nothing else here opens.":
    "Этот сервер требует второй шаг при входе от своих администраторов. Настройте свой, чтобы продолжить: до тех пор здесь больше ничего не откроется.",
  "this link": "эту ссылку",
  "The six digits it shows now": "Шесть цифр, которые оно показывает сейчас",
  "Turn it on": "Включить",
  "Other browsers you are signed in with will be signed out.": "В остальных браузерах, где вы вошли, сеанс будет завершён.",
  "Off: your password alone signs you in. With a second step, whoever learns the password still needs your phone. It works with any authenticator app.":
    "Выключен: для входа достаточно пароля. Со вторым шагом тому, кто узнает пароль, понадобится ещё и ваш телефон. Подходит любое приложение-аутентификатор.",
  "Set it up": "Настроить",
  "{browser} on {system}": "{browser}, {system}",
  "a browser that does not say": "неизвестный браузер",
  "Where you are signed in": "Где вы вошли",
  "this one": "этот",
  "signed in {when}": "вход: {when}",
  "last here {when}": "последний визит: {when}",
  "yes, sign it out": "да, завершить сеанс",
  "sign it out": "завершить сеанс",

  // you: your data
  "Your data": "Ваши данные",
  "Take a copy": "Скачать копию",
  "Your profile, the workspaces you are in and every message you wrote, as one JSON file.":
    "Ваш профиль, рабочие пространства, в которых вы состоите, и все написанные вами сообщения — одним файлом JSON.",
  Download: "Скачать",
  "Delete your account": "Удалить аккаунт",
  'Your account, your profile and your place in every workspace go, and so do the workspaces only you are in. What you said in rooms other people still read stays, signed "deleted user". There is no undo.':
    "Ваш аккаунт, профиль и место во всех рабочих пространствах исчезнут — как и пространства, где нет никого, кроме вас. Сказанное вами в комнатах, которые по-прежнему читают другие, останется с подписью «deleted user». Отменить это нельзя.",
  "I want to delete it": "Хочу его удалить",
  'Type "delete" to confirm': "Для подтверждения введите «delete»",
  'type "delete" to confirm': "для подтверждения введите «delete»",
  "Delete my account for good": "Удалить мой аккаунт навсегда",

  // the instance's admin page
  "this instance": "этот сервер",
  people: "люди",
  workspaces: "пространства",
  messages: "сообщения",
  files: "файлы",
  "Accounts: {state}": "Создание аккаунтов: {state}",
  "anybody may create one": "открыто для всех",
  "by invite link only": "только по ссылке-приглашению",
  closed: "закрыто",
  "Mail: {state}": "Почта: {state}",
  on: "работает",
  "off - resets are handed over as links, from this page": "выключена — ссылки для сброса пароля передаются вручную, с этой страницы",
  "Attempt limits: {state}": "Ограничение попыток: {state}",
  "off - switch RATE_LIMITS back on before anybody else can reach this server":
    "выключено — включите RATE_LIMITS, прежде чем сервер станет доступен кому-то ещё",
  "Suspended accounts: {n}": "Приостановленные аккаунты: {n}",
  "Second step at sign-in: {state}": "Второй шаг при входе: {state}",
  "asked of every account": "требуется от каждого аккаунта",
  "asked of instance admins": "требуется от администраторов сервера",
  "each account decides for itself": "каждый аккаунт решает сам",
  "accounts without one: {n}": "аккаунтов без него: {n}",
  "After {sso}: {state}": "После входа через {sso}: {state}",
  "piazza asks for its own second step too": "piazza запрашивает и свой второй шаг",
  "the second step is left to the sign-in service: piazza asks for none": "второй шаг остаётся за сервисом входа: piazza его не запрашивает",
  "A reset link for @{username}.": "Ссылка для сброса пароля — @{username}.",
  "Hand it over yourself: it works once, for a day, and whoever holds it sets the password.":
    "Передайте её сами: она сработает один раз, действует сутки, и пароль задаст тот, у кого она окажется.",
  "Reset link": "Ссылка для сброса",
  "What to look at": "Что показать",
  People: "Люди",
  "What was done": "Что было сделано",
  "Nothing earlier.": "Более ранних нет.",
  "Nothing has been done from this page yet.": "С этой страницы пока ничего не делали.",
  "What admins did from this page, newest first. Actions are recorded, never what anybody said.":
    "Что администраторы делали с этой страницы, начиная с самого свежего. Записываются действия — и никогда то, что кто-то сказал.",
  Earlier: "Более ранние",
  "A name, a username or an address": "Имя, имя пользователя или адрес",
  "A name or an address": "Имя или адрес",
  Find: "Найти",
  "Nothing by that name.": "Ничего не найдено.",
  "{shown} earlier, of {total}.": "Более ранние: {shown} из {total}.",
  "The latest {shown} of {total}.": "Последние: {shown} из {total}.",
  "{total} in all.": "Всего: {total}.",
  "(you)": "(вы)",
  suspended: "доступ приостановлен",
  "(not confirmed)": "(не подтверждён)",
  "since {when}": "с {when}",
  "1 workspace": "1 пространство",
  "{n} workspaces": "пространств: {n}",
  "1 message": "1 сообщение",
  "{n} messages": "сообщений: {n}",
  "reset link": "ссылка для сброса",
  "yes, remove admin": "да, снять права администратора",
  "yes, make admin": "да, сделать администратором",
  "remove admin": "снять права администратора",
  "make admin": "сделать администратором",
  "let back in": "вернуть доступ",
  "yes, suspend": "да, приостановить",
  suspend: "приостановить",
  "yes: they lost the phone and the codes": "да: телефон и коды утеряны",
  "second step off": "отключить второй шаг",
  "yes, delete the account": "да, удалить аккаунт",
  delete: "удалить",
  "owned by {owners}": "принадлежит: {owners}",
  "owned by nobody": "без владельца",
  "{n} people": "людей: {n}",
  "{size} of files": "файлы: {size}",
  "last word {when}": "последнее сообщение: {when}",
  "silent so far": "пока тишина",
  "yes, delete it and its files": "да, удалить вместе с файлами",
  "Suspended: signed out everywhere, and kept out.": "Доступ приостановлен: сеансы завершены везде, вход закрыт.",
  "Let back in.": "Доступ возвращён.",
  "They are an instance admin now.": "Теперь это администратор сервера.",
  "No longer an instance admin.": "Больше не администратор сервера.",
  "Their second step is off: the password alone signs them in, until they set it up again.":
    "Второй шаг отключён: для входа достаточно пароля, пока его не настроят заново.",
  "Account deleted.": "Аккаунт удалён.",
  "Workspace deleted, with its rooms and files.": "Рабочее пространство удалено вместе с комнатами и файлами.",

  // a guest's invite, with a last day
  "You would join as {role} until {date}, and see the rooms you are let into.": "Вы войдёте как {role} до {date} и увидите комнаты, в которые вас пустят.",
};
