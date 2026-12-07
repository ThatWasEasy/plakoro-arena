import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { MODE_ICON_PATHS } from './modeIconPaths'

// MODES 在 ModeSelect.vue 的 <script setup> 裡，匯不出來，所以用讀原始碼的方式取 key。
// 比把清單複製一份到測試裡好：複製的那份不會跟著改，而這個測試的全部價值就在於它會。
const SRC = readFileSync(new URL('../ModeSelect.vue', import.meta.url), 'utf8')
const MODE_KEYS = [...SRC.matchAll(/\{\s*key:\s*'([a-zA-Z]+)'/g)].map(m => m[1])
const GROUPS_BLOCK = SRC.match(/^const GROUPS = \[(.*)\]$/m)?.[1] ?? ''
const GROUP_KEYS = [...GROUPS_BLOCK.matchAll(/key:\s*'([a-zA-Z]+)'/g)].map(m => m[1])

describe('首頁卡片的圖示', () => {
  it('抓得到 MODES 跟 GROUPS 的 key', () => {
    // 這個測試整個靠正則吃原始碼。哪天 MODES 的寫法變了而這裡悄悄抓到零個 key，
    // 下面那些檢查會全部變成「檢查空集合」，然後永遠是綠的。
    expect(MODE_KEYS.length, 'MODES 解析不到，正則要跟著 ModeSelect.vue 改').toBeGreaterThan(15)
    expect(GROUP_KEYS).toContain('tools')
  })

  it('每一張卡都有圖', () => {
    const missing = [...MODE_KEYS, ...GROUP_KEYS].filter(k => !MODE_ICON_PATHS[k])
    expect(missing, `這些 key 在 modeIconPaths.js 裡沒有對應的圖：${missing.join(', ')}`).toEqual([])
  })

  it('沒有多餘的圖', () => {
    const known = new Set([...MODE_KEYS, ...GROUP_KEYS])
    const orphans = Object.keys(MODE_ICON_PATHS).filter(k => !known.has(k))
    expect(orphans, `這些圖沒有卡片在用，模式刪掉時忘了一起刪：${orphans.join(', ')}`).toEqual([])
  })

  // 描邊屬性統一由 ModeIcon.vue 的 <svg> 給。lucide 有些圖把 stroke-width="2" 寫在 <path>
  // 上，貼進來沒剝乾淨的話，同一排圖會出現兩種線粗 —— 那是用看的很難一眼抓到的差別。
  it('形狀裡不帶自己的描邊設定', () => {
    const dirty = Object.entries(MODE_ICON_PATHS)
      .filter(([, svg]) => /stroke-width=|stroke="currentColor"|fill="none"/.test(svg))
      .map(([k]) => k)
    expect(dirty, `這些圖還留著 lucide 原本的描邊屬性：${dirty.join(', ')}`).toEqual([])
  })

  it('每個形狀都是成對的標籤，沒有被截斷', () => {
    for (const [k, svg] of Object.entries(MODE_ICON_PATHS)) {
      expect(svg.length, `${k} 是空的`).toBeGreaterThan(10)
      const opens = (svg.match(/<(path|circle|rect|line|polyline|polygon|g|ellipse)\b/g) || []).length
      const closes = (svg.match(/\/>|<\/(path|circle|rect|line|polyline|polygon|g|ellipse)>/g) || []).length
      expect(closes, `${k} 的標籤沒有收好`).toBe(opens)
    }
  })
})
