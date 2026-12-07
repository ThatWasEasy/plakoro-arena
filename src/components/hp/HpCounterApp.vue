<script setup>
/* 血量計算器。
 *
 * 使用情境決定了這個畫面的每一個決定：手機平放在桌面中間，兩個人隔著桌子一起看。
 * 所以 ——
 *   - 上半部那排角色與數字是轉 180 度的，給對面的人讀。整排一起轉，而不是각自轉，
 *     這樣「我的左邊那隻」在對方眼裡就是「他的右邊那隻」，跟桌上實際的位置一致。
 *   - 數字是整個畫面最大的東西。平放在桌上的手機，閱讀距離是站著的人到桌面，
 *     比拿在手上遠得多。
 *   - 深色底。桌上通常還攤著卡片與骰子，亮面的白底在那堆東西中間最刺眼。
 *     #1F1F1D 與 #AEFF3E 都是這個專案本來就有的顏色（--accent-strong 與主要按鈕的
 *     螢光綠），不是另外調一組。
 *
 * 轉盤的數學全部在 data/hpDial.js，這裡只處理指標與畫面。
 */
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import PlayerBanner from '../tournament/PlayerBanner.vue'
import { currentIdentity, isSignedIn } from '../../data/currentPlayer'
import { resolveTitle } from '../../data/assetCatalogue'
import {
  BASE_MAX, HP_STEP,
  angleForHp, canEvolve, createFighter, evolutionsLeft, evolve,
  hpAfterDrag, hpFromAngle, hpTone, resetFighter, snapHp
} from '../../data/hpDial'

const emit = defineEmits(['back'])
const { t } = useI18n()

/* 自己的名牌，朝對面擺。手機平放在桌子中間時，對面的人除了血量之外看不到任何「你是誰」
   —— 頭像、旗幟、稱號都是在賽事裡掙來的，而這是它們唯一會被別人看見的場合。
   所以它跟上面那排角色一樣轉 180 度，給對手讀，不是給自己讀。

   戰績那兩欄刻意不帶：要拿到得多打一支排行榜 API，而這裡要的是「你是誰」，不是戰績。
   winRate 一定要明寫 null —— PlayerBanner 用 `!== null` 判斷要不要畫那一欄，傳
   undefined 的話會印出「勝率 undefined%」。 */
const me = computed(() => ({
  playerKey: currentIdentity.value.code ? `code:${currentIdentity.value.code}` : 'local',
  name: currentIdentity.value.name || t('player.guest'),
  code: currentIdentity.value.code,
  avatar: currentIdentity.value.avatar,
  background: currentIdentity.value.background,
  title: resolveTitle(currentIdentity.value.titleId),
  medals: { gold: 0, silver: 0, bronze: 0 },
  events: 0,
  winRate: null
}))

const SLOTS = 3
const fighters = ref(Array.from({ length: SLOTS }, (_, i) => createFighter(i)))
const selected = ref(0)

const current = computed(() => fighters.value[selected.value])

/* 拖曳途中保留沒吸附過的連續值，放手才收斂。每一步都吸附的話，慢慢轉時每步不到一格，
   四捨五入會把餘數丟掉，變成「轉得慢就轉不動」。見 hpDial.test.js 的那條測試。 */
const rawHp = ref(null)
const shownHp = computed(() =>
  rawHp.value === null ? current.value.hp : snapHp(rawHp.value, current.value.max))

const tone = computed(() => hpTone(shownHp.value))
const sweep = computed(() => angleForHp(shownHp.value, current.value.max))

/* ── 轉盤幾何 ───────────────────────────────────────────────────────── */
const R = 86
const CIRC = 2 * Math.PI * R
const dash = computed(() => `${(sweep.value / 360) * CIRC} ${CIRC}`)

// 一格一刻度，所以進化之後刻度會變多（12 → 15 → 18）。刻度是在數「還能扣幾次」，
// 不是裝飾，所以它要跟著上限走。
const ticks = computed(() => {
  const n = Math.round(current.value.max / HP_STEP)
  return Array.from({ length: n }, (_, i) => (i / n) * 360)
})

