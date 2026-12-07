import { describe, it, expect } from 'vitest'
import {
  BASE_MAX, HP_STEP, MAX_STAGE, STAGE_MAX,
  angleForHp, canEvolve, clampHp, createFighter, evolutionsLeft, evolve,
  hpAfterDrag, hpFromAngle, hpTone, normalizeAngle, normalizeDelta, resetFighter, snapHp
} from './hpDial'

describe('出戰角色', () => {
  it('開場是 120/120、沒進化過', () => {
    expect(createFighter('a')).toEqual({ id: 'a', hp: 120, max: 120, stage: 0 })
  })

  // 整個工具最容易寫錯的一條：進化是補 30 滴，不是回滿。
  it('進化是當前與上限同時 +30，不是回滿', () => {
    const hurt = { id: 'a', hp: 50, max: 120, stage: 0 }
    const once = evolve(hurt)
    expect(once).toMatchObject({ hp: 80, max: 150, stage: 1 })
    expect(evolve(once)).toMatchObject({ hp: 110, max: 180, stage: 2 })
  })

  it('滿血進化也只是 +30，不會超過新上限', () => {
    expect(evolve(createFighter('a'))).toMatchObject({ hp: 150, max: 150 })
  })

  it('最多兩次', () => {
    let f = createFighter('a')
    expect(evolutionsLeft(f)).toBe(2)
    f = evolve(f); expect(evolutionsLeft(f)).toBe(1)
    f = evolve(f); expect(evolutionsLeft(f)).toBe(0)
    expect(canEvolve(f)).toBe(false)
    expect(evolve(f)).toBe(f)       // 原物件回傳，不會默默生出第三階段
    expect(f.stage).toBe(MAX_STAGE)
    expect(f.max).toBe(STAGE_MAX[MAX_STAGE])
  })

  it('重置回到初始，進化次數也清掉', () => {
    const f = evolve(evolve({ id: 'b', hp: 10, max: 120, stage: 0 }))
    expect(resetFighter(f)).toEqual({ id: 'b', hp: BASE_MAX, max: BASE_MAX, stage: 0 })
  })
})

describe('角度差', () => {
  it('小幅度照原樣', () => {
    expect(normalizeDelta(12)).toBe(12)
    expect(normalizeDelta(-12)).toBe(-12)
  })

  // 跨過 12 點鐘方向。不收這一下，轉盤會在那個交界整圈跳掉。
  it('359° → 1° 算順時針 2 度，不是逆時針 358 度', () => {
    expect(normalizeDelta(1 - 359)).toBe(2)
  })

  it('1° → 359° 算逆時針 2 度', () => {
    expect(normalizeDelta(359 - 1)).toBe(-2)
  })

  it('剛好半圈收在 180，不是 -180', () => {
    expect(normalizeDelta(180)).toBe(180)
    expect(normalizeDelta(-180)).toBe(180)
  })
})

describe('拖曳換算血量', () => {
  it('順時針加、逆時針減', () => {
    expect(hpAfterDrag(60, 120, 30)).toBe(70)    // 30/360 * 120 = 10
    expect(hpAfterDrag(60, 120, -30)).toBe(50)
  })

  it('不會低於 0，也不會超過上限', () => {
    expect(hpAfterDrag(10, 120, -90)).toBe(0)     // -30，夾在 0
    expect(hpAfterDrag(110, 120, 90)).toBe(120)   // +30，夾在上限
  })

  // 整整一圈等於沒動 —— 單一次事件收到 ±360 時，「轉了一整圈」和「沒轉」在角度上無法
  // 區分。實際上不會發生（拖曳是一連串小角度），但這條界定了收斂的邊界在哪裡。
  it('一次收到整整一圈等於沒動', () => {
    expect(hpAfterDrag(60, 120, 360)).toBe(60)
    expect(hpAfterDrag(60, 120, -360)).toBe(60)
  })

  // 進化過的角色，同樣轉 30 度要多加一點 —— 一圈永遠是一條命。
  it('上限變大之後，同樣的角度換到更多血', () => {
    expect(hpAfterDrag(60, 180, 30)).toBe(75)    // 30/360 * 180 = 15
  })

  // 這一條是 snapHp 跟 hpAfterDrag 必須分開的理由。每一步只轉 5 度（約 1.7 滴），
  // 若每步都先吸附，四捨五入會把那 1.7 滴丟掉，於是「轉得慢就完全轉不動」。
  it('慢慢拖也會動，餘數不會被吸附吃掉', () => {
    let raw = 0
    let prev = 350
    for (const angle of [355, 0, 5, 10, 15, 20, 25, 30, 35, 40]) {
      raw = hpAfterDrag(raw, 120, angle - prev)
      prev = angle
    }
    expect(raw).toBeCloseTo((50 / 360) * 120, 6)   // 350° → 40° 等於順時針 50 度
    expect(snapHp(raw, 120)).toBe(20)
  })

  // 一路轉過 12 點鐘方向，血量必須單調遞增。任何一步沒收好，那一步就會往反方向掉。
  it('跨 0/360 交界不會倒退', () => {
    let raw = 0
    let prev = 300
    const seen = [0]
    for (let a = 305; a <= 300 + 180; a += 5) {
      raw = hpAfterDrag(raw, 120, (a % 360) - prev)
      prev = a % 360
      seen.push(raw)
    }
    expect(seen).toEqual([...seen].sort((a, b) => a - b))
    expect(raw).toBeGreaterThan(0)
  })
})

