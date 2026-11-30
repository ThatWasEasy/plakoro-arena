import { describe, it, expect, afterEach } from 'vitest'
import { shouldMark, exportSerial } from './exportImage'
import { setCurrentPlayer } from './currentPlayer'
import { ADMIN_PLAYER_CODE } from './adminSession'

afterEach(() => setCurrentPlayer(null))

describe('匯出圖片的浮水印編號', () => {
  it('訪客蓋一組當次隨機碼，不蓋成空字串', () => {
    setCurrentPlayer(null)
    const a = exportSerial()
    expect(a).toMatch(/^G-[23456789A-HJ-NP-Z]{6}$/)
    // 每次匯出都是新的一組 —— 同一組出現在兩張圖上才代表它們來自同一次匯出
    expect(exportSerial()).not.toBe(a)
  })

  it('登入者蓋自己的玩家代號', () => {
    setCurrentPlayer({ code: 'P000123', name: '測試' })
    expect(exportSerial()).toBe('P000123')
  })

  it('只有管理員不蓋', () => {
    setCurrentPlayer(null)
    expect(shouldMark(), '訪客要蓋').toBe(true)
    setCurrentPlayer({ code: 'P000123', name: '測試' })
    expect(shouldMark(), '一般玩家要蓋').toBe(true)
    setCurrentPlayer({ code: ADMIN_PLAYER_CODE, name: '管理員' })
    expect(shouldMark(), '管理員不蓋').toBe(false)
  })
})