function tick(deg, radius) {
  const rad = ((deg - 90) * Math.PI) / 180
  return { x: 100 + radius * Math.cos(rad), y: 100 + radius * Math.sin(rad) }
}
const knobAt = computed(() => tick(sweep.value, R))

/* ── 拖曳 ──────────────────────────────────────────────────────────── */
const dialRef = ref(null)
const dragging = ref(false)
let lastAngle = 0
let lastSnapped = 0

// 圓盤正中央那塊不接受操作。數字就印在那裡，而越靠近圓心，一點點位移就會讓角度亂轉 ——
// 手指放在數字上想看清楚，結果血量自己跑掉，是這種轉盤最惱人的一種。
const DEAD_ZONE = 0.45

function polarAt(e) {
  const r = dialRef.value.getBoundingClientRect()
  const half = Math.min(r.width, r.height) / 2
  const dx = e.clientX - (r.left + r.width / 2)
  const dy = e.clientY - (r.top + r.height / 2)
  return {
    deg: (Math.atan2(dy, dx) * 180) / Math.PI + 90,
    // 跟半徑的比例，不是絕對距離 —— 轉盤大小是跟著螢幕高度變的。
    radius: half > 0 ? Math.hypot(dx, dy) / half : 0
  }
}

function onDown(e) {
  if (current.value.max <= 0) return
  const { deg, radius } = polarAt(e)
  if (radius < DEAD_ZONE) return

  dragging.value = true
  // 點下去先跳到那個位置（絕對），之後再接著拖（相對累加）。兩種對應關係分得很開：
  // 想直接設成某個值就點環上那一點，想微調就按著轉。
  const jumped = hpFromAngle(deg, current.value.max)
  commit(jumped)
  rawHp.value = jumped
  lastSnapped = jumped
  lastAngle = deg
  if (jumped !== current.value.hp) navigator.vibrate?.(8)
  // 指標鎖在轉盤上：手指滑出圓盤之外仍然算同一次拖曳，否則邊緣附近會一直斷。
  dialRef.value.setPointerCapture?.(e.pointerId)
}

function onMove(e) {
  if (!dragging.value) return
  const { deg: a } = polarAt(e)
  rawHp.value = hpAfterDrag(rawHp.value, current.value.max, a - lastAngle)
  lastAngle = a
  const now = snapHp(rawHp.value, current.value.max)
  if (now !== lastSnapped) {
    lastSnapped = now
    // 過一格震一下。平放在桌上看不到手指底下的刻度，震動是唯一的「我真的轉過一格了」。
    navigator.vibrate?.(8)
  }
}

function onUp(e) {
  if (!dragging.value) return
  dragging.value = false
  dialRef.value.releasePointerCapture?.(e.pointerId)
  commit(snapHp(rawHp.value, current.value.max))
  rawHp.value = null
}

function commit(hp) {
  fighters.value = fighters.value.map((f, i) => (i === selected.value ? { ...f, hp } : f))
}

/* ── 角色與按鈕 ────────────────────────────────────────────────────── */
function select(i) {
  if (dragging.value) return
  // 切換時把拖曳中的暫存丟掉，否則下一隻會接收上一隻沒收斂的值。
  rawHp.value = null
  selected.value = i
}

function doEvolve() {
  const f = current.value
  if (!canEvolve(f)) return
  rawHp.value = null
  fighters.value = fighters.value.map((x, i) => (i === selected.value ? evolve(x) : x))
  navigator.vibrate?.([10, 40, 10])
}

/* 二次確認做成按鈕自己變臉，不開 modal：對戰中手就放在螢幕上，跳一個蓋住整個轉盤的
   對話框，比誤觸本身更干擾。幾秒沒再按就自己縮回去。 */
const confirmingReset = ref(false)
let resetTimer = null
function doReset() {
  if (!confirmingReset.value) {
    confirmingReset.value = true
    clearTimeout(resetTimer)
    resetTimer = setTimeout(() => { confirmingReset.value = false }, 4000)
    return
  }
  clearTimeout(resetTimer)
  confirmingReset.value = false
  rawHp.value = null
  fighters.value = fighters.value.map(resetFighter)
}

function slotLabel(i) {
  return `${t('hp.slot')} ${String(i + 1).padStart(2, '0')}`
}
</script>