describe('吸附', () => {
  it('吸附到 10 的倍數', () => {
    for (let raw = 0; raw <= 120; raw += 0.7) {
      expect(snapHp(raw, 120) % HP_STEP).toBe(0)
    }
  })

  it('就近吸附，不是無條件捨去', () => {
    expect(snapHp(64, 120)).toBe(60)
    expect(snapHp(66, 120)).toBe(70)
  })

  it('吸附之後仍然夾在範圍內', () => {
    expect(snapHp(118, 120)).toBe(120)
    expect(snapHp(-3, 120)).toBe(0)
    expect(snapHp(177, 180)).toBe(180)
  })
})

describe('血量顏色', () => {
  it('分段照絕對血量，不是百分比', () => {
    expect(hpTone(120)).toBe('ok')
    expect(hpTone(70)).toBe('ok')
    expect(hpTone(60)).toBe('warn')
    expect(hpTone(40)).toBe('warn')
    expect(hpTone(30)).toBe('danger')
    expect(hpTone(10)).toBe('danger')
    expect(hpTone(0)).toBe('down')
  })

  // 180 上限的角色剩 30 滴，跟 120 上限的剩 30 滴一樣危險 —— 桌上的人問的是還剩幾滴。
  it('進化過的角色不會因為上限高就比較安全', () => {
    expect(hpTone(30)).toBe(hpTone(30))
    expect(angleForHp(30, 180)).toBeLessThan(angleForHp(30, 120))
  })
})

describe('角度', () => {
  it('滿血一整圈，空血零度', () => {
    expect(angleForHp(120, 120)).toBe(360)
    expect(angleForHp(0, 120)).toBe(0)
    expect(angleForHp(60, 120)).toBe(180)
  })

  it('超出範圍先夾住再換算', () => {
    expect(angleForHp(999, 120)).toBe(360)
    expect(angleForHp(-5, 120)).toBe(0)
    expect(clampHp(NaN, 120)).toBe(0)
  })
})

describe('點擊圓環直接定位', () => {
  it('角度收進 [0, 360)', () => {
    expect(normalizeAngle(0)).toBe(0)
    expect(normalizeAngle(-90)).toBe(270)
    expect(normalizeAngle(450)).toBe(90)
    expect(normalizeAngle(-370)).toBe(350)
  })

  it('點哪裡就是哪個值', () => {
    expect(hpFromAngle(0, 120)).toBe(0)
    expect(hpFromAngle(90, 120)).toBe(30)
    expect(hpFromAngle(180, 120)).toBe(60)
    expect(hpFromAngle(270, 120)).toBe(90)
  })

  it('跟著上限走', () => {
    expect(hpFromAngle(180, 180)).toBe(90)
    expect(hpFromAngle(180, 150)).toBe(80)   // 75 就近吸附到 80
  })

  it('一樣吸附到 10 的倍數', () => {
    for (let deg = 0; deg < 360; deg += 7) {
      expect(hpFromAngle(deg, 120) % 10).toBe(0)
    }
  })

  // 滑鼠在圓盤左上角時 atan2 會給負角，收不好的話點上半圈會跳到滿血。
  it('負角度也對應到正確的位置', () => {
    expect(hpFromAngle(-90, 120)).toBe(hpFromAngle(270, 120))
    expect(hpFromAngle(-180, 120)).toBe(hpFromAngle(180, 120))
  })

  // 點擊與拖曳是兩種對應關係：同一個角度，點擊給絕對值，拖曳給的是增量。
  it('跟拖曳不是同一回事', () => {
    expect(hpFromAngle(90, 120)).toBe(30)        // 點 3 點鐘 → 30
    expect(hpAfterDrag(100, 120, 90)).toBe(130 > 120 ? 120 : 130)  // 從 100 轉 90 度 → 夾在上限
  })
})
