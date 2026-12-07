<script setup>
/* 血量計算器。
 *
 * 使用情境決定了這個畫面的每一個決定：手機平放在桌面中間，兩個人隔著桌子一起看。
 * 所以 ——
 *   - 上半部那排角色與數字是轉 180 度的，給對面的人讀。整排一起轉，而不是各自轉，
 *     這樣「我的左邊那隻」在對方眼裡就是「他的右邊那隻」，跟桌上實際的位置一致。
 *   - 數字是整個畫面最大的東西。平放在桌上的手機，閱讀距離是站著的人到桌面，
 *     比拿在手上遠得多。
 *   - 深色底。桌上通常還攤著卡片與骰子，亮面的白底在那堆東西中間最刺眼。
 *     #1F1F1D 與 #AEFF3E 都是這個專案本來就有的顏色（--accent-strong 與主要按鈕的
 *     螢光綠），不是另外調一組。
 *
 * 轉盤的數學全部在 data/hpDial.js，這裡只處理指標與畫面。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import PlayerBanner from '../tournament/PlayerBanner.vue'
import LanguageSwitcher from '../LanguageSwitcher.vue'
import VolumeToggle from '../VolumeToggle.vue'
import { currentIdentity, isSignedIn } from '../../data/currentPlayer'
import { resolveTitle } from '../../data/assetCatalogue'
import { asset } from '../../data/assetPath'
import {
  HP_STEP,
  canEvolve, createFighter, evolutionsLeft, evolve,
  angleForHp, hpAfterDrag, hpFromAngle, hpTone, resetFighter, snapHp
} from '../../data/hpDial'

const emit = defineEmits(['back'])
const { t } = useI18n()

const SLOTS = 3
const makeTeam = () => Array.from({ length: SLOTS }, (_, i) => createFighter(i))

/* 單人 / 雙人。
 *
 * 單人：這支手機只管自己的三隻。上面那排是同一組數字轉 180 度，給對面的人「讀」，
 *       他不會去碰。
 * 雙人：上面那排變成對手自己的三隻，各自獨立。一支手機記兩邊，兩個人各按各的那一側。
 *
 * 轉盤只有一個，歸「亮起來的那一隻」所有 —— 誰剛剛點了自己的角色，轉盤就在算誰的。
 * 做成一個轉盤而不是上下各一個，是因為桌上這支手機的中間只放得下一個夠大的圓，而
 * 「夠大」正是這個工具存在的理由。
 */
const dual = ref(false)

const mine = ref(makeTeam())
const theirs = ref(makeTeam())

// 選取同時記住「哪一側」與「第幾隻」。單人模式下 topSide 也是 mine，所以上下兩排會
// 一起亮同一隻 —— 那正是單人模式要的：同一組數字的兩個方向。
const sel = ref({ side: 'mine', i: 0 })
const topSide = computed(() => (dual.value ? 'theirs' : 'mine'))
const topTeam = computed(() => (dual.value ? theirs.value : mine.value))

const teamRef = side => (side === 'mine' ? mine : theirs)
const current = computed(() => teamRef(sel.value.side).value[sel.value.i])

// 從雙人切回單人時，若當時選的是對手那一側，選取會指向一個畫面上不存在的東西。
watch(dual, on => {
  rawHp.value = null
  if (!on && sel.value.side === 'theirs') sel.value = { side: 'mine', i: 0 }
})

/* 拖曳途中保留沒吸附過的連續值，放手才收斂。每一步都吸附的話，慢慢轉時每步不到一格，
   四捨五入會把餘數丟掉，變成「轉得慢就轉不動」。見 hpDial.test.js 的那條測試。 */
const rawHp = ref(null)
const shownHp = computed(() =>
  rawHp.value === null ? current.value.hp : snapHp(rawHp.value, current.value.max))

const tone = computed(() => hpTone(shownHp.value))
const sweep = computed(() => angleForHp(shownHp.value, current.value.max))

// 某一格要顯示的數字：正在被拖的那一隻顯示即時值，其他的顯示存下來的值。
function hpOf(side, i, f) {
  return isOn(side, i) ? shownHp.value : f.hp
}
function isOn(side, i) {
  return sel.value.side === side && sel.value.i === i
}