<template>
  <div class="hp-board">
    <!-- 名牌與角色排各自轉 180 度，而不是包在同一個轉過的容器裡：各自轉的話 DOM 順序
         就是畫面上下的順序，名牌在上、角色排在下；包在一起轉會把兩者的上下顛倒過來。 -->
    <div v-if="isSignedIn" class="hp-banner flipped">
      <!-- lg 而不是預設尺寸：這張名牌是要給桌子對面的人讀的，閱讀距離跟拿在手上
           完全不同，跟血量數字放大的理由是同一個。 -->
      <PlayerBanner :nameplate="me" size="lg" />
    </div>

    <!-- 對面那一排。整排一起轉 180 度，所以位置關係跟桌上一致。 -->
    <div class="hp-roster flipped">
      <button
        v-for="(f, i) in fighters"
        :key="`top-${f.id}`"
        class="hp-chip"
        :class="[`tone-${hpTone(i === selected ? shownHp : f.hp)}`, { on: i === selected }]"
        @click="select(i)"
      >
        <span class="hp-chip-name">{{ slotLabel(i) }}</span>
        <span class="hp-chip-hp">{{ i === selected ? shownHp : f.hp }}</span>
        <span class="hp-chip-max">/ {{ f.max }}</span>
        <span class="hp-chip-pips">
          <i v-for="s in 2" :key="s" :class="{ lit: f.stage >= s }" />
        </span>
      </button>
    </div>

    <!-- 轉盤。touch-action: none 擋掉瀏覽器自己的捲動與下拉重新整理，不然在手機上
         往下拖會變成刷新頁面而不是扣血。 -->
    <div
      ref="dialRef"
      class="hp-dial"
      :class="[`tone-${tone}`, { dragging }]"
      @pointerdown="onDown"
      @pointermove="onMove"
      @pointerup="onUp"
      @pointercancel="onUp"
    >
      <svg viewBox="0 0 200 200" class="hp-ring">
        <circle class="hp-ring-track" cx="100" cy="100" :r="R" />
        <circle
          class="hp-ring-fill"
          cx="100" cy="100" :r="R"
          :stroke-dasharray="dash"
          transform="rotate(-90 100 100)"
        />
        <!-- 刻度畫在填色「之後」而且往內縮一圈。畫在環上的話，14 寬的填色會把它整條
             蓋掉 —— 滿血時看起來只是一個綠圈，數不出還能扣幾次。 -->
        <g class="hp-ring-ticks">
          <line
            v-for="(deg, i) in ticks"
            :key="i"
            :x1="tick(deg, R - 11).x" :y1="tick(deg, R - 11).y"
            :x2="tick(deg, R - 16).x" :y2="tick(deg, R - 16).y"
          />
        </g>
        <circle class="hp-ring-knob" :cx="knobAt.x" :cy="knobAt.y" r="9" />
      </svg>

      <div class="hp-readout">
        <!-- 上面這個是給對面的人看的，所以轉 180 度。兩個數字是同一隻角色，不是兩個人。 -->
        <span class="hp-figure flipped">{{ shownHp }}</span>
        <span class="hp-split" />
        <span class="hp-figure">{{ shownHp }}</span>
      </div>

      <span v-if="tone === 'down'" class="hp-down">{{ t('hp.down') }}</span>
    </div>

    <!-- 自己這一排。 -->
    <div class="hp-roster">
      <button
        v-for="(f, i) in fighters"
        :key="`me-${f.id}`"
        class="hp-chip"
        :class="[`tone-${hpTone(i === selected ? shownHp : f.hp)}`, { on: i === selected }]"
        @click="select(i)"
      >
        <span class="hp-chip-name">{{ slotLabel(i) }}</span>
        <span class="hp-chip-hp">{{ i === selected ? shownHp : f.hp }}</span>
        <span class="hp-chip-max">/ {{ f.max }}</span>
        <span class="hp-chip-pips">
          <i v-for="s in 2" :key="s" :class="{ lit: f.stage >= s }" />
        </span>
      </button>
    </div>

    <div class="hp-actions">
      <!-- 返回排在這裡而不是浮在角落：角落那個位置正好是重置鍵，對戰中手指往那邊按
           兩顆會疊在一起。排進同一列就各佔各的位置，誤觸的是哪一顆看得出來。 -->
      <button class="hp-btn back" @click="emit('back')">{{ t('common.back') }}</button>
      <button class="hp-btn ghost" :class="{ arming: confirmingReset }" @click="doReset">
        {{ confirmingReset ? t('hp.resetConfirm') : t('hp.reset') }}
      </button>
      <button class="hp-btn lime" :disabled="!canEvolve(current)" @click="doEvolve">
        {{ t('hp.evolve') }}
        <small>{{ t('hp.evolveLeft', { n: evolutionsLeft(current) }) }}</small>
      </button>
    </div>
  </div>
