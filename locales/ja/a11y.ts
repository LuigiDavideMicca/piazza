// ja: 0.9 - WCAG 2.1 AA: the skip link, what a badge counts, and
// what piazza itself was checked for on the accessibility page
export const a11y: Record<string, string> = {
  "Skip to the content": "本文へスキップ",
  "naming you": "あなたへのメンション",
  "unread": "未読",
  "How piazza is checked": "piazza の確認方法",
  "Before every release, piazza is checked in a real browser, on a desk and on a phone, in light and in dark: every page, and every layer that opens over one, is read by axe-core against WCAG 2.1 levels A and AA; its colours are measured against the contrast the guidelines ask for, at every hour of the square and with more contrast; and its keys, its focus and the names a screen reader is told are tested step by step.": "piazza はリリースのたびに、実際のブラウザーで、パソコンとスマートフォン、ライトとダークのそれぞれについて確認しています。すべてのページと、その上に開くすべてのレイヤーを axe-core で WCAG 2.1 のレベル A と AA に照らしてチェックし、色はガイドラインが求めるコントラストを満たしているかを、広場のすべての時間帯と、コントラストを上げた状態で測定しています。キー操作、フォーカス、スクリーンリーダーに伝わる名前も、一つずつ確かめています。",
  "Automated checks find only part of what can stand in somebody's way, and nobody has yet used every part of this release with a screen reader. So piazza, as it is made, partly conforms to WCAG 2.1, level AA: most of it meets the guidelines, and what follows does not yet.": "自動チェックで見つかるのは、利用の妨げになりうる問題の一部だけです。また、このリリースのすべての部分をスクリーンリーダーで使った人はまだいません。そのため、piazza は現状、WCAG 2.1 のレベル AA に一部適合しています。大部分はガイドラインを満たしていますが、以下の点はまだ満たしていません。",
  "Calls have no captions: what is said aloud reaches only whoever hears it.": "通話には字幕がありません。声で話された内容は、耳で聞ける人にしか届きません。",
  "A voice message has no written version, unless whoever sent it writes one beside it.": "ボイスメッセージには文字起こしがありません。送った人がテキストを書き添えた場合を除きます。",
  "A picture sent in a room is described by its file name alone: there is no way yet to write a description for it.": "ルームで送られた画像は、ファイル名だけで説明されます。代替テキストを書く方法はまだありません。",
  "What people write is marked as being in the language of the page, whatever language it is really in: a screen reader may read it with the wrong voice.": "書き込まれた文章は、実際には何語で書かれていても、ページの言語としてマークされます。そのため、スクリーンリーダーが別の言語の音声で読み上げることがあります。",
  "WCAG {criterion}": "WCAG {criterion}",
  "Last assessed on {date}, for piazza {version}.": "最終評価日：{date}（piazza {version}）。",
};
