// 角色物件上的 stage 是排行與機率表知道「這隻擲幾顆骰」的唯一來源。evolution.js 數得對
// 還不夠 —— 數出來的結果沒有放到角色身上的話，每一隻都安靜地當成種子、照三顆算，而那正是
// 這個欄位要修掉的症狀。所以這裡載入真的那一份，不是自己轉一份。
//
// 這個模組一載入就會碰 document 與 localStorage（i18n 設 <html lang>、低流量模式切 class），
// 所以先墊上最小的替身再動態 import。
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { normalDiceFor } from '../game/turnValue'
import { suggestedBuild, ASSUMED_ENEMY_LAST_DAMAGE } from '../game/suggestedDice'
import { rankCharacters } from '../game/characterRanking'
import { buildTempoTable, selfDiceValues } from '../game/tempoValue'
import { moveExpectedValue } from '../game/moveExpectedValue'
import { enumerateRolls } from '../game/energyPayment'

let characters
let moves

beforeAll(async () => {
  const store = new Map()
  vi.stubGlobal('document', {
    documentElement: { classList: { toggle() {}, add() {}, remove() {} }, style: { setProperty() {} }, setAttribute() {} },
    addEventListener() {},
    createElement: () => ({ style: {} })
  })
  vi.stubGlobal('localStorage', {
    getItem: key => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => { store.set(key, String(value)) },
    removeItem: key => { store.delete(key) }
  })
  vi.stubGlobal('window', {
    addEventListener() {},
    location: { href: 'http://localhost/', search: '', pathname: '/' },
    matchMedia: () => ({ matches: false, addEventListener() {} })
  })
  const { useCharacterData } = await import('./useCharacterData')
  const data = useCharacterData()
  characters = data.characters.value
  moves = data.moves.value
})

// 替身只借到這個檔案跑完：關掉 isolate 跑的時候，別的測試檔會讀到同一個 window。
afterAll(() => { vi.unstubAllGlobals() })

const byId = id => characters.find(c => c.id === id)

describe('角色帶著自己的進化階段', () => {
  it('三條進化線各是 0 → 1 → 2', () => {
    ;[
      ['STC01-001', 'ESC01-002', 'ESC01-003'],
      ['STC02-001', 'ESC02-002', 'ESC02-003'],
      ['STC03-001', 'ESC03-002', 'ESC03-003']
    ].forEach(line => {
      expect(line.map(id => byId(id).stage), line.join(' → ')).toEqual([0, 1, 2])
    })
  })

  it('每一隻都有 stage，沒有 undefined', () => {
    characters.forEach(c => expect(Number.isInteger(c.stage), c.id).toBe(true))
  })

  it('所以進化型的預設骰是 4 顆與 5 顆，其他人 3 顆', () => {
    characters.forEach(c => {
      const build = suggestedBuild(c, moves)
      expect(build.dice.length, c.id).toBe(normalDiceFor(c))
    })
    expect(suggestedBuild(byId('ESC02-002'), moves).dice).toHaveLength(4)
    expect(suggestedBuild(byId('ESC02-003'), moves).dice).toHaveLength(5)
    expect(suggestedBuild(byId('STC02-001'), moves).dice).toHaveLength(3)
  })
})

// 噴火龍的烈焰加速讓自己多兩顆骰。「多兩顆」值多少要看平常擲幾顆 —— 五顆的角色多兩顆
// 是七顆，不是五顆。排行表若還拿三顆當基準，這一招的分數會偏低而不會報錯。
describe('「多一顆／少一顆」的基準預設是進化型自己的顆數（排行表與機率表都吃這個預設）', () => {
  it('噴火龍的烈焰加速：分數等於照五顆估的，不等於照三顆估的', () => {
    const table = buildTempoTable(characters, moves)
    const row = rankCharacters(characters, moves, { tempoValues: table, topN: 7 })
      .find(r => r.character.id === 'ESC02-003')
    expect(row.diceCount).toBe(5)
    const ranked = row.top.find(entry => entry.mv.id === 'ESW02-007').ev

    const charizard = byId('ESC02-003')
    const dice = suggestedBuild(charizard, moves).dice
    const scoreWith = options => moveExpectedValue(moves['ESW02-007'], {
      rolls: enumerateRolls(dice),
      enemyDice: dice,
      tempoValues: table,
      selfTempoValues: selfDiceValues(charizard, moves, dice, table, options),
      enemyLastDamage: ASSUMED_ENEMY_LAST_DAMAGE,
      countDefensiveValue: true
    }).ev

    // 機率表的呼叫方式：不帶任何選項。
    expect(scoreWith(undefined)).toBeCloseTo(ranked, 9)
    expect(scoreWith({ normalDice: 5 })).toBeCloseTo(ranked, 9)
    expect(Math.abs(ranked - scoreWith({ normalDice: 3 }))).toBeGreaterThan(1)
  })
})