</template>

<style scoped>
/* 這個畫面不捲動 —— 平放在桌上的工具，捲掉一半的血量等於沒有血量。所以不用 .board
   （那個是 overflow-y:auto），高度自己切成「上排 / 轉盤 / 下排 / 按鈕」四段。 */
.hp-board {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  /* 頂端留出音量與語言鍵的高度（App 的那兩顆是絕對定位，浮在所有畫面之上）。
     不留的話，對面那排的第三張卡會剛好被壓在底下。 */
  padding: 2.875rem 0.75rem 0.75rem;
  background: #1F1F1D;
  color: #FAF9F4;
  position: relative;
  overflow: hidden;
  user-select: none;
  -webkit-user-select: none;
}

/* 名牌置中。寬度是由 PlayerBanner 自己的 --h 推出來的（8:3），這裡不碰寬高 ——
   它的註解寫得很清楚：從外面覆寫會把比例弄壞。 */
.hp-banner {
  flex: none;
  display: flex;
  justify-content: center;
}
.hp-banner.flipped { transform: rotate(180deg); }

/* ── 角色排 ─────────────────────────────────────────────────────── */
.hp-roster {
  flex: none;
  display: flex;
  gap: 0.375rem;
}
.hp-roster.flipped { transform: rotate(180deg); }

