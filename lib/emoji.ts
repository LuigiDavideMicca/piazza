// a hand-picked set, each with the words somebody would type to find it
const SETS: [string, string, string[]][] = [
  ["faces", "😀", [
    "😀 grin happy", "😄 smile happy", "😁 beam grin", "😆 laugh haha", "😅 sweat relief", "😂 joy laugh tears", "🤣 rofl laugh", "🙂 slight smile",
    "🙃 upside down", "😉 wink", "😊 blush smile", "😇 angel halo", "🥰 love hearts", "😍 heart eyes love", "🤩 star struck wow", "😘 kiss",
    "😋 yum tasty", "😛 tongue", "😜 wink tongue", "🤪 zany crazy", "🤗 hug", "🤭 oops giggle", "🤫 shh quiet", "🤔 think hmm",
    "🤐 zip secret", "🤨 raised eyebrow doubt", "😐 neutral", "😑 expressionless", "😶 no mouth", "😏 smirk", "😒 unamused", "🙄 eye roll",
    "😬 grimace awkward", "😌 relieved", "😔 pensive sad", "😪 sleepy", "😴 sleep zzz", "😷 mask sick", "🤒 fever sick", "🤕 hurt",
    "🤢 nauseated", "🤮 vomit", "🥵 hot", "🥶 cold freezing", "🥴 woozy", "😵 dizzy", "🤯 mind blown", "🤠 cowboy",
    "🥳 party celebrate", "😎 cool sunglasses", "🤓 nerd", "🧐 monocle inspect", "😕 confused", "😟 worried", "🙁 frown", "😮 wow open mouth",
    "😯 hushed", "😲 astonished", "😳 flushed", "🥺 pleading please", "😢 cry sad", "😭 sob cry", "😱 scream fear", "😖 confounded",
    "😣 persevere", "😞 disappointed", "😓 sweat", "😩 weary", "😫 tired", "🥱 yawn bored", "😤 huff triumph", "😡 angry rage",
    "😠 angry", "🤬 swear", "😈 devil", "💀 skull dead", "💩 poop", "🤡 clown", "👻 ghost", "👽 alien", "🤖 robot",
  ]],
  ["hands", "👍", [
    "👍 thumbs up yes ok", "👎 thumbs down no", "👏 clap applause", "🙌 raised hands hooray", "🙏 pray thanks please", "🤝 handshake deal", "👋 wave hello bye", "🤚 raised hand",
    "✋ hand stop", "🖖 vulcan", "👌 ok perfect", "🤌 pinched italian", "🤏 pinch small", "✌️ victory peace", "🤞 fingers crossed luck", "🤟 love you",
    "🤘 rock", "🤙 call me", "👈 point left", "👉 point right", "👆 point up", "👇 point down", "☝️ index up", "✊ fist",
    "👊 punch fist bump", "💪 muscle strong", "✍️ write", "🫶 heart hands", "🫡 salute", "👀 eyes look", "🧠 brain", "🫠 melting",
  ]],
  ["hearts", "❤️", [
    "❤️ heart love red", "🧡 orange heart", "💛 yellow heart", "💚 green heart", "💙 blue heart", "💜 purple heart", "🖤 black heart", "🤍 white heart",
    "🤎 brown heart", "💔 broken heart", "❣️ heart exclamation", "💕 two hearts", "💞 revolving hearts", "💖 sparkling heart", "💘 cupid", "💯 hundred perfect",
    "✨ sparkles", "⭐ star", "🌟 glowing star", "💫 dizzy star", "🔥 fire lit", "💥 boom", "🎉 tada party celebrate", "🎊 confetti",
    "🎈 balloon", "🎁 gift present", "🏆 trophy win", "🥇 gold medal first", "✅ check done yes", "❌ cross no", "❓ question", "❗ exclamation",
    "⚠️ warning", "🚀 rocket ship launch", "💡 idea bulb", "📌 pin", "🔔 bell", "🔒 lock", "🔑 key", "⏰ alarm clock",
  ]],
  ["nature", "🌿", [
    "🐶 dog", "🐱 cat", "🦊 fox", "🐻 bear", "🐼 panda", "🐨 koala", "🦁 lion", "🐮 cow", "🐷 pig", "🐸 frog", "🐵 monkey", "🙈 see no evil",
    "🐔 chicken", "🐧 penguin", "🐦 bird", "🦉 owl", "🦄 unicorn", "🐝 bee", "🦋 butterfly", "🐢 turtle", "🐙 octopus", "🐬 dolphin", "🐳 whale", "🐟 fish",
    "🌸 blossom", "🌹 rose", "🌻 sunflower", "🌷 tulip", "🌿 herb", "🍀 clover luck", "🌳 tree", "🌲 evergreen cypress", "🌵 cactus", "🍂 autumn leaves", "🌈 rainbow", "☀️ sun",
    "🌤️ sun cloud", "⛅ cloudy", "🌧️ rain", "⛈️ storm", "❄️ snow", "🌙 moon night", "🌍 earth world", "🌋 volcano", "🌊 wave sea", "⚡ lightning zap",
  ]],
  ["food", "🍷", [
    "☕ coffee espresso", "🍷 wine", "🍺 beer", "🍻 cheers beers", "🥂 toast prosecco", "🍸 cocktail", "🍹 tropical drink", "🧃 juice", "🍵 tea", "🥛 milk",
    "🍕 pizza", "🍝 pasta spaghetti", "🧀 cheese", "🥖 bread baguette", "🥐 croissant cornetto", "🍞 bread", "🫒 olive", "🍅 tomato", "🍆 aubergine", "🌶️ chili hot",
    "🧄 garlic", "🍋 lemon", "🍊 orange", "🍎 apple", "🍇 grapes", "🍓 strawberry", "🍒 cherries", "🍑 peach", "🍉 watermelon", "🥑 avocado",
    "🍔 burger", "🍟 fries", "🌮 taco", "🍣 sushi", "🍜 ramen", "🥗 salad", "🍰 cake", "🎂 birthday cake", "🍦 gelato ice cream", "🍪 cookie", "🍫 chocolate", "🍿 popcorn",
  ]],
  ["places", "⛪", [
    "🏠 house home", "🏡 house garden", "🏘️ houses village borgo", "⛪ church campanile", "🏰 castle", "🏛️ classical building", "🏢 office", "🏗️ construction",
    "⛲ fountain piazza", "🌉 bridge", "🗺️ map", "🧭 compass", "⛰️ mountain", "🏖️ beach", "🏝️ island", "🌅 sunrise alba", "🌇 sunset tramonto", "🌃 night city notte",
    "🚗 car", "🚲 bike", "🛵 scooter vespa", "🚆 train", "✈️ plane", "⛵ sailboat", "🚌 bus", "🚦 traffic light",
  ]],
  ["things", "💻", [
    "💻 laptop computer", "🖥️ desktop", "⌨️ keyboard", "🖱️ mouse", "📱 phone", "📞 call", "📧 email", "📎 paperclip attach", "📁 folder", "📄 document page",
    "📊 chart", "📈 chart up growth", "📉 chart down", "📅 calendar date", "📝 memo note", "✏️ pencil", "🔍 search magnifier", "🔧 wrench fix", "🔨 hammer", "⚙️ gear settings",
    "🧪 test tube experiment", "🐛 bug", "🧵 thread", "📦 package ship", "🗑️ trash", "💰 money", "💳 card", "🎵 music note", "🎧 headphones", "🎮 game",
    "⚽ football soccer", "🏀 basketball", "🎾 tennis", "🏃 run", "🧘 yoga calm", "🎬 film", "📷 camera photo", "🎨 art palette", "📚 books", "🎓 graduate",
  ]],
];

