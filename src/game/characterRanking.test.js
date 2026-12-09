// 排行表不能印出 NaN。
//
// 血量門檻曾經是寫死的 [80, 40]，カメックス 的 ハイドロアンガー（HP 50 以下）一進卡表，它
// 的分數就是 NaN：選到它的那一列平均是 NaN、排到最後一名，而 NaN 跟誰比都不成立，同一隻
// 角色其他招的順序也跟著亂。這裡走整份名冊，所以下一張帶新門檻的卡進來時會自己被擋下。
//
// 角色與招式直接從 cards.json 轉，只轉排行會讀到的欄位。不經過 useCharacterData 是因為
// 它 import 了 vue-i18n 與瀏覽器 API，在 node 底下載入就會炸；欄位的轉法照抄那邊。
import { describe, it, expect } from 'vitest'
import { rankCharacters, METRIC_TOP_N, METRIC_PER_TURN } from './characterRanking'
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

const CHARACTERS = cards.chara.map(c => {
  const name = clean(c.name)
  return {
    id: clean(c.id),
    name,
    type: c.type,
    hp: parseInt(c.HP, 10) || 100,
    moves: Object.values(MOVES).filter(m => m.chara_name === name).map(m => m.id).sort()
  }
})

// 「全部的招」：比名冊裡招最多的角色還多。
const ALL = Math.max(...CHARACTERS.map(c => c.moves.length)) + 1

// 卡表裡印出來的每一個血量門檻。寫成從資料讀，這個測試才不會跟著程式一起漏掉新門檻。
const PRINTED_THRESHOLDS = [...new Set(
  cards.waza.flatMap(w => [w.waza_effect_type, w.chara_effect_type1, w.chara_effect_type2, w.chara_effect_type3])
    .map(type => /_(\d+)HP_LOW$/.exec(type || ''))
    .filter(Boolean)
    .map(m => parseInt(m[1], 10))
)].sort((a, b) => b - a)

describe('排行表的每一個數字都是數字', () => {
  // ALL 比任何角色的招數都多，所以每一張招都會被選進某一列。
  ;[METRIC_TOP_N, METRIC_PER_TURN].forEach(metric => {
    ;[1, 2, 3, ALL].forEach(topN => {
      it(`${metric}，取 ${topN} 招`, () => {
        const rows = rankCharacters(CHARACTERS, MOVES, { metric, topN })
        expect(rows).toHaveLength(CHARACTERS.length)
        rows.forEach(row => {
          expect(Number.isFinite(row.average), `${row.character.name} 的平均`).toBe(true)
          row.top.forEach(entry => {
            expect(Number.isFinite(entry.ev), `${row.character.name} ${entry.mv.name}`).toBe(true)
          })
        })
      })
    })
  })

  it('列是照平均由高到低排的 —— NaN 混進去的話這一條會先壞', () => {
    const rows = rankCharacters(CHARACTERS, MOVES, { topN: ALL })
    for (let i = 1; i < rows.length; i++) {
      expect(rows[i - 1].average).toBeGreaterThanOrEqual(rows[i].average)
    }
  })
})

describe('血量區間是從卡表讀的', () => {
  it('卡表裡有 80、50、40 三個門檻', () => {
    expect(PRINTED_THRESHOLDS).toEqual([80, 50, 40])
  })

  // 佔比是 0 的那一段不會出現（照現在全名冊的平均傷害走，血量剛好不會停在 41–50 之間；
  // 平均傷害一變，那一段就會出現），所以
  // 這裡守的是「每一段都對得到一個印出來的門檻」與「加起來是整場」，不是段數。
  it('「平均一回合」的每一段都是卡表裡的門檻，加起來是整場', () => {
    const rows = rankCharacters(CHARACTERS, MOVES, { metric: METRIC_PER_TURN })
    const bands = rows[0].bands
    bands.filter(band => !band.above).forEach(band => expect(PRINTED_THRESHOLDS).toContain(band.hp))
    expect(bands.reduce((sum, band) => sum + band.weight, 0)).toBeCloseTo(1, 9)
  })

  it('ハイドロアンガー 在 HP 50 以下的區間才算到加成', () => {
    const rows = rankCharacters(CHARACTERS, MOVES, { metric: METRIC_PER_TURN, topN: ALL })
    const blastoise = rows.find(row => row.character.id === 'ESC03-003')
    const entries = blastoise.top.filter(e => e.mv.id === 'ESW03-009')
    const healthy = entries.find(e => e.above).ev
    entries.filter(e => !e.above).forEach(e => {
      if (e.hp <= 50) expect(e.ev, `HP ${e.hp}`).toBeGreaterThan(healthy)
      else expect(e.ev, `HP ${e.hp}`).toBeCloseTo(healthy, 9)
    })
    expect(entries.some(e => !e.above && e.hp <= 50)).toBe(true)
  })

  it('沒有任何血量條件的名冊也排得出來，整場就是一段', () => {
    const plain = Object.values(MOVES).filter(mv => !/HP_LOW/.test([mv.effectType, ...mv.chara.map(ce => ce.type)].join(' ')))
    const movesById = Object.fromEntries(plain.map(mv => [mv.id, mv]))
    const roster = CHARACTERS.filter(c => c.id === 'STC04-001')
    const rows = rankCharacters(roster, movesById, { metric: METRIC_PER_TURN })
    expect(rows).toHaveLength(1)
    expect(rows[0].bands).toHaveLength(1)
    expect(Number.isFinite(rows[0].average)).toBe(true)
  })
})