/* 名牌三段：朝對面 → 朝自己 → 收起來。
   做成一顆按鈕輪流切，而不是三個選項，是因為這個角落只容得下一顆 —— 而且這三種
   狀態本來就是一條線：先給別人看，想自己確認一下，看完就收起來把空間還給轉盤。 */
const BANNER_MODES = ['away', 'toward', 'off']
const bannerMode = ref('away')
function cycleBanner() {
  bannerMode.value = BANNER_MODES[(BANNER_MODES.indexOf(bannerMode.value) + 1) % BANNER_MODES.length]
}

const bannerShown = computed(() => isSignedIn.value && bannerMode.value !== 'off')

/* ── 疊上去的東西要自己塞進空白，而不是叫圓讓位 ──────────────────────
 *
 * 圓的上限永遠是「上下兩排角色之間」那一段 —— 它頂到哪就是哪，不因為旁邊擺了什麼而
 * 縮小。圓是內接的，所以必然留下空白：直放時在上下，橫放時在左右。QR／名牌與控制就
 * 縮到剛好塞進那段空白。
 *
 * 用 JS 量而不是寫 CSS：要算的是「短邊決定的圓」跟「長邊」之間差多少，那是兩個軸互算
 * 出來的值，CSS 的 calc 除不了長度。offsetWidth/Height 不含 transform，所以縮放之後
 * 再量還是量到原本的大小，不會一路越縮越小。
 */
const stageRef = ref(null)
const idRef = ref(null)
const sideRef = ref(null)
const idScale = ref(1)
const ctrlScale = ref(1)

function fitOverlays() {
  const st = stageRef.value
  if (!st) return
  const w = st.clientWidth
  const h = st.clientHeight
  if (!w || !h) return
  // 圓的直徑就是短邊，剩下的都是空白。
  const slack = Math.abs(h - w) / 2
  const vertical = h >= w
  const fit = el => {
    if (!el) return 1
    const need = vertical ? el.offsetHeight : el.offsetWidth
    return need ? Math.min(1, slack / need) : 1
  }
  idScale.value = fit(idRef.value)
  ctrlScale.value = fit(sideRef.value)
}

let ro = null
onMounted(() => {
  ro = new ResizeObserver(fitOverlays)
  ro.observe(stageRef.value)
  fitOverlays()
})
onBeforeUnmount(() => ro?.disconnect())
// 名牌收起／展開會改變那一落的高度，而 ResizeObserver 看的是轉盤那一格，它不會變。
watch(() => bannerShown.value, () => nextTick(fitOverlays))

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

/* ── 拖曳與點擊 ────────────────────────────────────────────────────── */
const dialRef = ref(null)
const dragging = ref(false)
let lastAngle = 0
let lastSnapped = 0

// 圓盤正中央那塊不接受操作。數字就印在那裡，而越靠近圓心，一點點位移就會讓角度亂轉 ——
// 手指放在數字上想看清楚，結果血量自己跑掉，是這種轉盤最惱人的一種。
const DEAD_ZONE = 0.45
/* 可按範圍的外緣。轉盤那一格現在比圓大得多（圓是內接的，長螢幕上下、寬螢幕左右都
   留著空白），沒有外緣的話，按那片空白一樣會依角度改血量 —— 而那裡現在放著名牌與
   QR，手指本來就會經過。環本身在 0.86，留到 1.2 讓圓邊緣外一點仍然按得到。 */
const OUTER_LIMIT = 1.2

function polarAt(e) {
  const r = dialRef.value.getBoundingClientRect()
  const half = Math.min(r.width, r.height) / 2
  const dx = e.clientX - (r.left + r.width / 2)
  const dy = e.clientY - (r.top + r.height / 2)
  return {
    deg: (Math.atan2(dy, dx) * 180) / Math.PI + 90,
    // 跟半徑的比例，不是絕對距離 —— 轉盤大小是跟著螢幕變的。
    radius: half > 0 ? Math.hypot(dx, dy) / half : 0
  }
}

