import { describe, it, expect } from 'vitest'
import { profilePatch } from './profilePatch'

const SAVED = { name: '阿明', avatar: '2026-12-default', background: '2026-12-default', titleId: 'gen-rookie' }

describe('儲存時要送出去的欄位', () => {
  it('什麼都沒動就什麼都不送', () => {
    expect(profilePatch({ ...SAVED }, SAVED)).toEqual({})
  })

  // 這一條是整個模組的理由：改名不該連帶重驗頭像。整包送的話，沒挑過頭像的人（avatar 是
  // null，而 null 不是任何素材的 id）會在改名時被頭像擋下來。
  it('只改名字就只送名字', () => {
    expect(profilePatch({ ...SAVED, name: '小明' }, SAVED)).toEqual({ name: '小明' })
  })

  it('沒戴頭像的人改名，送出去的東西裡沒有頭像', () => {
    const blank = { name: '阿明', avatar: null, background: null, titleId: null }
    expect(profilePatch({ ...blank, name: '小明' }, blank)).toEqual({ name: '小明' })
  })

  it('改幾項就送幾項', () => {
    expect(profilePatch({ ...SAVED, avatar: 'lucky-mascot', titleId: null }, SAVED))
      .toEqual({ avatar: 'lucky-mascot', titleId: null })
  })

  // 「拿下來」要送得出去，否則玩家只能換、不能卸。伺服器那邊 null 代表不戴，會回到當季
  // 預設圖；空物件代表「這一項沒要動」，兩者不能混為一談。
  it('把素材拿下來會送出 null，而不是略過', () => {
    expect(profilePatch({ ...SAVED, avatar: null }, SAVED)).toEqual({ avatar: null })
  })

  // undefined 與 null 都是「沒戴」。分不清楚的話，草稿初始化時沒帶到的欄位會被當成改過。
  it('undefined 跟 null 算同一件事', () => {
    const blank = { name: '阿明', avatar: null, background: null, titleId: null }
    expect(profilePatch({ name: '阿明' }, blank)).toEqual({})
  })

  it('名字前後的空白不算改動', () => {
    expect(profilePatch({ ...SAVED, name: '  阿明  ' }, SAVED)).toEqual({})
  })

  it('送出去的名字是 trim 過的', () => {
    expect(profilePatch({ ...SAVED, name: '  小明  ' }, SAVED)).toEqual({ name: '小明' })
  })
})
