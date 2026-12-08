import { ref, computed } from 'vue'
import { preloadEssentialImages, preloadCharacterImages } from '../data/imagePreload'
import { i18n } from '../i18n'
import { asset } from '../data/assetPath'
import cards from '../data/cards.json'
import { reportEffectCoverage } from '../game/effectCoverage'
import { evolutionLines, evolutionStages } from '../game/evolution'
import translationsEn from '../data/translations/en.json'
import translationsZhTW from '../data/translations/zh-TW.json'

const TRANSLATIONS = { en: translationsEn, 'zh-TW': translationsZhTW }

// `cards.json` 是唯一的一份卡表，手工維護。
//
// 曾經是兩份：`generated/` 由 `npm run fetch-data` 從一個第三方 Supabase 整份覆寫，
// `localCards.json` 放上游還沒有的卡，順便當修正層（同 id 以 local 為準）。
//
// 那個分法在新卡都得自己對著商品照數出來之後就沒有意義了 —— 上游從十月之後再也沒有
// 給過新東西，而兩份檔案描述同一張卡的能力是會分岔的：燃盡在上游寫成「追加 -80 傷害」、
// 在本機寫成「這招失敗」，兩種語意算出同一個傷害，但只有其中一種有被期望值模型實作，
// 於是戰鬥是對的、排行是錯的，而且沒有任何一邊會喊。
//
// 一份檔案不會有那種事。
const charaRaw = cards.chara
const wazaRaw = cards.waza

// Fresh data can introduce effect types the engine has no handler for, and an unhandled effect
// fails silently in play. Surfaced here, at import time, so it shows up the moment a dev opens
// the app rather than only when someone happens to use that one move.
if (import.meta.env?.DEV) reportEffectCoverage(wazaRaw)

// 這份資料是從上游的 Supabase 倒出來的，那邊的欄位歷史上夾帶過多餘空白（例如招式 id
// 是 "STW05-002\n"）。所有拿來當查找鍵或做字串比對的欄位在這裡一律修剪，髒資料才不會
// 默默弄壞翻譯疊加、`DAMAGE_*_SUCCESS_SELF_<id>` 的 id 比對，或下面 chara_name → 角色
// 的 join。手工新增的卡也走同一條路。
function cleanKey(value) {
  return value === null || value === undefined ? value : String(value).trim()
}

// Applied when a row's weakness damage is missing or unparseable — every card printed so
// far uses 20, so that's the safe assumption for a half-filled row.
export const DEFAULT_WEAKNESS_DAMAGE = 20

// A character can be printed with more than one weakness, each carrying its own bonus
// damage, so the Supabase row spreads them across numbered column pairs
// (weakness_type1/weakness_damage1, weakness_type2/weakness_damage2). They collapse into one
// `weaknesses` array here; a character with a single weakness just gets a 1-entry array, and
// rows with no weakness at all get an empty one. `weakness` (no suffix) is accepted as a
// legacy alias for the first slot's type, matching what the original fork's data used.
function buildWeaknesses(c) {
  const columns = [
    { type: c.weakness_type1 ?? c.weakness, damage: c.weakness_damage1 ?? c.weakness_damage },
    { type: c.weakness_type2, damage: c.weakness_damage2 }
  ]
  const out = []
  const seenTypes = new Set()
  columns.forEach(col => {
    const type = cleanKey(col.type)
    // Skip empty slots, and guard against a row that repeats the same type in both columns —
    // otherwise one move would collect the same weakness bonus twice.
    if (!type || seenTypes.has(type)) return
    seenTypes.add(type)
    out.push({ type, damage: parseInt(col.damage, 10) || DEFAULT_WEAKNESS_DAMAGE })
  })
  return out
}