function onDown(e) {
  const { deg, radius } = polarAt(e)
  if (radius < DEAD_ZONE || radius > OUTER_LIMIT) return

  dragging.value = true
  // 點下去先跳到那個位置（絕對），之後再接著拖（相對累加）。兩種對應關係分得很開：
  // 想直接設成某個值就點環上那一點，想微調就按著轉。
  const jumped = hpFromAngle(deg, current.value.max)
  const changed = jumped !== current.value.hp
  commit(jumped)
  rawHp.value = jumped
  lastSnapped = jumped
  lastAngle = deg
  if (changed) navigator.vibrate?.(8)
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
  const team = teamRef(sel.value.side)
  team.value = team.value.map((f, i) => (i === sel.value.i ? { ...f, hp } : f))
}

/* ── 角色與按鈕 ────────────────────────────────────────────────────── */
function select(side, i) {
  if (dragging.value) return
  // 切換時把拖曳中的暫存丟掉，否則下一隻會接收上一隻沒收斂的值。
  rawHp.value = null
  sel.value = { side, i }
}

function doEvolve() {
  if (!canEvolve(current.value)) return
  rawHp.value = null
  const team = teamRef(sel.value.side)
  team.value = team.value.map((f, i) => (i === sel.value.i ? evolve(f) : f))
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
  // 雙人模式下兩邊一起重置。只清自己那側的話，下一局開始時對面還掛著上一局的血量。
  mine.value = mine.value.map(resetFighter)
  theirs.value = theirs.value.map(resetFighter)
}

const me = computed(() => ({
  playerKey: currentIdentity.value.code ? `code:${currentIdentity.value.code}` : 'local',
  name: currentIdentity.value.name || t('player.guest'),
  code: currentIdentity.value.code,
  avatar: currentIdentity.value.avatar,
  background: currentIdentity.value.background,
  title: resolveTitle(currentIdentity.value.titleId),
  // 戰績刻意不帶：要拿到得多打一支排行榜 API，而這裡要回答的是「你是誰」，不是戰績。
  // winRate 一定要明寫 null —— PlayerBanner 用 `!== null` 判斷要不要畫那一欄，傳
  // undefined 的話會印出「勝率 undefined%」。
  medals: { gold: 0, silver: 0, bronze: 0 },
  events: 0,
  winRate: null
}))

/* 桌邊有人問「這是什麼 app」的時候，用講的要講一串網址，用掃的只要把手機轉過去。
   放在轉盤左邊而不是疊在上面：它是給別人掃的，不是給自己看的，不該跟血量搶中間。 */
const qrSrc = asset('image/plakoro-url-qrcode.png')

function slotLabel(i) {
  return `${t('hp.slot')} ${String(i + 1).padStart(2, '0')}`
}
</script>