export type EmojiSet = { name: string; icon: string; items: { glyph: string; words: string }[] };

export const EMOJI: EmojiSet[] = SETS.map(([name, icon, rows]) => ({
  name,
  icon,
  items: rows.map((row) => {
    const at = row.indexOf(" ");
    return { glyph: row.slice(0, at), words: row.slice(at + 1) };
  }),
}));

export const QUICK = ["👍", "❤️", "😂", "🎉", "👀", "🙏"];

export function findEmoji(query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return EMOJI.flatMap((set) => set.items).filter((item) => item.words.includes(q));
}

// one of a workspace's own, as a reaction carries it: its :name:. The name
// inside, or null for a glyph
export function ownName(emoji: string): string | null {
  const m = /^:([a-z0-9][a-z0-9_+-]{1,29}):$/.exec(emoji);
  return m ? m[1] : null;
}

const RECENT = "piazza-emoji";

export function recentEmoji(): string[] {
  try {
    const saved = JSON.parse(localStorage.getItem(RECENT) ?? "[]");
    return Array.isArray(saved) ? saved.filter((x) => typeof x === "string").slice(0, 16) : [];
  } catch {
    return [];
  }
}

export function rememberEmoji(glyph: string) {
  try {
    localStorage.setItem(RECENT, JSON.stringify([glyph, ...recentEmoji().filter((g) => g !== glyph)].slice(0, 16)));
  } catch {}
}

// :name: for every glyph: each word it can be found by, and all of them
// joined - :thumbs_up: and :yes: are the same hand. The first glyph to
// claim a word keeps it.
let codes: Map<string, string> | null = null;
export function shortcodes(): Map<string, string> {
  if (codes) return codes;
  codes = new Map();
  for (const set of EMOJI) {
    for (const item of set.items) {
      const words = item.words.split(" ").filter(Boolean);
      for (const name of [words.join("_"), words.slice(0, 2).join("_"), ...words]) if (!codes.has(name)) codes.set(name, item.glyph);
    }
  }
  return codes;
}
