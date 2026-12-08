// What it's worth to take something away from the opponent — a die, their character die,
// their damage, one of their moves — expressed in the same HP currency as the rest of the
// expected-value model, so it can be added to a move's figure rather than sitting beside it.
//
// Every one of those effects is the same question, so they share one estimator:
//
//   value = the best expected value the opponent could commit to  -  the best they can
//           commit to under the restriction
//
// It has to be a maximum over their moves at each restriction, not one move re-scored: the
// move is chosen before the dice are thrown (pickMove -> diceRoll), so a player denied a die
// picks a cheaper move rather than casting the expensive one and failing. Roughly a quarter
// of the roster does exactly that when a die is taken away.
//
// Two things this deliberately does NOT do:
//
//   - It doesn't consult the player's own dice. The opponent brings dice suited to their own
//     moves, so assuming they roll the player's build understates their baseline (a build
//     tuned for one character is a poor build for another) and halves the answer. Their build
//     is inferred from what their own moves cost instead.
//   - It doesn't recurse. Valuing the opponent's tempo moves needs a table, and building the
//     table needs the opponent's values. The way out is iteration, not recursion: the first
//     pass values their tempo moves at zero, and each later pass re-runs the whole table with
//     the previous pass's numbers standing in. Left at pass one, "you may deal no damage next
//     turn" reads as "you may do nothing next turn", which overvalues it by about a fifth.
//     Three passes reach a fixed point.
//
// One more thing it does NOT do: average over everybody. See REFERENCE_COUNT.
import { enumerateRolls, forcedRerollRolls } from './energyPayment'
import { ASSUMED_ENEMY_LAST_DAMAGE, suggestedBuild } from './suggestedDice'
import { sustainableValue, DECK_SIZE, NORMAL_DICE, normalDiceFor } from './turnValue'
import { moveExpectedValue } from './moveExpectedValue'

// The first turn of a game throws 2 dice, which this doesn't model — a denial on turn one is
// worth more than the figure here, not less.
const MAX_DICE = NORMAL_DICE + 2
const PASSES = 3

// How many opponents each price is averaged over, strongest first.
//
// Averaging over the whole roster answers "against an unknown opponent", and that is the
// wrong question for a figure read before a tournament: the opponent is someone's best pick,
// and the bottom third of the roster drags the mean down by about a fifth. Denying a die
// prices at 8.7 averaged over all fifteen, 9.6 over the strongest eight, 10.2 over the
// strongest five.
//
// Narrowing further stops helping. At three the answer is hostage to a single card, and the
// table stops moving in one direction — denying a die gets dearer while denying the
// character die gets cheaper and handing out dice gets worth less. That is noise, not a
// sharper read on the meta, and a table whose rows assume different opponents can't be
// compared row to row.
export const REFERENCE_COUNT = 5

// What the owner can sustain, under whatever restriction is being priced. The no-repeat
// rule applies to them as much as to anyone, so this is their best two alternating.
function bestCommittable(deck, dice, table, { normalDice = NORMAL_DICE, dieCount = normalDice, charaDiceInPlay = true, charaDieRerolls = 0, forcedRerolls = 0, rerollCache = null, nullifyDamage = false, bannedId = null, countDefensiveValue = true } = {}) {
  if (dieCount <= 0) return 0
  const rolls = enumerateRolls(dice.slice(0, dieCount))
  const scores = []
  deck.forEach(mv => {
    if (bannedId !== null && mv.id === bannedId) return
    // 逼對手重擲是針對他「選好的那一招」下的，所以每一招的骰面分布都不一樣，不能共用
    // 上面那份 rolls。
    const result = moveExpectedValue(mv, {
      rolls: forcedRerolls > 0 ? rerolledFor(mv, dice.slice(0, dieCount), forcedRerolls, rerollCache) : rolls,
      enemyDice: dice.slice(0, normalDice),
      charaDiceInPlay,
      charaDieRerolls,
      tempoValues: table,
      countDefensiveValue,
      enemyLastDamage: ASSUMED_ENEMY_LAST_DAMAGE
    })
    // Nullification stops the damage reaching its target; whatever the move does to its own
    // caster, and whatever tempo it buys, still happens.
    scores.push(nullifyDamage ? result.ev - result.evDamage : result.ev)
  })
  return sustainableValue(scores)
}