<template>
  <div class="hp-board">
    <!-- 上排。單人模式時這是自己那三隻轉 180 度給對面讀；雙人模式時這是對手自己的
         三隻，他點得動。整排一起轉，所以位置關係跟桌上一致。 -->
    <div class="hp-roster flipped">
      <button
        v-for="(f, i) in topTeam"
        :key="`top-${i}`"
        class="hp-chip"
        :class="[`tone-${hpTone(hpOf(topSide, i, f))}`, { on: isOn(topSide, i) }]"
        @click="select(topSide, i)"
      >
        <span class="hp-chip-name">{{ slotLabel(i) }}</span>
        <span class="hp-chip-hp">{{ hpOf(topSide, i, f) }}</span>
        <span class="hp-chip-max">/ {{ f.max }}</span>
        <span class="hp-chip-pips">
          <i v-for="s in 2" :key="s" :class="{ lit: f.stage >= s }" />
        </span>
      </button>
    </div>

    <div ref="stageRef" class="hp-stage">
      <!-- 網站 QR、名牌、控制全部疊在轉盤這一層上，而不是跟它分一排。
           圓是「短邊決定」的，所以任何跟它並排的東西都直接從直徑上扣 —— QR 擺在旁邊
           就少掉約 60px 的圓。疊上去則不花錢：圓是內接的，長螢幕上下、寬螢幕左右一定
           有一段空白，而那段空白正好夠放這些東西。
           代價是「短邊與長邊差不多」的螢幕上它們會靠近圓，所以下面把可按範圍收了外緣
           （OUTER_LIMIT），空白那一帶按下去不會改血量。 -->
      <!-- QR 與名牌疊成左上角的一落：QR 在上、名牌在下，兩張各自都是橫的。
           兩個都在回答「這是什麼、我是誰」，疊在一起讀是一件事；分在畫面上下兩端
           則要掃兩次。 -->
      <div ref="idRef" class="hp-id" :style="{ '--s': idScale }">
        <img class="hp-qr" :src="qrSrc" alt="" loading="lazy" decoding="async">
        <div v-if="bannerShown" class="hp-banner" :class="{ flipped: bannerMode === 'away' }">
          <!-- lg 而不是預設尺寸：這張名牌是要給桌子對面的人讀的，閱讀距離跟拿在手上
               完全不同，跟血量數字放大的理由是同一個。 -->
          <PlayerBanner :nameplate="me" size="lg" />
        </div>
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

    <!-- 自己這一排，連同掛在它右上角的兩顆小控制。包一層是為了讓那兩顆能用
         `bottom: 100%` 貼在這一排的正上方 —— 用固定距離從畫面底部算的話，按鈕列
         的高度一變（例如換個語言字變兩行）就會疊在一起。 -->
      <!-- 四顆控制貼右（角色 03 正上方），壓在轉盤層的最下緣。 -->
      <div class="hp-lower">

        <!-- 四顆排成 2×2 而不是一直排：疊成一column 有四個按鈕高，會把這一條撐到比
             名牌還高，轉盤就被擠掉那一截。擠在同一角，還是同一叢。 -->
        <div ref="sideRef" class="hp-side" :style="{ '--s': ctrlScale }">
          <button class="hp-side-btn" :class="{ on: dual }" @click="dual = !dual">
            {{ dual ? t('hp.dual') : t('hp.single') }}
          </button>
          <button
            class="hp-side-btn icon"
            :class="{ off: bannerMode === 'off' }"
            :aria-label="t('hp.bannerToggle')"
            @click="cycleBanner"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
                 stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="12" cy="8" r="4" />
              <path d="M4.5 20.5c0-3.6 3.4-6 7.5-6s7.5 2.4 7.5 6" />
            </svg>
          </button>
          <!-- 音量與語言在這一頁搬進來，右上角的 GlobalTopBar 同時收起（見 App.vue）。
               這一頁的右上角是對手那排角色，而這兩顆是「我」在用的。 -->
          <VolumeToggle />
          <LanguageSwitcher drop="up" />
        </div>
      </div>
    </div>

    <div class="hp-own">
      <div class="hp-roster">
        <button
          v-for="(f, i) in mine"
          :key="`me-${i}`"
          class="hp-chip"
          :class="[`tone-${hpTone(hpOf('mine', i, f))}`, { on: isOn('mine', i) }]"
          @click="select('mine', i)"
        >
          <span class="hp-chip-name">{{ slotLabel(i) }}</span>
          <span class="hp-chip-hp">{{ hpOf('mine', i, f) }}</span>
          <span class="hp-chip-max">/ {{ f.max }}</span>
          <span class="hp-chip-pips">
            <i v-for="s in 2" :key="s" :class="{ lit: f.stage >= s }" />
          </span>
        </button>
      </div>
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
   （那個是 overflow-y:auto），高度自己切成「頂條 / 上排 / 轉盤 / 下排 / 按鈕」五段。 */
.hp-board {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
  padding: 0.375rem 0.75rem 0.75rem;
  background: #1F1F1D;
  color: #FAF9F4;
  position: relative;
  overflow: hidden;
  user-select: none;
  -webkit-user-select: none;
}

/* ── 轉盤那一層：左邊 QR、右邊轉盤 ─────────────────────────────── */
/* 轉盤獨佔這一整格，一點 padding 都沒有 —— 圓的上限永遠是上下兩排角色之間那一段，
   頂到哪就是哪。疊上去的東西一律不准叫它讓位：上一版用 padding 替名牌留位子，320×568
   上圓就從 258 掉到 204。改成那些東西自己縮到塞得進空白（見 fitOverlays）。 */
