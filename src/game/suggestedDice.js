// The dice a player would plausibly build for a given character, worked out from what that
// character's own moves are worth on them.
//
// Several things need to reason about a character on "their own" dice rather than on the
// dice the player happens to be holding — pricing what denying the opponent a die is worth,
// ranking the roster against each other — and they must all use the same build, or their
// numbers can't be compared.
//
// It mirrors the two-step pure-type apply in the dice builder, and for the same reason: the
// two fixed faces draw from different pools, so no single type can fill both. The main type
// takes both sockets and whichever fixed face can hold it; the secondary fills the other
// face, chosen by demand from the pool that face is limited to — it is one face in six, and
// which of the leftover moves it happens to enable is not worth a second search.
//
// Which pure dice, and how many of each, is whatever gives the best two-move rotation
// (turnValue.js). Counting demand instead — the type the costs ask for most — is the obvious
// shortcut, but it answers the wrong question when a character's strongest moves are paid in
// its less common type: カイリュー's costs name みず nine times and かみなり seven, yet its
// rotation is 30.4 on pure water and 31.9 on pure lightning. The rotation is what the ranking
// and the tempo table go on to measure, so the build is chosen by it; nobody builds dice for
// the moves they won't be casting.
//
// The dice of a build are each pure, but they need not all be the same type. One move that
// wants a single energy of another type is better served by one die of that type than by a
// spare face on every die — see suggestedBuild for how the mix is searched.
//
// 這裡 import moveExpectedValue 不會成環：它與 energyPayment、turnValue 都不回頭 import
// 這個檔案。tempoValue 會 import 這裡，所以反過來不能用它 —— 見 rotationOn 的說明。
import { CONVEX_TYPES, CONCAVE_TYPES } from './diceParts'
import { enumerateRolls } from './energyPayment'
import { moveExpectedValue } from './moveExpectedValue'
import { NORMAL_DICE, normalDiceFor, sustainableValue } from './turnValue'

export const COLORLESS = '無色'

// What to assume the opponent last cast, for the one move that copies its printed damage.
//
// It is a deliberate over-estimate: the roster's median printed damage is 20, and 40 is
// nearer the top of what gets cast. Copying is only worth doing after the opponent commits
// something worth copying, so the interesting question is what the move is worth when the
// player would actually reach for it, not what it averages against a random turn. The odds
// view exposes the figure so it can be dialled down.
export const ASSUMED_ENEMY_LAST_DAMAGE = 40

// A rotation has to beat the incumbent by more than this to take the build over. It is float
// noise and nothing else: two types whose rotations really are equal (moves that score nothing
// on either, say) must not be split by rounding, and when they tie the more demanded type keeps it.
const TIE_EPSILON = 1e-9

// Every type the moves name, most demanded first. Colourless is payable by anything, so it
// says nothing about which type to build towards.
//
// Equal counts fall back to the order the types are listed in diceParts — a fixed order,
// not the order the moves happen to be listed in, so that reordering a character's moves
// can never change its dice.
const TYPE_ORDER = [...CONVEX_TYPES, ...CONCAVE_TYPES]

function demandedTypes(moveList, pool) {
  const tally = new Map()
  moveList.forEach(mv => mv.cost.forEach(type => {
    if (type === COLORLESS) return
    if (pool && !pool.includes(type)) return
    tally.set(type, (tally.get(type) || 0) + 1)
  }))
  return [...tally]
    .sort((a, b) => b[1] - a[1] || TYPE_ORDER.indexOf(a[0]) - TYPE_ORDER.indexOf(b[0]))
    .map(([type]) => type)
}

export function pureDie(mainType, secondaryType) {
  const mainIsConvex = CONVEX_TYPES.includes(mainType)
  return {
    convexType: mainIsConvex ? mainType : secondaryType,
    concaveType: mainIsConvex ? secondaryType : mainType,
    singleSlots: [{ type: mainType }, { type: mainType }],
    dualSlots: [{ types: [mainType, mainType] }, { types: [mainType, mainType] }]
  }
}

// What the character's best two moves alternate for on these dice.
//
// Valued the way the ranking values a move by default — reduction as HP kept, the assumed
// last damage for the copy move — but without a tempo table: the table is itself built from
// these builds (tempoValue.js), so it can't be an input to them. Denial effects therefore
// count for nothing here, and the conditional-move weighting the ranking layers on top is
// left out too; both refine what a build is worth, not which build a player would bring.
function rotationOn(moveList, dice) {
  const rolls = enumerateRolls(dice)
  const scores = moveList.map(mv => moveExpectedValue(mv, {
    rolls,
    enemyDice: dice,
    countDefensiveValue: true,
    enemyLastDamage: ASSUMED_ENEMY_LAST_DAMAGE
  }).ev)
  return sustainableValue(scores)
}

// The die of a build that the others are measured against: its most common one, the earliest
// on a tie. It is what "more of the same" means when a caller asks for extra dice, and what
// the two type icons beside a ranking row show.
function commonestDie(dice) {
  // Compared by what is on them, not by identity: two stages each build their own water die.
  const keys = dice.map(die => JSON.stringify(die))
  let best = null
  let bestCount = 0
  dice.forEach((die, i) => {
    const count = keys.filter(key => key === keys[i]).length
    if (count > bestCount) {
      best = die
      bestCount = count
    }
  })
  return best
}

const mainTypeOf = die => die.singleSlots[0].type
const secondaryTypeOf = die => (CONVEX_TYPES.includes(mainTypeOf(die)) ? die.concaveType : die.convexType)