/**
 * 這一招被逼著重擲 n 顆之後的骰面分布。
 *
 * 平手規則要知道「哪個屬性算錢」—— DAMAGE_EXTRA_ENE_* 那類招式的傷害按該屬性的數量算，
 * 所以逼人重擲的一方會優先把那個屬性洗掉。沒有那種效果的招就用招式本身的屬性。
 *
 * 分布只跟骰子、費用、顆數有關，跟估值表無關，所以三輪迭代可以共用同一份快取。
 */
function rerolledFor(mv, dice, n, cache) {
  const perEnergy = [mv.effectType, ...(mv.chara || []).map(ce => ce.type)]
    .map(type => /^DAMAGE_EXTRA_ENE_(.+)$/.exec(type || ''))
    .find(Boolean)
  const countedType = perEnergy ? perEnergy[1] : mv.type
  // 骰子在同一個角色裡是固定的，所以顆數就足以辨識是哪一段。
  const key = `${dice.length}|${n}|${(mv.cost || []).join(',')}|${countedType}`
  if (cache && cache.has(key)) return cache.get(key)
  const rolls = forcedRerollRolls(dice, mv.cost, n, countedType)
  if (cache) cache.set(key, rolls)
  return rolls
}

// What one restriction costs the strongest few opponents, which is what the caster is
// buying. Two filters, in this order:
//
//   - A character who *gains* from a restriction says nothing about what that restriction
//     costs. ファイヤー's もえつきる takes -80 on three of its character die's six faces, so
//     blocking that die is a gift worth 3.0 to them — averaging that gift in prices "block
//     their character die" below what it costs everyone else. Beneficiaries are dropped per
//     key rather than by name, so a future card of the same shape is handled without a
//     special case, and a character only drops out of the keys it actually benefits from:
//     ファイヤー is still the worst-hit on the combined dice-and-character-die row and counts
//     there. If a restriction somehow helps everyone, the unfiltered roster is used rather
//     than nothing.
//   - Of whoever is left, the strongest REFERENCE_COUNT by what they can commit to. Strength
//     is the ranking key, not the size of the drop — sorting by the drop itself would pick
//     the opponents a restriction happens to hurt most, which is a way of assuming the
//     answer.
function referenceMean(rows, key) {
  const hurt = rows.filter(row => row[key] > 0)
  const pool = (hurt.length > 0 ? hurt : [...rows])
    .sort((a, b) => b.base - a.base)
    .slice(0, REFERENCE_COUNT)
  if (pool.length === 0) return 0
  // A restriction is never worth less than nothing to whoever imposes it: they can decline
  // to use it, and the float noise from a character who ignores the die outright is not a
  // reason to pay them.
  return Math.max(0, pool.reduce((sum, row) => sum + row[key], 0) / pool.length)
}

