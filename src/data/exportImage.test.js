import { describe, it, expect, afterEach } from 'vitest'
import { shouldMark, exportSerial, canExport } from './exportImage'
import { setCurrentPlayer } from './currentPlayer'
import { ADMIN_PLAYER_CODE } from './adminSession'

afterEach(() => setCurrentPlayer(null))

describe('匯出圖片的身分與編號', () => {
  it('訪客不能匯出', () => {
    setCurrentPlayer(null)
    expect(canExport.value).toBe(false)
  })

  it('登入之後才能匯出', () => {
    setCurrentPlayer({ code: 'P000123', name: '測試' })
    expect(canExport.value).toBe(true)
  })

  // 編號是浮水印唯一能追溯到人的東西。它要是空的，整張圖就只剩網域，跟沒有編號一樣。
  it('編號就是匯出者的玩家代號', () => {
    setCurrentPlayer({ code: 'P000123', name: '測試' })
    expect(exportSerial()).toBe('P000123')
  })

  it('只有管理員不蓋浮水印', () => {
    setCurrentPlayer({ code: 'P000123', name: '測試' })
    expect(shouldMark(), '一般玩家要蓋').toBe(true)
    setCurrentPlayer({ code: ADMIN_PLAYER_CODE, name: '管理員' })
    expect(shouldMark(), '管理員不蓋').toBe(false)
  })
})
