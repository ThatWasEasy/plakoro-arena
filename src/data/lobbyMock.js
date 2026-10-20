// Stand-in data for the online lobby, so the screen can be looked at before a server exists.
//
// TEMPORARY. Every export here is replaced by the lobby WebSocket (see the API repo's
// `docs/online-battle.md`): rooms and presence are pushed from the server, chat is a channel.
// Kept in one file rather than inlined in the component so removing it is deleting a file and
// one import, not picking literals out of a template.
//
// Shaped the way the server will send it, deliberately — if the mock had a convenient shape
// the component would be written against something that never arrives.
//
// Every name and code below is invented, and the codes sit in a P009xxx block nobody has been
// issued. Nothing here is a real player: a screenshot of a mock gets passed around, and a real
// name in one reads as a real person who was online.
//
// The viewer is NOT in here. Whoever is signed in comes from `currentPlayer`, and the lobby
// puts them into the presence list itself — mocking yourself means testing against a stranger
// wearing your seat, and the one row you can check against reality would be the fake one.

const AVATARS = [
  '2026-10-default', '2026-10-champion', '2026-10-winner', '2026-10-participants',
  '2026-9-default', '2026-9-champion', '2026-9-winner', '2026-9-participants',
  '2026-early-player', 'lucky-mascot', 'perfect-mascot', 'safe-mascot', 'secret-mame'
]

// `where` is what the presence list shows beside a name: in the lobby, waiting in a room, or
// mid-battle. The lobby knows this because every room lives in the same process.
const PEOPLE = [
  ['P009104', '小葵', 'room'],
  ['P009110', '老王頭', 'room'],
  ['P009117', '阿布丁', 'room'],
  ['P009121', '蛋餅加蛋', 'room'],
  ['P009128', '章魚燒', 'battle'],
  ['P009133', '小圓仔', 'battle'],
  ['P009140', '昆布湯', 'battle'],
  ['P009146', '阿力士', 'battle'],
  ['P009152', '夜貓子', 'battle'],
  ['P009159', '海苔捲', 'battle'],
  ['P009163', '芋圓', 'lobby'],
  ['P009168', '鐵板燒', 'room'],
  ['P009174', '喵喵拳', 'room'],
  ['P009180', '大麥町', 'battle'],
  ['P009186', '小籠包', 'battle'],
  ['P009191', '波波球', 'lobby'],
  ['P009197', '可樂餅', 'battle'],
  ['P009203', '紅豆湯', 'battle'],
  ['P009208', '雷公', 'room'],
  ['P009214', '麻糬', 'room'],
  ['P009219', '歐姆蛋', 'room'],
  ['P009225', '青椒肉絲', 'battle'],
  ['P009231', '烏龍派出所', 'battle'],
  ['P009237', '三色豆', 'room'],
  ['P009242', '西瓜皮', 'room'],
  ['P009248', '黑白切', 'room'],
  ['P009253', '阿不拉', 'room'],
  ['P009259', '金牌手', 'room'],
  ['P009264', '貢丸湯', 'lobby']
]

export const MOCK_PLAYERS = PEOPLE.map(([code, name, where], i) => ({
  code,
  name,
  avatar: AVATARS[i % AVATARS.length],
  where
}))

const byCode = Object.fromEntries(MOCK_PLAYERS.map(p => [p.code, p]))
const seat = code => {
  const p = byCode[code]
  return { code: p.code, name: p.name, avatar: p.avatar }
}

// `state` is the room's own, not a rendering hint: 'waiting' takes a second player, 'playing'
// is two people mid-battle. A locked room carries `locked: true` and nothing else — the
// password itself never leaves the server.
//
// `no` is the room number: four digits, assigned by the server, the thing one person reads out
// across a table so the other can find the room without scanning a list of names. `id` stays
// the internal handle — a number people say out loud gets reused when a room closes, and a key
// that can come back round is not a key.
//
// `spectate` is the host's choice, made when the room is opened: whether anyone else may watch
// once it starts. Only meaningful while `state` is 'playing'.
const ROOMS = [
  ['r1', '1042', '隨便打打', 'waiting', false, true, 'P009104', null],
  ['r2', '1058', '新彈練習', 'waiting', true, true, 'P009110', null],
  ['r3', '1061', '誰來都好', 'waiting', false, true, 'P009117', null],
  ['r4', '1064', '三連勝中', 'waiting', false, true, 'P009121', null],
  ['r5', '0973', '阿章的房間', 'playing', false, true, 'P009128', 'P009133'],
  ['r6', '0988', '約好的', 'playing', true, false, 'P009140', 'P009146'],
  ['r7', '1070', '睡前一場', 'playing', false, true, 'P009152', 'P009159'],
  ['r8', '1073', '隨機組骰', 'waiting', false, true, 'P009248', null],
  ['r9', '1077', '新手歡迎', 'waiting', false, true, 'P009168', null],
  ['r10', '1080', '只打三場', 'waiting', true, true, 'P009174', null],
  ['r11', '0991', '台南場', 'playing', false, false, 'P009180', 'P009186'],
  ['r12', '1083', '測試新組合', 'playing', false, true, 'P009197', 'P009203'],
  ['r13', '1088', '來者不拒', 'waiting', false, true, 'P009253', null],
  ['r14', '1091', '等一個人', 'waiting', true, true, 'P009219', null],
  ['r15', '1094', '練手感', 'playing', false, true, 'P009225', 'P009231'],
  ['r16', '1096', '午休速戰', 'waiting', false, true, 'P009208', null],
  ['r17', '1099', '不限時', 'waiting', false, true, 'P009214', null],
  ['r18', '1103', '復仇戰', 'waiting', true, true, 'P009259', null],
  ['r19', '1105', '北部場', 'waiting', false, true, 'P009237', null],
  ['r20', '1108', '誰都可以', 'waiting', false, true, 'P009242', null]
]

export const MOCK_ROOMS = ROOMS.map(([id, no, name, state, locked, spectate, host, guest]) => ({
  id,
  no,
  name,
  state,
  locked,
  spectate,
  host: seat(host),
  guest: guest ? seat(guest) : null
}))

// `kind: 'system'` is the lobby talking — someone arrived, a battle finished. Same stream as
// the chat rather than a separate strip: the two are read together, and splitting them means
// the room that just opened scrolls past unnoticed.
export const MOCK_CHAT = [
  { id: 'm1', kind: 'system', text: '芋圓 進入大廳', at: '21:02' },
  { id: 'm2', kind: 'say', code: 'P009191', name: '波波球', text: '有人要打嗎', at: '21:03' },
  { id: 'm3', kind: 'say', code: 'P009104', name: '小葵', text: '我開房了 隨便打打', at: '21:03' },
  { id: 'm4', kind: 'system', text: '章魚燒 與 小圓仔 的對戰開始', at: '21:04' },
  { id: 'm5', kind: 'say', code: 'P009163', name: '芋圓', text: '等我一下 剛好在排組', at: '21:05' },
  { id: 'm6', kind: 'say', code: 'P009248', name: '黑白切', text: '新彈那間要密碼喔', at: '21:06' },
  { id: 'm7', kind: 'say', code: 'P009110', name: '老王頭', text: '約好的啦 下一場開公開的', at: '21:07' },
  { id: 'm8', kind: 'system', text: '西瓜皮 進入大廳', at: '21:08' }
]