// One pure die per type these moves name, most demanded first.
//
// The odd face goes to whatever the moves ask for most from the other pool. When they ask for
// nothing there the choice is arbitrary, so it copies the dice already in the build: a die
// that differs from its neighbours for no reason reads as a decision, and is not one.
//
// Trying every odd face instead was measured and left out. It finds ゲッコウガ a slightly
// better three (28.9 against 28.8) but it also talks ヤミラミ into a mix that is 0.03 better
// here and 2.4 worse on the ranking, whose tempo table prices the denials this file can't
// see (see rotationOn). A wider search is only as good as what it is searching for.
function candidateDice(moveList, existing) {
  return demandedTypes(moveList, null).map(type => {
    const otherPool = CONVEX_TYPES.includes(type) ? CONCAVE_TYPES : CONVEX_TYPES
    const inherited = existing.map(die => (otherPool === CONCAVE_TYPES ? die.concaveType : die.convexType))[0]
    return pureDie(type, demandedTypes(moveList, otherPool)[0] || inherited || otherPool[0])
  })
}

// Every way to pick `size` dice out of the candidates, as index lists in ascending order.
// Ascending matters: with the candidates most demanded first, the pure build of the most
// demanded type comes out first and the mixes after it, which is the order ties are broken in.
function multisets(candidateCount, size, from = 0) {
  if (size === 0) return [[]]
  const out = []
  for (let i = from; i < candidateCount; i++) {
    multisets(candidateCount, size - 1, i).forEach(rest => out.push([i, ...rest]))
  }
  return out
}

// A later option has to do strictly better to replace the incumbent, so a tie keeps whatever
// was tried first.
function bestOf(options, score) {
  let best = null
  let bestScore = -Infinity
  options.forEach(option => {
    const value = score(option)
    if (value > bestScore + TIE_EPSILON) {
      best = option
      bestScore = value
    }
  })
  return best
}

// The dice a basic form brings: the best NORMAL_DICE-dice rotation over every mix of its
// candidate dice, not just the pure builds. Mixing rarely wins — on the printed roster it is
// ゲッコウガ alone — but ruling it out is an assumption, and it is cheap to check: three dice
// from ゲッコウガ's five candidates, the most any character has, is thirty-five builds.
function startingDice(moveList, fallbackType) {
  const candidates = candidateDice(moveList, [])
  if (candidates.length === 0) {
    if (!fallbackType) return null
    const otherPool = CONVEX_TYPES.includes(fallbackType) ? CONCAVE_TYPES : CONVEX_TYPES
    const die = pureDie(fallbackType, otherPool[0])
    return Array.from({ length: NORMAL_DICE }, () => die)
  }
  if (candidates.length === 1) return Array.from({ length: NORMAL_DICE }, () => candidates[0])
  const builds = multisets(candidates.length, NORMAL_DICE).map(picks => picks.map(i => candidates[i]))
  return bestOf(builds, dice => rotationOn(moveList, dice))
}

// The one die an evolution adds: whichever candidate does most for the form that has just
// evolved, thrown alongside the dice already there.
function addedDie(moveList, dice) {
  const candidates = candidateDice(moveList, dice)
  if (candidates.length === 0) return commonestDie(dice)
  if (candidates.length === 1) return candidates[0]
  return bestOf(candidates, die => rotationOn(moveList, [...dice, die]))
}

/**
 * @param {object} character  a roster entry, with `moves` as a list of ids. An evolved one
 *                            also carries `lineage`: the move lists of the forms it evolved
 *                            through, basic form first.
 * @param {object} movesById  every move, keyed by id
 * @param {number} [count]    how many dice to return. Defaults to what this character throws
 *                            on a normal turn. Asking for more repeats the build's commonest
 *                            die (the tempo table wants room to price "gain a die", and the
 *                            nearest guess at an extra die is another like the ones in hand);
 *                            asking for fewer keeps the earliest, the ones brought first.
 * @returns {{mainType, secondaryType, dice, moveList}|null} null if the character has no
 *          moves, or none that name a type — nothing to build towards. `mainType` and
 *          `secondaryType` describe the commonest die; `dice` is the build itself and need
 *          not be one die repeated.
 */
export function suggestedBuild(character, movesById, count = normalDiceFor(character)) {
  const resolve = ids => (ids || []).map(id => movesById[id]).filter(Boolean)
  const moveList = resolve(character.moves)
  if (moveList.length === 0) return null

  // Dice are built before the game and evolving only adds one to the throw — the ones already
  // on the table stay. So a line's build is decided in the order the game reaches it: the
  // basic form's three first, then one more die each time it evolves, chosen for the form it
  // has just become. An evolved character judged on its own would get dice its earlier
  // stages can't use: カメックス alone wants five pure かくとう for きあいだま, which leaves
  // カメール, a turn earlier on the same dice, paying for nothing (0.3 against 34.6 on water).
  // Built in order it is four みず and one かくとう, and better than either pure build.
  const stages = [...(character.lineage || []).map(resolve).filter(list => list.length > 0), moveList]

  let dice = startingDice(stages[0], character.type)
  if (!dice) return null
  stages.slice(1).forEach(list => { dice = [...dice, addedDie(list, dice)] })

  const common = commonestDie(dice)
  while (dice.length < count) dice = [...dice, common]
  return {
    mainType: mainTypeOf(common),
    secondaryType: secondaryTypeOf(common),
    moveList,
    dice: dice.slice(0, count)
  }
}