function tableFromPass(roster, previous, countDefensiveValue) {
  const rows = []
  roster.forEach(({ dice, moveList, rerollCache }) => {
    const rolls = enumerateRolls(dice.slice(0, NORMAL_DICE))
    const scored = moveList
      .map(mv => ({
        mv,
        ev: moveExpectedValue(mv, { rolls, enemyDice: dice.slice(0, NORMAL_DICE), tempoValues: previous, countDefensiveValue, enemyLastDamage: ASSUMED_ENEMY_LAST_DAMAGE }).ev
      }))
      .sort((a, b) => b.ev - a.ev)
    // The four moves they'd have brought, since a real opponent picks four, not the whole
    // list. It matters most for move-binding, whose whole value is the gap to the next best.
    const deck = scored.slice(0, DECK_SIZE).map(entry => entry.mv)
    const topId = scored.length > 0 ? scored[0].mv.id : null

    const at = opts => bestCommittable(deck, dice, previous, { ...opts, rerollCache, countDefensiveValue })
    const base = at({})
    rows.push({
      base,
      denyDice1: base - at({ dieCount: NORMAL_DICE - 1 }),
      denyDice2: base - at({ dieCount: NORMAL_DICE - 2 }),
      denyCharaDie: base - at({ charaDiceInPlay: false }),
      denyDice2AndChara: base - at({ dieCount: NORMAL_DICE - 2, charaDiceInPlay: false }),
      nullifyDamage: base - at({ nullifyDamage: true }),
      bindMove: base - at({ bannedId: topId }),
      gainDice1: at({ dieCount: NORMAL_DICE + 1 }) - base,
      gainDice2: at({ dieCount: MAX_DICE }) - base,
      forcedReroll1: base - at({ forcedRerolls: 1 }),
      forcedReroll2: base - at({ forcedRerolls: 2 })
    })
  })

  const out = {}
  Object.keys(rows[0] || {}).forEach(key => {
    out[key] = referenceMean(rows, key)
  })
  return out
}

// 一個物件，每個欄位第一次被讀的時候才呼叫對應的函式，之後回同一個值。欄位照樣列舉得
// 到，所以展開或序列化會把每一列都算出來 —— 結果一樣，只是省不到時間。
function lazyValues(compute) {
  const out = {}
  Object.keys(compute).forEach(key => {
    let value
    let done = false
    Object.defineProperty(out, key, {
      enumerable: true,
      get() {
        if (!done) {
          value = compute[key]()
          done = true
        }
        return value
      }
    })
  })
  return out
}

/**
 * 同一個問題，但問的是自己：少一顆骰、少兩顆骰、多一顆骰，對「這一副牌組、這一組骰子」
 * 值多少 HP。
 *
 * 跟 buildTempoTable 的差別不在算法，在對象。那張表要回答的是「拿走對手的骰子值多少」，
 * 而對手是誰不知道，只能對最強的幾隻取平均再用那個平均去代；自己少骰子沒有這個未知數
 * —— 牌組是哪一副、骰子長什麼樣，畫面上都擺著，直接算就有確切的數字，不必借別人的平均。
 *
 * 一樣不遞迴：裡面替每一招估值時用的是傳進來的對手表，不是自己這張 —— 否則「我少兩顆骰」
 * 的代價要先知道「我少兩顆骰」的代價。一輪就停，跟 buildTempoTable 的迭代同一個理由。
 *
 * @param {object} character  一筆角色資料，`moves` 是招式 id 陣列
 * @param {object} movesById  全部招式，以 id 為鍵
 * @param {Array}  dice       這個人實際帶的骰子。不足 normalDice + 2 顆時補最後一顆 —— 要加骰
 *   就得先知道加的是什麼骰，而最接近的猜測是「再來一顆跟現在同款的」。
 * @param {object} table      對手表，給裡層估值用
 * @param {number} [options.normalDice]  這個人平常一回合擲幾顆，預設是這隻角色自己的顆數
 *   （normalDiceFor），不是 `dice` 的長度 —— 玩家可以把一組裝到七顆，拿七顆當基準的話
 *   「多兩顆」要窮舉到 6^9。「少一顆」「多一顆」都是相對這個數字說的：進化到最終型的角色
 *   平常擲 5 顆，她少兩顆是剩 3 顆，不是剩 1 顆。
 * @returns {object|null} denyDice1 / denyDice2 / denyCharaDie / gainDice1 / gainDice2 /
 *   rerollCharaDie1 / rerollCharaDie2
 */
