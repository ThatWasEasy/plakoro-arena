// 進化階段是從進化鏈數出來的，沒有另外存 —— 所以要守的是「數得對」與「資料壞了也數得完」。
import { describe, it, expect } from 'vitest'
import { evolutionStages } from './evolution'
import { NORMAL_DICE, normalDiceFor } from './turnValue'
import { suggestedBuild } from './suggestedDice'
import cards from '../data/cards.json'

const stages = evolutionStages(cards.chara, cards.waza)

describe('進化階段', () => {
  it('三條進化鏈各是 0 → 1 → 2', () => {
    ;[
      ['STC01-001', 'ESC01-002', 'ESC01-003'],
      ['STC02-001', 'ESC02-002', 'ESC02-003'],
      ['STC03-001', 'ESC03-002', 'ESC03-003']
    ].forEach(chain => {
      expect(chain.map(id => stages.get(id))).toEqual([0, 1, 2])
    })
  })

  it('沒有進化鏈的角色是 0', () => {
    expect(stages.get('STC04-001')).toBe(0)
    expect(stages.get('STC11-001')).toBe(0)
  })

  // 階段完全靠這個欄位接起來。指到一個不存在的 id，那隻進化型會安靜地被當成種子、
  // 照三顆骰算 —— 正是這個檔案要修掉的那個症狀，所以新卡進來時要在這裡被擋下。
  it('每一個 evolves_into 都指得到一隻角色', () => {
    const ids = new Set(cards.chara.map(c => String(c.id).trim()))
    cards.waza.filter(w => w.evolves_into).forEach(w => {
      expect(ids.has(String(w.evolves_into).trim()), `${w.id} → ${w.evolves_into}`).toBe(true)
    })
  })

  it('每一隻 ESC（進化套組的進化型）都數得到階段', () => {
    cards.chara.filter(c => String(c.id).startsWith('ESC')).forEach(c => {
      expect(stages.get(c.id), c.id).toBeGreaterThan(0)
    })
  })

  it('資料填成一個圈也數得完', () => {
    const chara = [{ id: 'A', name: 'a' }, { id: 'B', name: 'b' }]
    const waza = [
      { chara_name: 'a', evolves_into: 'B' },
      { chara_name: 'b', evolves_into: 'A' }
    ]
    const looped = evolutionStages(chara, waza)
    expect(looped.get('A')).toBe(1)
    expect(looped.get('B')).toBe(1)
  })
})

describe('一回合擲幾顆能量骰', () => {
  it('每進化一次多一顆', () => {
    expect(normalDiceFor({ stage: 0 })).toBe(NORMAL_DICE)
    expect(normalDiceFor({ stage: 1 })).toBe(4)
    expect(normalDiceFor({ stage: 2 })).toBe(5)
  })

  it('沒有 stage 的角色照種子算', () => {
    expect(normalDiceFor({})).toBe(NORMAL_DICE)
    expect(normalDiceFor(null)).toBe(NORMAL_DICE)
  })

  it('預設骰的顆數跟著階段走，明講顆數時照講的', () => {
    const movesById = { m1: { id: 'm1', cost: ['ほのお', 'ほのお'] } }
    const at = stage => suggestedBuild({ type: 'ほのお', moves: ['m1'], stage }, movesById).dice.length
    expect([at(0), at(1), at(2)]).toEqual([3, 4, 5])
    expect(suggestedBuild({ type: 'ほのお', moves: ['m1'], stage: 2 }, movesById, 3).dice.length).toBe(3)
  })
})

describe('進化線', () => {
  it('從種子排到自己，沒進化過的只有自己', async () => {
    const { evolutionLines } = await import('./evolution')
    const lines = evolutionLines(cards.chara, cards.waza)
    expect(lines.get('ESC03-003')).toEqual(['STC03-001', 'ESC03-002', 'ESC03-003'])
    expect(lines.get('ESC03-002')).toEqual(['STC03-001', 'ESC03-002'])
    expect(lines.get('STC03-001')).toEqual(['STC03-001'])
    expect(lines.get('STC11-001')).toEqual(['STC11-001'])
  })
})