.hp-chip {
  flex: 1 1 0;
  min-width: 0;
  display: grid;
  grid-template-columns: 1fr auto;
  grid-template-areas: 'name pips' 'hp max';
  align-items: baseline;
  gap: 0 0.25rem;
  padding: 0.375rem 0.5rem;
  border: 0.125rem solid #35352F;
  border-radius: 0.5rem;
  background: #26261F;
  color: inherit;
  font-family: inherit;
  cursor: pointer;
}
.hp-chip.on { border-color: #AEFF3E; }

.hp-chip-name {
  grid-area: name;
  font-size: 0.5625rem;
  font-weight: 700;
  letter-spacing: 0.06em;
  color: #8C8C82;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.hp-chip-hp {
  grid-area: hp;
  font-size: 1.375rem;
  font-weight: 900;
  line-height: 1;
  font-variant-numeric: tabular-nums;
}
.hp-chip-max {
  grid-area: max;
  font-size: 0.625rem;
  font-weight: 700;
  color: #8C8C82;
  font-variant-numeric: tabular-nums;
}
/* 進化格。兩個小點比一行「已進化 1 次」好讀 —— 掃一眼就知道還剩幾次。 */
.hp-chip-pips { grid-area: pips; display: flex; gap: 0.1875rem; }
.hp-chip-pips i {
  width: 0.3125rem;
  height: 0.3125rem;
  border-radius: 50%;
  border: 0.0625rem solid #4A4A42;
}
.hp-chip-pips i.lit { background: #AEFF3E; border-color: #AEFF3E; }

.hp-chip.tone-warn .hp-chip-hp { color: #FFD86B; }
.hp-chip.tone-danger .hp-chip-hp { color: #FF6B5A; }
.hp-chip.tone-down .hp-chip-hp { color: #6A6A62; }

/* ── 轉盤 ──────────────────────────────────────────────────────── */
.hp-dial {
  flex: 1 1 auto;
  min-height: 0;
  position: relative;
  display: grid;
  place-items: center;
  /* 擋掉瀏覽器的捲動與下拉重新整理。少了這行，手機上往下拖會刷新頁面。 */
  touch-action: none;
  cursor: grab;
  /* 讓裡面的字可以用 cqmin 丈量這一格本身。圓圈的直徑就是這一格的短邊，所以字跟著
     cqmin 走，才會永遠跟圓成比例。 */
  container-type: size;
}
.hp-dial.dragging { cursor: grabbing; }

/* 填滿格子，讓 SVG 自己把圖縮進去（viewBox 預設 xMidYMid meet），而不是用
   aspect-ratio 把元素撐成正方形。
   撐成正方形的那種寫法在窄長的手機上會破版：轉盤那格高度比寬度大，height:100% 配
   aspect-ratio:1 算出來的寬度就超過螢幕，圓圈整個溢出去。交給 meet 的話，圓永遠是
   圓、永遠置中，而且短邊是哪一邊都不會超出去。 */
.hp-ring {
  width: 100%;
  height: 100%;
  display: block;
}
.hp-ring-track { fill: none; stroke: #2E2E27; stroke-width: 14; }
.hp-ring-ticks line { stroke: #43433B; stroke-width: 2; stroke-linecap: round; }
.hp-ring-fill {
  fill: none;
  stroke: #AEFF3E;
  stroke-width: 14;
  stroke-linecap: butt;
  transition: stroke 0.15s;
}
.hp-ring-knob { fill: #FAF9F4; stroke: #1F1F1D; stroke-width: 3; }

.tone-warn .hp-ring-fill { stroke: #FFD86B; }
.tone-danger .hp-ring-fill { stroke: #FF6B5A; }
.tone-down .hp-ring-fill { stroke: #4A4A42; }

/* 數字疊在環中間。grid 同格，不用絕對定位 —— 轉盤的大小是跟著螢幕高度變的，
   絕對定位要再算一次中心點。 */
.hp-readout {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.125rem;
  pointer-events: none;
}
.hp-figure {
  /* 跟著轉盤那一格的短邊走，而不是跟著視窗。圓圈的大小是由那一格決定的，而那一格
     有多大，取決於上下兩排角色與按鈕列吃掉多少 —— 跟 vh 沒有固定的比例關係。
     橫放的時候就是這樣破的：vh 算出來 66px，圓圈卻只有 126px，兩個數字疊起來比圓還高。 */
  font-size: clamp(1.25rem, 28cqmin, 5.5rem);
  font-weight: 900;
  line-height: 0.95;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.02em;
}
.hp-figure.flipped { transform: rotate(180deg); }
/* 兩個數字之間的那條線。它同時是「這兩個是同一隻的血量」的說明 —— 沒有它，上下兩個
   數字看起來像兩個人各自的血。 */
.hp-split {
  width: 38%;
  height: 0.0625rem;
  background: #43433B;
}
.hp-down {
  position: absolute;
  bottom: 8%;
  font-size: 0.75rem;
  font-weight: 900;
  letter-spacing: 0.18em;
  color: #FF6B5A;
  pointer-events: none;
}

/* ── 按鈕 ──────────────────────────────────────────────────────── */
.hp-actions {
  flex: none;
  display: flex;
  gap: 0.5rem;
}
.hp-btn {
  flex: 1 1 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.0625rem;
  padding: 0.5rem 0.5rem;
  border-radius: 0.5rem;
  border: 0.125rem solid transparent;
  font-family: inherit;
  font-size: 0.8125rem;
  font-weight: 900;
  letter-spacing: 0.04em;
  cursor: pointer;
}
.hp-btn small { font-size: 0.5625rem; font-weight: 700; opacity: 0.7; }
.hp-btn.ghost { background: transparent; border-color: #43433B; color: #B6B6AC; }
.hp-btn.ghost.arming { border-color: #FF6B5A; color: #FF6B5A; }
.hp-btn.lime { background: #AEFF3E; color: #1F1F1D; }
.hp-btn.lime:disabled { background: #2E2E27; color: #5A5A52; cursor: default; }

/* 返回只佔自己需要的寬度，另外兩顆才是對戰中在用的。 */
.hp-btn.back {
  flex: 0 0 auto;
  background: transparent;
  border-color: #35352F;
  color: #7A7A70;
  font-size: 0.6875rem;
}
</style>
