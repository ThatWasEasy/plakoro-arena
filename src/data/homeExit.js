// 左上角那顆「回首頁」要不要出現、按下去要做什麼。
//
// 判斷寫成一個純函式放在這裡，而不是散在 App.vue 的 template 裡：哪些畫面要先問、哪些畫面
// 根本不給這顆鍵，是這個功能唯一需要想清楚的地方，寫成表比較看得出全貌，也測得到。
import { computed, onBeforeUnmount, reactive, watch } from 'vue'

// 先問一聲再走。這兩個模式手上有真的進度（一場打到一半的對戰、一趟冒險），而這顆鍵就在
// 畫面邊緣，玩的時候手指很容易擦到。沿用上游原本就有的那個確認框，不另做一套。
export const CONFIRM_HOME_MODES = ['duel', 'solo']

// 不給這顆鍵的模式。
//
// handbook：手冊整個 Teleport 到 body（z-index 9000）、蓋在 #stage 之上，右上角已經有一顆
// 直接回首頁的 ✕。這裡再畫一顆只會被壓在底下看不到；若硬把它抬到手冊上面，又會壓住手冊
// 左上角的書名。手冊裡的結帳流程也因此不會被這顆鍵打斷。
//
// hpCounter：血量計算器的最上排是對面那個人的三隻角色，整排都是他要點的鍵，左上角正好是
// 第一隻。那一頁連右上的音量與語言都讓出去了（見 App.vue 裡 GlobalTopBar 的註解），理由
// 一樣。它自己的「返回」在下方那叢控制裡、不會被捲走，而且一按就是首頁，本來就不用一層層退。
export const NO_HOME_BUTTON_MODES = ['handbook', 'hpCounter']

// 'leave'：直接回首頁。'confirm'：先跳確認框。null：不顯示。
//
// `held` 是某個畫面說「我現在不能被隨手帶走」（見下面的 holdHomeExit）。那種時候這顆鍵
// 整個收起來，而不是按了沒反應 —— 跟那些畫面自己在編輯中把「返回」藏起來是同一個意思。
export function homeButtonAction(mode, held = false) {
  if (mode === null || mode === undefined) return null
  if (NO_HOME_BUTTON_MODES.includes(mode)) return null
  if (held) return null
  return CONFIRM_HOME_MODES.includes(mode) ? 'confirm' : 'leave'
}

// 畫面借來擋住回首頁的那幾把鎖。用 Set 而不是一個布林：同時可能有不只一個元件在擋，
// 一個放手不該連帶替另一個放掉。
const holders = reactive(new Set())
export const homeExitHeld = computed(() => holders.size > 0)

// 給畫面在 setup 裡呼叫：`when()` 為真的期間，左上角的回首頁鍵不出現。
//
// 會用到它的是後台那幾頁的編輯表單（公告、跑馬燈、優惠碼）—— 它們編輯中會把底下的「返回」
// 換成「儲存／取消」，意思是「先決定這份草稿」。回首頁鍵若照樣掛著，就等於從旁邊開了一扇
// 那幾頁刻意關上的門，草稿無聲無息就丟了。
//
// 卸載時一定放手：畫面被換掉（例如登出把人送走）的那一刻，鎖不能留在模組層級的狀態裡，
// 不然下一個畫面會莫名其妙地少了這顆鍵。
export function holdHomeExit(when) {
  const key = Symbol('home-exit-hold')
  const stop = watch(when, on => {
    if (on) holders.add(key)
    else holders.delete(key)
  }, { immediate: true })
  onBeforeUnmount(() => {
    stop()
    holders.delete(key)
  })
}
