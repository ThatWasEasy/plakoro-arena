import { describe, it, expect } from 'vitest'
import { CATEGORY_ORDER, productParts } from './productParts'
import zhTW from '../i18n/locales/zh-TW.json'
import en from '../i18n/locales/en.json'
import ja from '../i18n/locales/ja.json'

const sum = o => Object.values(o).reduce((a, b) => a + b, 0)

describe('商品零件表', () => {
  // 雙晶片在畫面上是用 [A, B].sort().join('+') 去查的（見 ProductInfoApp 的晶片搜尋），
  // 所以這裡的 key 也必須是排序過的。寫成 '草+惡' 不會壞掉也不會報錯 —— 那片晶片只是
  // 從此查不到，而清單看起來完全正常。
  it('雙晶片的 key 都是排序過的', () => {
    const wrong = []
    productParts.forEach(p => Object.keys(p.dual).forEach(k => {
      if (k.split('+').slice().sort().join('+') !== k) wrong.push(`${p.name}: ${k}`)
    }))
    expect(wrong).toEqual([])
  })

  // 一顆エネコロ要一片凸、一片凹，所以半骰一定是偶數。數漏一片時這條會紅。
  it('半骰數是偶數', () => {
    const odd = productParts.filter(p => sum(p.halves) % 2 !== 0).map(p => `${p.name} (${sum(p.halves)})`)
    expect(odd).toEqual([])
  })

  it('每個分類在三種語言都有標籤', () => {
    const cats = [...new Set(productParts.map(p => p.category))]
    ;[['zh-TW', zhTW], ['en', en], ['ja', ja]].forEach(([loc, table]) => {
      const missing = cats.filter(c => !table.productInfo.category[c])
      expect(missing, `${loc} 缺這些分類的標籤`).toEqual([])
    })
  })

  // 官方商品頁印的內容表。對得上才代表這一盒是數完的，不是數到一半。
  // 來源：bandai-hobby.net/site/pokemon/plakoro/products/<代號>/ 的「内容」欄。
  it('數量跟官方內容表一致', () => {
    const PUBLISHED = {
      '01_7183': { dice: 3, chips: 18 }, // スタートセット チルタリス 10
      '01_7184': { dice: 3, chips: 18 }, // スタートセット カイリュー 11
      '01_7185': { dice: 5, chips: 30 }, // 進化セット フシギバナ 01
      '01_7186': { dice: 5, chips: 30 }, // 進化セット リザードン 02
      '01_7187': { dice: 5, chips: 30 }  // 進化セット カメックス 03
    }
    const rows = productParts.filter(p => PUBLISHED[p.id])
    expect(rows.length, '找不到這幾筆商品').toBe(Object.keys(PUBLISHED).length)
    rows.forEach(p => {
      const want = PUBLISHED[p.id]
      expect(sum(p.halves), `${p.name}: エネコロ×${want.dice} 應該是 ${want.dice * 2} 片半骰`).toBe(want.dice * 2)
      expect(sum(p.single) + sum(p.dual), `${p.name}: カスタムチップ×${want.chips}`).toBe(want.chips)
    })
  })
})

// shortName() 會把分類前綴拿掉，因為區塊標題已經寫了。新增一種套組卻忘了加進那個正規
// 表示式時，畫面會變成「進化套組 妙蛙花 01」排在「進化套組」標題底下 —— 不會壞，只是醜。
describe('商品名稱', () => {
  it('列表上的名稱不重複分類前綴', () => {
    const PREFIXES = ['啟程套組', '探險盒組', 'DX 啟程套組', '進化套組']
    const bad = productParts
      .filter(p => PREFIXES.some(prefix => p.shortName.startsWith(prefix)))
      .map(p => p.shortName)
    expect(bad, 'shortName() 沒有把這些前綴拿掉').toEqual([])
  })
})

// 分類順序寫死在 CATEGORY_ORDER，沒列到的會掉到清單最後面。新增一種套組時最容易漏的
// 就是這裡 —— 畫面不會壞、不會報錯，只是那一組排在它不該在的地方。
describe('分類順序', () => {
  it('每個分類都排進 CATEGORY_ORDER', () => {
    const cats = [...new Set(productParts.map(p => p.category))]
    const missing = cats.filter(c => !CATEGORY_ORDER.includes(c))
    expect(missing, '這些分類沒排序，會被丟到最後').toEqual([])
  })
})

// 進化骰放在 evoDie，刻意不混進 halves/single/dual —— 混進去的話組骰規劃器會把進化面
// 當成可用的能量面拿去湊費用，而那是湊不出來的。
describe('進化骰', () => {
  it('六面：兩片蓋＋四片晶片，其中四面進化、兩面空白', () => {
    const sets = productParts.filter(p => p.evoDie)
    expect(sets.map(p => p.shortName)).toEqual(['妙蛙花 01', '噴火龍 02', '水箭龜 03'])
    sets.forEach(p => {
      const { halves, chips } = p.evoDie
      expect(sum(halves), `${p.shortName} 進化骰的蓋`).toBe(2)
      expect(sum(chips), `${p.shortName} 進化骰的晶片`).toBe(4)
      expect(sum(halves) + sum(chips), `${p.shortName} 的進化骰應該是六面`).toBe(6)
      // 四面進化、兩面空白 —— 進化成功率 2/3 的來源
      expect((halves['進化'] || 0) + (chips['進化'] || 0), `${p.shortName} 的進化面`).toBe(4)
      expect(chips['空白'], `${p.shortName} 的空白面`).toBe(2)
    })
  })

  it('進化面沒有混進能量零件裡', () => {
    productParts.forEach(p => {
      const energy = [...Object.keys(p.convex), ...Object.keys(p.concave),
        ...Object.keys(p.single), ...Object.keys(p.dual).flatMap(k => k.split('+'))]
      expect(energy.filter(t => t === '進化' || t === '空白'),
        `${p.shortName} 把進化骰的面混進能量零件了`).toEqual([])
    })
  })
})
