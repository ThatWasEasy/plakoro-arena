import { describe, expect, it } from 'vitest'
import { createRenderer, defineComponent, h, nextTick, ref } from 'vue'
import { CONFIRM_HOME_MODES, NO_HOME_BUTTON_MODES, homeButtonAction, homeExitHeld, holdHomeExit } from './homeExit'

describe('homeButtonAction', () => {
  it('首頁本身不顯示（已經在首頁了）', () => {
    expect(homeButtonAction(null)).toBe(null)
    expect(homeButtonAction(undefined)).toBe(null)
  })

  it('一般的工具畫面一按就走', () => {
    for (const m of ['diceBuilder', 'tierList', 'typeChart', 'tournament', 'login', 'adminNotice']) {
      expect(homeButtonAction(m)).toBe('leave')
    }
  })

  it('對戰與冒險先問一聲', () => {
    expect(homeButtonAction('duel')).toBe('confirm')
    expect(homeButtonAction('solo')).toBe('confirm')
  })

  it('手冊不給這顆鍵：它蓋在舞台之上，右上角自己有 ✕', () => {
    expect(homeButtonAction('handbook')).toBe(null)
  })

  it('血量計算器不給這顆鍵：左上角是對手的角色鍵', () => {
    expect(homeButtonAction('hpCounter')).toBe(null)
  })

  it('有畫面擋著的時候收起來，連要先問的模式也一樣', () => {
    expect(homeButtonAction('adminNotice', true)).toBe(null)
    expect(homeButtonAction('duel', true)).toBe(null)
  })

  it('兩張表沒有重疊 —— 一個模式不會同時「要先問」又「不給鍵」', () => {
    expect(CONFIRM_HOME_MODES.filter(m => NO_HOME_BUTTON_MODES.includes(m))).toEqual([])
  })
})

// holdHomeExit 要在元件的 setup 裡呼叫（它掛 onBeforeUnmount），所以用一個不碰 DOM 的
// renderer 真的掛載、卸載元件。
describe('holdHomeExit', () => {
  const node = () => ({ children: [], parent: null })
  const { createApp } = createRenderer({
    createElement: node,
    createText: node,
    createComment: node,
    setText() {},
    setElementText() {},
    patchProp() {},
    insert(child, parent) { parent.children.push(child); child.parent = parent },
    remove(child) { if (child.parent) child.parent.children = child.parent.children.filter(c => c !== child) },
    parentNode: n => n.parent,
    nextSibling: () => null
  })

  function mountTwo() {
    const editing = [ref(false), ref(false)]
    const shown = [ref(true), ref(true)]
    const screens = editing.map(flag => defineComponent({
      setup() {
        holdHomeExit(() => flag.value)
        return () => h('div')
      }
    }))
    const app = createApp({
      setup: () => () => h('div', screens.map((screen, i) => (shown[i].value ? h(screen) : null)))
    })
    app.mount(node())
    return { editing, shown, app }
  }

  it('編輯中擋住，結束就放手', async () => {
    const { editing, app } = mountTwo()
    expect(homeExitHeld.value).toBe(false)
    editing[0].value = true
    await nextTick()
    expect(homeExitHeld.value).toBe(true)
    editing[0].value = false
    await nextTick()
    expect(homeExitHeld.value).toBe(false)
    app.unmount()
  })

  it('兩個畫面都在擋時，一個放手不會替另一個放掉', async () => {
    const { editing, app } = mountTwo()
    editing[0].value = true
    editing[1].value = true
    await nextTick()
    editing[0].value = false
    await nextTick()
    expect(homeExitHeld.value).toBe(true)
    app.unmount()
  })

  it('編輯到一半畫面被換掉：鎖跟著放掉，之後也不會再鎖上', async () => {
    const { editing, shown, app } = mountTwo()
    editing[0].value = true
    await nextTick()
    shown[0].value = false
    await nextTick()
    expect(homeExitHeld.value).toBe(false)
    editing[0].value = false
    await nextTick()
    editing[0].value = true
    await nextTick()
    expect(homeExitHeld.value).toBe(false)
    app.unmount()
  })
})