.hp-stage {
  position: relative;
  flex: 1 1 auto;
  min-height: 0;
  display: grid;
}

/* 左上角那片空白上的一落：QR 在上、名牌在下，兩張都維持橫的。
   直向疊而不是並排：並排的話整落會變成 QR 加名牌那麼寬（320 的螢幕上超過三分之二
   個版面），而上下疊只佔名牌的寬度，右邊留給轉盤呼吸。 */
.hp-id {
  position: absolute;
  top: 0;
  left: 0;
  z-index: 2;
  /* 縮放係數由 fitOverlays() 量出來。原點在左上角，縮小時往離圓最遠的方向收。 */
  transform: scale(var(--s, 1));
  transform-origin: top left;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.375rem;
  /* 自己不接事件，沒被子元素蓋到的地方還是轉盤的。 */
  pointer-events: none;
}
.hp-id > * { pointer-events: auto; }

/* 上限壓在 4rem：它是給別人掃的，不是這頁的主角。 */
.hp-qr {
  flex: none;
  width: clamp(2.25rem, 13vw, 4rem);
  aspect-ratio: 1;
  border-radius: 0.25rem;
  /* QR 要有白底才掃得到 —— 深色板子直接透上來的話對比是反的。 */
  background: #FAF9F4;
  padding: 0.1875rem;
  box-sizing: border-box;
}

/* ── 疊在轉盤最下緣：名牌貼左、控制貼右 ────────────────────────── */
.hp-lower {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 2;
  display: flex;
  align-items: flex-end;
  /* 只剩控制那一叢，靠右。 */
  justify-content: flex-end;
  /* 自己不接事件，讓沒被子元素蓋到的地方還是轉盤的；子元素各自收回來。 */
  pointer-events: none;
}
.hp-lower > * { pointer-events: auto; }
.hp-banner { display: flex; }
.hp-banner.flipped { transform: rotate(180deg); }

/* ── 角色排 ─────────────────────────────────────────────────────── */
.hp-roster {
  flex: none;
  display: flex;
  gap: 0.375rem;
}
.hp-roster.flipped { transform: rotate(180deg); }

.hp-own { flex: none; }

/* 四顆控制擠在角色 03 上方，排成 2×2。 */
.hp-side {
  flex: none;
  /* 同 .hp-id，原點在右下角。 */
  transform: scale(var(--s, 1));
  transform-origin: bottom right;
  display: grid;
  grid-template-columns: repeat(2, auto);
  gap: 0.25rem;
}
/* 搬進來的那兩顆原本長在半透明黑底上（右上角壓在插圖上的情境），這裡的底是實色，
   所以跟旁邊兩顆統一成同一種殼。 */
.hp-side :deep(.volume-toggle),
.hp-side :deep(.lang-globe-btn) {
  width: 1.75rem;
  height: 1.75rem;
  border: 0.125rem solid #35352F;
  border-radius: 0.4375rem;
  background: #26261F;
  color: #8C8C82;
}
.hp-side-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 1.75rem;
  height: 1.75rem;
  padding: 0;
  border: 0.125rem solid #35352F;
  border-radius: 0.4375rem;
  background: #26261F;
  color: #8C8C82;
  font-family: inherit;
  font-size: 0.75rem;
  font-weight: 900;
  line-height: 1;
  cursor: pointer;
}
.hp-side-btn.on { border-color: #AEFF3E; color: #AEFF3E; }
.hp-side-btn.icon svg { width: 1rem; height: 1rem; }
/* 收起來的時候人像是暗的 —— 這顆鍵的狀態就是「名牌在不在」。 */
.hp-side-btn.icon.off { color: #4A4A42; }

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
  min-width: 0;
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
  /* 23cqmin，不是更大。轉盤那一格現在整格都是它的，所以 cqmin 是整格的短邊，而字
     能用的其實只有「圓內側的內接方框」—— 大約是短邊的 0.6 倍。照整格的比例放大會
     直接頂到環上：28cqmin 時三位數寬 217px，而內接方框只有 212px。 */
  font-size: clamp(1.25rem, 23cqmin, 5.5rem);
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