export function selfDiceValues(character, movesById, dice, table, options = {}) {
  const { countDefensiveValue = true, normalDice = normalDiceFor(character) } = options
  const moveList = (character?.moves || []).map(id => movesById[id]).filter(Boolean)
  if (moveList.length === 0 || !dice || dice.length === 0) return null

  const maxDice = normalDice + 2
  const padded = dice.slice(0, maxDice)
  while (padded.length < maxDice) padded.push(padded[padded.length - 1])

  const rolls = enumerateRolls(padded.slice(0, normalDice))
  const deck = moveList
    .map(mv => ({
      mv,
      ev: moveExpectedValue(mv, {
        rolls,
        enemyDice: padded.slice(0, normalDice),
        tempoValues: table,
        countDefensiveValue,
        enemyLastDamage: ASSUMED_ENEMY_LAST_DAMAGE
      }).ev
    }))
    .sort((a, b) => b.ev - a.ev)
    .slice(0, DECK_SIZE)
    .map(entry => entry.mv)

  const at = opts => bestCommittable(deck, padded, table, { normalDice, ...opts, countDefensiveValue })
  // 下限 0，跟 referenceMean 同一個理由：限制不會反過來付錢給承受的人，負號只會是
  // 「這副牌組根本用不到那顆骰」的浮點雜訊。
  const drop = v => Math.max(0, v)
  let base = null
  const baseline = () => (base === null ? (base = at({})) : base)
  // 每一列都是被讀到才算，算過就留著。大多數角色的招式只會問其中一兩列，而「多兩顆骰」
  // 那一列要把骰面窮舉到 normalDice + 2 顆：三顆骰的角色是 6^5，進化到最終型是 6^7，
  // 一隻就要三分之一秒 —— 替一張沒有任何招式會讀的數字付這個時間不值得。
  return lazyValues({
    denyDice1: () => drop(baseline() - at({ dieCount: normalDice - 1 })),
    denyDice2: () => drop(baseline() - at({ dieCount: normalDice - 2 })),
    denyCharaDie: () => drop(baseline() - at({ charaDiceInPlay: false })),
    gainDice1: () => drop(at({ dieCount: normalDice + 1 }) - baseline()),
    gainDice2: () => drop(at({ dieCount: maxDice }) - baseline()),
    // 重擲是加法，量的是同一副牌組在命中率提高後多賺多少 —— 跟 denyCharaDie 量的
    // 「骰子沒了得換招」不是同一件事，所以分開測。
    rerollCharaDie1: () => drop(at({ charaDieRerolls: 1 }) - baseline()),
    rerollCharaDie2: () => drop(at({ charaDieRerolls: 2 }) - baseline())
  })
}

/**
 * Prices every "deny the opponent something" effect against the strongest few of the roster.
 *
 * The result is a property of the card pool, not of the player's own build, so it doesn't
 * move when they edit their dice — and it only needs computing once per data set.
 *
 * 印出來的全角色大約 1 秒，其中約一半是重擲那兩列 —— 它要把每一種原始骰面乘上每一種重擲
 * 結果。所以呼叫端務必把結果留著，不要每次都重算。
 *
 * @param {Array}  characters  roster entries, each with a `moves` array of move ids
 * @param {object} movesById   every move, keyed by id
 * @returns {object} values in HP, keyed by restriction
 */
export function buildTempoTable(characters, movesById, options = {}) {
  // Damage reduction is HP kept, and what a denial costs is measured in the same currency as
  // everything the opponent could otherwise have done — so it counts here for the same reason
  // it counts in the tier list. Leaving it out understated the baseline for the three
  // characters built around it: イワーク's best committable turn is 26.3 without it and 34.5
  // with, and a die taken from them is worth accordingly more.
  const { countDefensiveValue = true } = options

  const roster = characters
    .map(character => suggestedBuild(character, movesById, MAX_DICE))
    .filter(Boolean)
    // 重擲分布算一次就能給三輪用，快取掛在角色身上（骰子是角色的）。
    .map(entry => ({ ...entry, rerollCache: new Map() }))

  if (roster.length === 0) return null

  let table = null
  for (let pass = 0; pass < PASSES; pass++) {
    table = tableFromPass(roster, table, countDefensiveValue)
  }
  return table
}