function buildCharaEffect(die, effectStr, type, val) {
  if (!die || String(die) === "0") return null
  const orientations = String(die).replace(/"/g, '').split(',').map(s => s.trim())
  return {
    orientations,
    text: effectStr || "",
    type: type || "",
    value: parseInt(val, 10) || 0
  }
}

const MOVES_BASE = {}
wazaRaw.forEach(w => {
  const chara = []
  const c1 = buildCharaEffect(w.chara_die1, w.chara_effect1, w.chara_effect_type1, w.chara_effect_value1)
  if (c1) chara.push(c1)
  const c2 = buildCharaEffect(w.chara_die2, w.chara_effect2, w.chara_effect_type2, w.chara_effect_value2)
  if (c2) chara.push(c2)
  const c3 = buildCharaEffect(w.chara_die3, w.chara_effect3, w.chara_effect_type3, w.chara_effect_value3)
  if (c3) chara.push(c3)
  let cost = []
  if (w.waza_energy && String(w.waza_energy) !== "0") {
    cost = String(w.waza_energy).replace(/"/g, '').split(',').map(s => s.trim()).filter(s => s !== "")
  }
  const id = cleanKey(w.id)
  MOVES_BASE[id] = {
    id,
    chara_name: cleanKey(w.chara_name),
    name: w.waza_name,
    // 卡面上印的原文名。localizedMoves 會把 name 換成當地語言，這一欄不換 ——
    // 查卡、對照日文卡表、跟別人講哪一招的時候，中文譯名對不上印刷品。
    nameJa: w.waza_name,
    type: w.waza_type,
    cost,
    baseDamage: parseInt(w.waza_damage, 10) || 0,
    effect: w.waza_effect || "",
    effectType: w.waza_effect_type || "",
    effectValue: parseInt(w.waza_effect_value, 10) || 0,
    // 這一招能不能帶上場。跟角色的 battleReady 同一種 opt-out：沒寫就是能帶。
    //
    // 為了進化セット 的「進化チャンス！」而存在 —— 它要第三顆骰與中途換角色，引擎都
    // 還沒有。卡照樣進資料、查得到、翻譯也有，只是選招畫面不列它。
    battleReady: w.battle_ready !== false,
    chara
  }
})

const STAGE_BY_ID = evolutionStages(charaRaw, wazaRaw)
const LINE_BY_ID = evolutionLines(charaRaw, wazaRaw)

const CHARACTERS_BASE = charaRaw.map(c => {
  const name = cleanKey(c.name)
  const charaMoves = Object.values(MOVES_BASE)
    .filter(m => m.chara_name === name)
    .map(m => m.id)
    .sort((a, b) => {
      const na = Number(a), nb = Number(b)
      if (!isNaN(na) && !isNaN(nb)) return na - nb
      return String(a).localeCompare(String(b))
    })
  return {
    id: cleanKey(c.id),
    name,
    type: c.type,
    weaknesses: buildWeaknesses(c),
    hp: parseInt(c.HP, 10) || 100,
    // 進化過幾次（0／1／2）。一回合擲幾顆能量骰是從這裡算的 —— 見 turnValue.js 的
    // normalDiceFor。
    stage: STAGE_BY_ID.get(cleanKey(c.id)) || 0,
    // 只存相對路徑，網址留到 localizedCharacters 裡才用 asset() 組 —— 在這裡組的話
    // 低流量模式的開關會被定死在模組載入的那一刻，之後切換不會生效。
    imagePath: `image/CHARA/${name}.jpg`,
    // 兩份清單，用途不同：`moves` 是這隻角色印出來的全部招式（機率表、排行、查卡都要
    // 看得到），`battleMoves` 是真的能帶上場的那些。跟角色層級的 battleReady 同一個
    // 原則 —— 不能玩的卡仍然是一張大家想查的卡。
    moves: charaMoves,
    battleMoves: charaMoves.filter(id => MOVES_BASE[id] && MOVES_BASE[id].battleReady !== false),
    // Whether this one can be taken into a battle yet. Opt-out, so a card is playable unless
    // its row says otherwise — a new card is never silently benched by its absence.
    //
    // Only the two battle pickers read it. Everything else — the odds sheet, the tier maker,
    // the type chart — shows the full roster on purpose: a card you cannot play yet is still
    // a card people want to look up.
    battleReady: c.battle_ready !== false
  }
})

// 進化型另外記著它進化前每一個型態的招式，種子排最前面：預設骰是照進化的順序一顆一顆
// 決定的（suggestedDice.js），而那邊只拿得到一隻角色，看不到整份名冊。要等每一隻的 moves
// 都排好才接得起來，所以是第二趟。
const MOVES_BY_CHARACTER_ID = new Map(CHARACTERS_BASE.map(c => [c.id, c.moves]))
CHARACTERS_BASE.forEach(c => {
  const earlier = (LINE_BY_ID.get(c.id) || []).slice(0, -1)
  if (earlier.length > 0) c.lineage = earlier.map(id => MOVES_BY_CHARACTER_ID.get(id) || [])
})

/**
 * 中文名 → 角色 id。
 *
 * 秘笈手冊是中文寫的，章節標題永遠是中文名；`characters` 的 `name` 則跟著介面語言走。
 * 兩者要接得起來，中間就得有一份不隨語言改變的對照 —— 書架的封面圖與屬性底色都靠它。
 *
 * 沒有中文譯名的角色退回原名，對照表因此一定涵蓋整份名冊。
 */
export const CHARACTER_ID_BY_ZH_NAME = new Map(
  CHARACTERS_BASE.map(c => [TRANSLATIONS['zh-TW']?.chara?.[c.id]?.name || c.name, c.id])
)

function localizedMoves(locale) {
  const overlay = TRANSLATIONS[locale] && TRANSLATIONS[locale].waza
  if (!overlay) return MOVES_BASE
  const out = {}
  for (const id in MOVES_BASE) {
    const base = MOVES_BASE[id]
    const tr = overlay[id]
    if (!tr) {
      out[id] = base
      continue
    }
    out[id] = {
      ...base,
      name: tr.name || base.name,
      effect: tr.effect !== undefined ? tr.effect : base.effect,
      chara: base.chara.map((ce, i) => {
        const key = `chara_effect${i + 1}`
        return tr[key] !== undefined ? { ...ce, text: tr[key] } : ce
      })
    }
  }
  return out
}

function localizedCharacters(locale) {
  const overlay = TRANSLATIONS[locale] && TRANSLATIONS[locale].chara
  // 沒有譯名也要走一遍：imageUrl 是在這裡才組的（asset() 在這裡讀 lowData，低流量模式
  // 的開關才跟得上），日文介面沒有 overlay，直接回 CHARACTERS_BASE 會變成每個角色都沒有圖。
  return CHARACTERS_BASE.map(c => {
    const tr = overlay && overlay[c.id]
    return { ...c, name: tr && tr.name ? tr.name : c.name, imageUrl: asset(c.imagePath) }
  })
}

/* ── 選角清單的分組 ──────────────────────────────────────────────────────
   卡的 id 自己就說了它是哪個系列來的：STC = 啟程套組，EBC = 探險盒組。所以分組是從
   既有的 id 讀出來的，不是另外維護一張對照表 —— 多一張表就多一個會跟資料對不上的
   地方，而新卡的 id 一定會有，人卻會忘記去那張表補一筆。

   認不出前綴的歸到 other 而不是丟掉。分組是為了好找，不是為了篩選，一張卡不該因為
   命名規則以後變了就從選角畫面消失。 */
const CHARACTER_GROUP_ORDER = ['starter', 'expedition', 'evolution', 'other']

function groupOf(id) {
  const prefix = String(id || '').trim().slice(0, 3).toUpperCase()
  if (prefix === 'STC') return 'starter'
  if (prefix === 'EBC') return 'expedition'
  if (prefix === 'ESC') return 'evolution'
  return 'other'
}

/**
 * 依系列分組的角色清單。只有 items 不為空的組會出現 —— 探險盒還沒進資料的時候，
 * 畫面上不該有一個空標題在那裡。
 *
 * 組內照 id 排。原本的順序是資料檔的順序（上游給什麼就是什麼，皮卡丘 STC04 排在
 * 最前面），分組之後本來就會重排，順手換成盒子上印的編號順序，跟晶片資訊那一頁一致。
 */
function groupCharacters(list) {
  const byKey = new Map()
  list.forEach(c => {
    const key = groupOf(c.id)
    if (!byKey.has(key)) byKey.set(key, [])
    byKey.get(key).push(c)
  })
  return CHARACTER_GROUP_ORDER
    .filter(key => byKey.has(key))
    .map(key => ({
      key,
      items: byKey.get(key).slice().sort((a, b) => String(a.id).localeCompare(String(b.id)))
    }))
}

const locale = i18n.global.locale
const characters = computed(() => localizedCharacters(locale.value))
const characterGroups = computed(() => groupCharacters(characters.value))
const moves = computed(() => localizedMoves(locale.value))
const isLoading = ref(true)
const loadError = ref(null)
let imagesPreloaded = false

export function useCharacterData() {
  async function initCharacterData() {
    if (imagesPreloaded) {
      isLoading.value = false
      return
    }
    isLoading.value = true
    loadError.value = null
    await Promise.all([preloadEssentialImages(), preloadCharacterImages(CHARACTERS_BASE)])
    imagesPreloaded = true
    isLoading.value = false
  }

  return { characters, characterGroups, moves, isLoading, loadError, loadData: initCharacterData }
}
