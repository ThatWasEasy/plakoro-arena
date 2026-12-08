// 預設骰的主屬性是「最強兩招輪替期望效益最高」的那個，不是招式費用裡出現最多次的那個。
//
// 角色與招式直接從 cards.json 轉，只轉 suggestedBuild 與期望值模型會讀到的欄位。不經過
// useCharacterData 是因為它 import 了 vue-i18n 與瀏覽器 API，在 node 底下載入就會炸；
// 欄位的轉法照抄那邊（id 修剪、cost 拆逗號、角色骰效果收成 chara 陣列），兩邊對不上的話
// 這裡的數字會跟排行頁不一樣。
import { describe, it, expect } from 'vitest'
import { suggestedBuild } from './suggestedDice'
import { evolutionLines, evolutionStages } from './evolution'
import cards from '../data/cards.json'

const clean = v => (v === null || v === undefined ? v : String(v).trim())

function charaEffect(die, text, type, value) {
  if (!die || String(die) === '0') return null
  return {
    orientations: String(die).replace(/"/g, '').split(',').map(s => s.trim()),
    text: text || '',
    type: type || '',
    value: parseInt(value, 10) || 0
  }
}

const MOVES = {}
cards.waza.forEach(w => {
  const id = clean(w.id)
  MOVES[id] = {
    id,
    chara_name: clean(w.chara_name),
    name: w.waza_name,
    type: w.waza_type,
    cost: w.waza_energy && String(w.waza_energy) !== '0'
      ? String(w.waza_energy).replace(/"/g, '').split(',').map(s => s.trim()).filter(Boolean)
      : [],
    baseDamage: parseInt(w.waza_damage, 10) || 0,
    effect: w.waza_effect || '',
    effectType: w.waza_effect_type || '',
    effectValue: parseInt(w.waza_effect_value, 10) || 0,
    chara: [1, 2, 3]
      .map(i => charaEffect(w[`chara_die${i}`], w[`chara_effect${i}`], w[`chara_effect_type${i}`], w[`chara_effect_value${i}`]))
      .filter(Boolean)
  }
})

const STAGES = evolutionStages(cards.chara, cards.waza)
const LINES = evolutionLines(cards.chara, cards.waza)

function movesOf(id) {
  const name = clean(cards.chara.find(row => clean(row.id) === id).name)
  return Object.values(MOVES).filter(m => m.chara_name === name).map(m => m.id).sort()
}

function character(id) {
  const c = cards.chara.find(row => clean(row.id) === id)
  const earlier = LINES.get(id).slice(0, -1)
  return {
    id,
    name: clean(c.name),
    type: c.type,
    hp: parseInt(c.HP, 10) || 100,
    stage: STAGES.get(id) || 0,
    moves: movesOf(id),
    ...(earlier.length > 0 ? { lineage: earlier.map(movesOf) } : {})
  }
}

// 招式本身沒有傷害也沒有效果，所以不管組哪個屬性，輪替都是 0 —— 純粹的平手。
function blankMove(id, cost) {
  return { id, name: id, type: cost[0], cost, baseDamage: 0, effect: '', effectType: '', effectValue: 0, chara: [] }
}

function syntheticCharacter(moveList) {
  const movesById = Object.fromEntries(moveList.map(mv => [mv.id, mv]))
  return { character: { id: 'T', name: 'T', type: null, hp: 100, moves: moveList.map(mv => mv.id) }, movesById }
}

describe('suggestedBuild main type', () => {
  it('カイリュー builds lightning: its costs ask for water more, but its best rotation is on かみなり', () => {
    const build = suggestedBuild(character('STC11-001'), MOVES)
    expect(build.mainType).toBe('かみなり')
    expect(build.dice).toHaveLength(3)
  })

  it('ピカチュウ keeps the build the demand rule already gave it', () => {
    const build = suggestedBuild(character('STC04-001'), MOVES)
    expect(build.mainType).toBe('かみなり')
    expect(build.secondaryType).toBe('あく')
  })

  // tempo 表要 5 顆再切回 3 顆。多要的那幾顆只是「再來一顆同款的」，不能回頭改掉前三顆
  // —— 否則同一隻角色在排行表與 tempo 表會是兩副骰。フリーザー 在五顆上重選的話會從
  // ひこう 換成 みず（貴的水招付得起了），所以拿它守這一條。
  it('asking for more dice repeats the build, it does not re-choose it', () => {
    const articuno = character('EBC01-003')
    const three = suggestedBuild(articuno, MOVES)
    const five = suggestedBuild(articuno, MOVES, 5)
    expect(three.mainType).toBe('ひこう')
    expect(five.mainType).toBe('ひこう')
    expect(five.dice).toHaveLength(5)
    expect(five.dice.slice(0, 3)).toEqual(three.dice)
    expect(five.dice[4]).toEqual(three.dice[0])
  })

  it('breaks a tie towards the more demanded type, whatever order the moves are listed in', () => {
    const fire1 = blankMove('f1', ['ほのお'])
    const fire2 = blankMove('f2', ['ほのお', '無色'])
    const grass = blankMove('g1', ['くさ'])
    for (const order of [[grass, fire1, fire2], [fire1, grass, fire2], [fire2, fire1, grass]]) {
      const { character: c, movesById } = syntheticCharacter(order)
      expect(suggestedBuild(c, movesById).mainType).toBe('ほのお')
    }
  })

  it('breaks an exact tie in demand by a fixed type order, not by how the moves are listed', () => {
    const fire = blankMove('f1', ['ほのお'])
    const grass = blankMove('g1', ['くさ'])
    const a = syntheticCharacter([grass, fire])
    const b = syntheticCharacter([fire, grass])
    // くさ is listed before ほのお in diceParts' CONVEX_TYPES.
    expect(suggestedBuild(a.character, a.movesById).mainType).toBe('くさ')
    expect(suggestedBuild(b.character, b.movesById).mainType).toBe('くさ')
  })
})

const mainOf = die => die.singleSlots[0].type

// 每顆都是純屬骰，但不必同一種屬性。
describe('混搭', () => {
  // ゲッコウガ 的招提到五種屬性，是名冊裡唯一開場就混搭的：くさ 兩顆、あく 一顆。
  it('ゲッコウガ 的三顆不是同一種：くさ 兩顆、あく 一顆', () => {
    const build = suggestedBuild(character('EBC02-001'), MOVES)
    expect(build.dice.map(mainOf).sort()).toEqual(['あく', 'くさ', 'くさ'].sort())
    expect(build.mainType).toBe('くさ')
    expect(build.secondaryType).toBe('あく')
  })

  it('整份名冊：把招式的排列順序打亂，組出來的骰一顆都不變', () => {
    const faces = build => build.dice.map(die => JSON.stringify(die)).sort()
    cards.chara.map(row => character(clean(row.id))).forEach(c => {
      const expected = faces(suggestedBuild(c, MOVES))
      const orders = [[...c.moves].reverse(), [...c.moves].sort(), [...c.moves.slice(1), c.moves[0]]]
      orders.forEach(moves => {
        const lineage = (c.lineage || []).map(list => [...list].reverse())
        expect(faces(suggestedBuild({ ...c, moves, lineage }, MOVES)), c.id).toEqual(expected)
      })
    })
  }, 20000)

  it('混搭只有在嚴格比較好的時候才出現 —— 平手留給純的', () => {
    const fire = blankMove('f1', ['ほのお'])
    const grass = blankMove('g1', ['くさ'])
    const { character: c, movesById } = syntheticCharacter([fire, grass])
    expect(suggestedBuild(c, movesById).dice.map(mainOf)).toEqual(['くさ', 'くさ', 'くさ'])
  })
})

// 骰子是開場組好的，進化只是多擲一顆，原本的不換。
describe('進化線的骰是照進化的順序一顆一顆決定的', () => {
  const squirtle = suggestedBuild(character('STC03-001'), MOVES)
  const wartortle = suggestedBuild(character('ESC03-002'), MOVES)
  const blastoise = suggestedBuild(character('ESC03-003'), MOVES)

  it('進化後的骰是進化前的骰再加一顆', () => {
    expect(wartortle.dice).toHaveLength(4)
    expect(blastoise.dice).toHaveLength(5)
    expect(wartortle.dice.slice(0, 3)).toEqual(squirtle.dice)
    expect(blastoise.dice.slice(0, 4)).toEqual(wartortle.dice)
  })

  // 只看 カメックス 自己的話，きあいだま 會把五顆全拉去 かくとう，而那組骰早一回合在
  // カメール 手上一招都付不起。照順序組出來是四水一鬥，比全水、全鬥都好。
  it('カメックス 是四顆 みず 加最後一顆 かくとう', () => {
    expect(blastoise.dice.map(mainOf)).toEqual(['みず', 'みず', 'みず', 'みず', 'かくとう'])
    expect(blastoise.mainType).toBe('みず')
  })

  it('沒有理由不一樣的骰就長得一樣 —— 四顆水骰是同一顆', () => {
    blastoise.dice.slice(1, 4).forEach(die => expect(die).toEqual(blastoise.dice[0]))
  })

  it('另外兩條線從頭到尾都是同一種屬性', () => {
    ;[['STC01-001', 'ESC01-002', 'ESC01-003'], ['STC02-001', 'ESC02-002', 'ESC02-003']].forEach(line => {
      const kinds = new Set(line.flatMap(id => suggestedBuild(character(id), MOVES).dice.map(mainOf)))
      expect(kinds.size, line.join(' → ')).toBe(1)
    })
  })

  it('沒帶 lineage 的進化型不會壞：照自己的招式組三顆，不足的補同款', () => {
    const alone = { ...character('ESC03-003') }
    delete alone.lineage
    const build = suggestedBuild(alone, MOVES)
    expect(build.dice).toHaveLength(5)
    expect(build.dice[4]).toEqual(build.dice[3])
  })
})
