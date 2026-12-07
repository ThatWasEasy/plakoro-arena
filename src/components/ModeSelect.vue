<script setup>
import leaderboardIcon from '../assets/images/leaderboard.png'
import logoIcon from '../assets/logo.png'
import { asset, bundled } from '../data/assetPath'
import { copyShare } from '../data/shareTool'
import { useI18n } from 'vue-i18n'

import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { isAdminAccount, isAdminMode } from '../data/adminSession'
import { isBeta } from '../data/betaMode'
// 這個畫面有兩個地方會開社群（選單卡片與角落的標記），條款第八條也用同一個網址。
import { LINE_COMMUNITY_URL as LINE_URL } from '../data/community'
import { shopOpen } from '../data/handbookTiers'
import { giftCount, hasGifts, refreshGifts } from '../data/gifts'
import { refreshAnnouncements, unreadCount } from '../data/announcements'
import { refreshTicker, tickerText } from '../data/ticker'
import { refreshPoints } from '../data/points'
import Icon from './Icon.vue'
import ModeIcon from './icons/ModeIcon.vue'

const emit = defineEmits(['pick', 'gifts', 'notices'])

// 信封上的數字：沒讀的公告，加上沒領的禮物。兩種都是「有東西在等你」，分成兩個數字
// 只是要人自己加起來。
const waiting = computed(() => unreadCount.value + giftCount.value)
const { t } = useI18n()

// 書店開了沒。值由後台決定（見 data/handbookTiers.js 的 shopOpen），伺服器讀的是同一個
// 值 —— 以前這是 build 時的旗標，要跟後端的環境變數一起翻，少翻一邊就會變成「點得進去
// 但拿到 404」或「伺服器開了但卡片是死的」。現在只有一個值，不可能只翻一半。

// Adding a mode should never mean re-tuning the layout, so the grid is driven off this list
// rather than hand-written cards.
//
// `enabled: false` hides a mode from the menu while leaving it fully built and reachable in
// code. Deleting the entry instead would leave its component, i18n strings and data loader with
// no visible caller, which is how features quietly rot — this way re-enabling is one word.
const MODES = [
  // First, because that is where it belongs once it ships — and putting it anywhere else now
  // would mean moving every card on launch day.
  //
  // Shown to everyone, openable by nobody but the organiser. `comingSoon` is deliberately not
  // `adminOnly`: a card nobody else can see is a surprise when it launches, and a card that
  // says 即將上線 is the announcement. Gated on the account rather than on admin *mode*, so
  // checking on progress doesn't mean turning the admin cards on first.
  { key: 'online', comingSoon: true },
  { key: 'duel' },
  // 緊跟著對戰模式：這是對戰「當下」會打開的東西，跟前面那些賽前查資料的工具不同類。
  // 手機會被平放在桌子中間，所以它離兩個人的手都要近，排在第一列才拿得到。
  { key: 'hpCounter' },
  { key: 'solo' },
  { key: 'diceBuilder' },
  // Hidden 2026-08-28: the market data behind it isn't maintainable by hand yet — most listing
  // sources need a login to snapshot, so the figures would go stale without anyone noticing.
  { key: 'priceLog', enabled: false },
  // Paid content, so the card is always shown and the chapters behind it are not: what a
  // player owns is checked when a chapter is opened, never by hiding the shelf.
  //
  // 書店沒開的時候標成 `comingSoon`：書架本身早就能在正式環境實測，但伺服器對非管理員
  // 一律回 404，放人進去只會看到一個空書架。卡片仍然顯示，因為「即將上線」就是公告
  // 本身 —— 見上面的 'online'。
  // comingSoon 寫成函式而不是值：這一格要等伺服器答覆才知道，而 MODES 是模組層級的
  // 常數，寫成 `!shopOpen.value` 只會在載入那一刻算一次，之後開賣了卡片也不會活過來。
  { key: 'handbook', comingSoon: () => !shopOpen.value },
  // 接在手冊右邊。哪一盒裡有什麼零件，是站在店裡拿著盒子時要查的 —— 那是會在手機上
  // 臨時打開的那種問題，不該藏在第二層。
  { key: 'productInfo' },
  { key: 'typeChart' },
  // A link out, not a mode. `url` is what tells the menu to render an anchor instead of a
  // button — the card looks the same either way, but one changes screen and one leaves.
  { key: 'line', url: LINE_URL },
  // `group` moves a mode one level down. The top level is what a player opens the app to do;
  // these three are things an organiser or a theorycrafter comes looking for, and keeping them
  // up front pushed the front page past the point where every card still fit.
  // 招式期望排行：查某一招平均打多少，是在想組牌時才會問的問題，不是開 app 的第一件事。
  { key: 'tierList', group: 'tools' },
  // 哪裡買得到：找得到的人多半是已經決定要買的人，不是打開 app 要做的第一件事。
  { key: 'storeInfo', group: 'tools' },
  // 主題卡只在實體聚會用得到，所以不佔首頁 —— 會翻到它的人是正要出門參賽的人。
  { key: 'themeCards', group: 'tools' },
  { key: 'tournament', group: 'tools' },
  { key: 'tierMaker', group: 'tools' },
  // 所有人都看得到，數值只有後台改得動（調整鍵長在那張圖上，見 TraitChartApp）。
  { key: 'traitChart', group: 'tools' },
  // Only ever shown once admin mode is on (see App.vue's triple-tap-the-version-number entry
  // point) — hidden rather than just inert, so its existence isn't a hint to someone poking
  // around the menu who hasn't passed the PIN check.
  { key: 'adminSwitch', group: 'tools', adminOnly: true },
  { key: 'adminRewards', group: 'tools', adminOnly: true },
  { key: 'adminSeason', group: 'tools', adminOnly: true },
  { key: 'adminHandbook', group: 'tools', adminOnly: true },
  { key: 'adminSales', group: 'tools', adminOnly: true },
  // 折扣碼跟營收分開：營收那幾頁在看已經發生的事，折扣碼是在設定接下來要發生的事。
  { key: 'adminCoupons', group: 'tools', adminOnly: true },
  { key: 'adminNotice', group: 'tools', adminOnly: true },
  // 跑馬燈跟公告分開：一個是一則一則要讀完的，一個是一行一直在跑的字。
  { key: 'adminTicker', group: 'tools', adminOnly: true }
]

const GROUPS = [{ key: 'tools' }]

const openGroup = ref(null)

/* 分享這個工具：一次把 QR 圖與網址寫進剪貼簿。貼到聊天室得到圖，貼到輸入框得到網址。
   按完換個字再換回來，而不是跳一個 toast —— 這顆鈕在角落，回饋長在它自己身上最省事。
   失敗也要講：靜悄悄什麼都沒發生，使用者只會一直按。 */
const QR_SRC = asset('image/plakoro-url-qrcode.png')
const shareState = ref('idle')
let shareTimer = null
async function shareTool() {
  const result = await copyShare(QR_SRC)
  shareState.value = result === 'failed' ? 'failed' : 'copied'
  clearTimeout(shareTimer)
  shareTimer = setTimeout(() => { shareState.value = 'idle' }, 2000)
}
const shareLabel = computed(() => {
  if (shareState.value === 'copied') return t('mode.shareCopied')
  if (shareState.value === 'failed') return t('mode.shareFailed')
  return t('mode.shareTool')
})

function visible(m) {
  return m.enabled !== false && (!m.adminOnly || isAdminMode.value)
}

// Visible but inert until it is finished — and never inert for the person building it.
function locked(m) {
  const soon = typeof m.comingSoon === 'function' ? m.comingSoon() : !!m.comingSoon
  return soon && !isAdminAccount.value
}

const topLevel = computed(() => [
  ...MODES.filter(m => visible(m) && !m.group),
  ...GROUPS.map(g => ({ ...g, isGroup: true }))
])

const groupModes = computed(() =>
  MODES.filter(m => visible(m) && m.group === openGroup.value))

const cards = computed(() => (openGroup.value ? groupModes.value : topLevel.value))

function pick(card) {
  if (locked(card)) return
  if (card.isGroup) openGroup.value = card.key
  else emit('pick', card.key)
}

function label(card) {
  return card.isGroup ? t('mode.group.' + card.key) : t('mode.' + card.key)
}

// The cards, split into rows here rather than left to wrap.
//
// Wrapping decides which card lands on which line, but gives the lines no way to share the
// height they have: a wrapped line is as tall as its contents, so each mode added pushed the
// last line further past the bottom of the stage — at nine it was clipped. Real rows can each
// take `flex: 1` and divide the box between them, so the cards shrink instead.
const COLUMNS = 3

// --- notice ticker ---
//
// How many copies of the message the track carries.
//
// Two is not always enough. The track slides left by exactly one copy's width and then jumps
// back, which is seamless only while the copies that remain still cover the full width of the
// band. With the Chinese message the copy came out 17px narrower than the band, so for one
// frame at the loop point a sliver of empty track showed — the flicker. A shorter message, or
// a wider stage, makes that sliver bigger.
//
// So it is measured rather than guessed: enough copies to cover the band, plus one to slide
// away. Re-measured on resize, since this app scales its whole type scale with the stage.
const tickerEl = ref(null)
const tickerCopies = ref(2)

function measureTicker() {
  const el = tickerEl.value
  if (!el) return
  const first = el.querySelector('.mt-text')
  if (!first) return
  const copyW = first.getBoundingClientRect().width
  const bandW = el.getBoundingClientRect().width
  if (!copyW || !bandW) return
  tickerCopies.value = Math.max(2, Math.ceil(bandW / copyW) + 1)
}

// 字是公告拿回來才有的，而且後台改一句話就會換一次長度 —— 量一次不夠，要跟著字重量。
// nextTick 是因為要量的是渲染之後的寬度。
watch(tickerText, async () => {
  await nextTick()
  measureTicker()
})

// 用 ResizeObserver 而不是 window 的 resize：要重量的時機是「帶子的寬度變了」，而那
// 跟 resize 事件何時送達是兩件事 —— iOS 轉向時 resize 來得比尺寸更新早，量到的還是轉
// 之前的寬度，而且之後不保證再來一次。結果就是橫向時份數還停在直向算出來的 2，一份字
// 鋪不滿變寬的帶子，捲到一半會露出大片空白（看起來就像字不見了）。
//
// ResizeObserver 是元素自己說「我變了」，不會早也不會漏。
//
// 要等元素真的存在才裝得上去：帶子是 v-if="tickerText"，而字是公告拿回來之後才有的，
// 掛載當下那個 ref 還是 null。
let tickerObserver = null

watch(tickerEl, el => {
  tickerObserver?.disconnect()
  tickerObserver = null
  if (el && window.ResizeObserver) {
    tickerObserver = new ResizeObserver(measureTicker)
    tickerObserver.observe(el)
  }
}, { immediate: true })

onMounted(() => {
  measureTicker()
  window.addEventListener('resize', measureTicker)
  // Asked every time the menu is shown, not once at startup: a prize handed out while the app
  // sat open should be waiting when they come back to this screen. The balance beside the
  // avatar moves for the same reasons, so it is re-read on the same trigger.
  refreshGifts()
  refreshPoints()
  // 公告不需要登入，所以跟禮物不同 —— 它每次回到主畫面都重讀，不管有沒有人登入。
  refreshAnnouncements()
  // 跑馬燈同理，而且它是這個畫面上唯一會自己變的東西。
  refreshTicker()
})
onBeforeUnmount(() => {
  tickerObserver?.disconnect()
  window.removeEventListener('resize', measureTicker)
})

// The track is `copies` wide; sliding by one copy is 100/copies percent of it.
const tickerShift = computed(() => `-${(100 / tickerCopies.value).toFixed(4)}%`)

const rows = computed(() => {
  const out = []
  for (let i = 0; i < cards.value.length; i += COLUMNS) {
    out.push(cards.value.slice(i, i + COLUMNS))
  }
  return out
})
</script>

<template>
  <div class="board select-board mode-select">
    <!-- Decoration, so it is out of the accessibility tree and out of the way of every click
         on the screen. One element, not a field of them: the mascot is a repeating background
         on a single layer, and the only thing that moves is that layer's transform. -->
    <div class="mode-bg" aria-hidden="true"></div>

    <h1 class="mode-wordmark">PLAKORO ARENA<sup v-if="isBeta" class="mode-beta">(BETA)</sup></h1>

    <!-- A bounded box with real rows inside it, rather than cards left to wrap. The box itself
         is a fixed share of the screen (see .mode-grid); the rows divide that fixed height
         between them, so adding a mode makes every card a little shorter rather than growing
         the box and squeezing the ticker/credit below it. -->
    <div class="mode-grid">
      <div v-for="(row, i) in rows" :key="i" class="mode-row">
        <component
          :is="c.url ? 'a' : 'button'"
          v-for="c in row"
          :key="c.key"
          :class="['select-card', 'mode-card', { locked: locked(c) }]"
          :href="c.url"
          :target="c.url ? '_blank' : undefined"
          :rel="c.url ? 'noopener noreferrer' : undefined"
          @click="c.url ? undefined : pick(c)"
        >
          <ModeIcon :name="c.key" />
          <!-- 文字自成一欄，圖示才能對齊整塊文字的中線。「即將上線」那種兩行的卡，圖示
               若跟文字同層會黏在第一行旁邊，看起來像是只屬於標題。 -->
          <span class="mode-card-text">
            <span class="select-card-title mode-card-title">{{ label(c) }}</span>
            <!-- Only for the people who are waiting. To the one person who can open it, it is
                 not coming soon — it is the screen they are working on, and the label would be
                 telling them something they already know. -->
            <span v-if="locked(c)" class="mode-card-soon">{{ t('mode.comingSoon') }}</span>
          </span>
        </component>
      </div>
    </div>

    <div v-if="openGroup" class="mode-back">
      <button class="btn secondary" @click="openGroup = null">{{ t('common.back') }}</button>
    </div>

    <!-- Corner marks. Out of flow on purpose: they are decoration laid over the board, and as
         flex children they took their height straight out of the card grid — adding the second
         one shrank every card from 54px to 21px. Absolute, they cost the layout nothing and can
         be whatever size suits them. -->
    <div class="mode-mark-row">
      <!-- Bottom left, opposite the Line mark, and only when something is waiting. An unopened
           prize should be the hardest thing on this screen to miss — tucked into a dot on the
           avatar it would go unnoticed for weeks. -->
      <!-- 公告與禮物同一個入口。分成兩顆的話，這個角落要同時回答「有沒有新消息」跟
           「有沒有東西可以拿」，而玩家問的其實是同一個問題：有沒有新的東西。
           信封永遠在 —— 它是一個隨時能回去翻的地方，不是只有有新東西時才出現的通知。
           有禮物在等的時候它會跳動，那是原本那顆禮物鈕唯一不能失去的東西。 -->
      <button
        class="mode-mail"
        :class="{ nudge: hasGifts }"
        :aria-label="t('mailbox.title')"
        @click="emit('notices')"
      >
        <Icon class="mode-mail-icon" name="mail" />
        <span v-if="waiting" class="mode-mail-badge">{{ waiting > 99 ? '99+' : waiting }}</span>
      </button>
      <!-- Stacked above the Line mark rather than placed beside it: both are marks in the
           same corner, and a second one on the same line would read as a pair of equals. -->
      <div class="mode-marks">
        <!-- 排在排行榜上面。這一疊是由下往上「越上面越偏外」—— Line 是官方社群、排行榜
             是站內的，而分享是把站本身交出去，離得最遠。 -->
        <button class="mode-mark" :aria-label="t('mode.shareTool')" @click="shareTool">
          <img class="mode-mark-qr" :src="QR_SRC" alt="" aria-hidden="true">
          <span class="mode-mark-bubble mode-mark-bubble-lb">{{ shareLabel }}</span>
        </button>
        <button class="mode-mark" :aria-label="t('leaderboard.title')" @click="emit('pick', 'leaderboard')">
          <img :src="bundled(leaderboardIcon)" alt="" aria-hidden="true">
          <span class="mode-mark-bubble mode-mark-bubble-lb">{{ t('leaderboard.title') }}</span>
        </button>
        <a
          class="mode-mark"
          :href="LINE_URL"
          target="_blank"
          rel="noopener noreferrer"
          :aria-label="t('mode.line')"
        >
          <img :src="bundled(logoIcon)" alt="" aria-hidden="true">
          <span class="mode-mark-bubble">{{ t('mode.lineJoin') }}</span>
        </a>
      </div>
    </div>

    <!-- Announcements. The track holds as many copies as it takes to stay covered, and slides
         by exactly one of them, so at the loop point a copy is standing where the one before it
         started and the seam never shows. -->
    <div v-if="tickerText" ref="tickerEl" class="mode-ticker" aria-live="off">
      <div class="mt-track" :style="{ '--shift': tickerShift }">
        <span
          v-for="i in tickerCopies"
          :key="i"
          class="mt-text"
          :aria-hidden="i > 1 ? 'true' : undefined"
        >{{ tickerText }}</span>
      </div>
    </div>

    <!-- Attribution sits on the mode select rather than inside each mode: it's the one screen
         every player passes through, and the play screens have no spare room for it. -->
    <div class="select-credit">
      <div>{{ t('credit.sources') }}</div>
      <!-- 先說資料哪裡來的，再說哪些東西是本站自己的，最後才是別人的版權。中間這一條是
           為了讓「未經授權」這四個字站得住 —— 真的要主張的時候，站上早就寫著。 -->
      <div>{{ t('credit.own') }}</div>
      <div>{{ t('credit.rights') }}</div>
    </div>
  </div>
</template>

<style scoped>
/* Every direct child below (title, menu, Line mark, ticker, credit) claims a fixed share of this
   column via `flex: <n> 1 0`, rather than being sized by its own content. That's the whole fix
   for a bug this screen used to have: the menu's content (how many rows of mode cards it has)
   used to decide how tall the menu's box was, which meant a longer menu could crowd the ticker
   and credit text out of the space they needed — the exact opposite of what should determine
   what. Every section now gets the same slice of the screen no matter what's inside it; content
   fits (or is centred, or is capped) within its own slice instead of dictating it. */
.mode-select {
  display: flex;
  flex-direction: column;
  align-items: center;
  /* The drifting layer is clipped to the screen, and everything else sits above it. */
  position: relative;
  isolation: isolate;
}

/* The mascot field.
 *
 * Why it is built this way rather than the obvious way: animating `background-position` would
 * repaint the whole area on every frame, on the main thread. A transform on one layer is
 * handed to the compositor instead — the tile is rasterised once and then just moved, so the
 * cost is flat no matter how large the field or how many mascots are visible.
 *
 * The loop is seamless because the slide is exactly one tile in each axis, measured *inside*
 * the rotation: rotate first, then translate, so the travel and the tile grid share a
 * coordinate system. One cell across and one cell down lands on an identical arrangement.
 */
.mode-bg {
  position: absolute;
  inset: 0;
  z-index: -1;
  overflow: hidden;
  pointer-events: none;
}

.mode-bg::before {
  /* The cell, not the mascot. Two things are baked into the image rather than done here —
     the mascot's own -50° tilt and the transparent gap around it — and both have to be,
     because CSS cannot space a repeating background (background-size sets the drawn size and
     the repeat period at once) and a CSS rotation would turn the whole lattice, dragging the
     drift off its diagonal with it. See scripts/make-emblem-tile.py.
     Changing this scales mascots and gaps together, keeping their ratio. */
  --tile: 8rem;
  content: '';
  position: absolute;
  /* A whole cell of overhang on every side, so the half-cell the layer travels can never
     bring an edge into view — the same idea as the ticker's extra copies, except the layer is
     simply larger rather than duplicated.
     Measured in cells, not percent: a percentage resolves against the parent, and 20% of a
     short stage came out *smaller* than the travel — the top edge crossed into view near the
     end of every cycle and the reset read as a jump. Tied to --tile, it cannot drift out of
     step again. */
  inset: calc(var(--tile) * -1);
  background-image: url('../assets/gray-plakoro-mascot-emblem-tile.png');
  background-repeat: repeat;
  background-size: var(--tile) var(--tile);
  /* Faint: this is the texture of the board, not a thing to look at. The artwork is already
     grey, so opacity alone is enough and there is no filter on the paint path. */
  opacity: 0.25;
  transform: translate3d(0, 0, 0);
  /* One cell per 6s. The duration is the speed, and the distance is fixed at exactly one cell
     in each axis (anything else breaks the seam) — so this has to move with --tile to hold a
     speed steady. Half of 8rem diagonally over 4.5s is ~35px/s. */
  animation: mode-bg-drift 4.5s linear infinite;
  will-change: transform;
}

/* Straight down-left, in screen space, by *half* a cell — the offset course repeats every half
   step diagonally, so half a cell lands on the same arrangement again and the loop is seamless
   at twice the rate a full cell would be. A true 45° toward the bottom-left corner, which reads
   as drifting in from the top-right. The mascots are tilted inside the image, so their angle
   and this direction are independent of each other. */
@keyframes mode-bg-drift {
  to { transform: translate3d(calc(var(--tile) * -0.5), calc(var(--tile) * 0.5), 0); }
}

@media (prefers-reduced-motion: reduce) {
  /* The texture stays, the drift goes. */
  .mode-bg::before { animation: none; }
}

/* Set large enough to read as the screen's title rather than a heading over a list. */
.mode-wordmark {
  /* Fixed, not a share of what's left. A title is one line of a known size — letting it grow
     with the stage only moved it around relative to the chip above it, and that relationship
     is the whole reason the space above exists.
     4.5rem of it is reserved for the player chip (a 3.5rem avatar at a 0.5rem offset, plus
     room to breathe): the chip grew when it took the player's code, and a centred title on a
     16:9 stage reaches far enough left to run into it. The title sits in the 3.5rem below. */
  flex: none;
  /* 4.25rem reserved above for the chip, 2.25rem of title, 0.75rem below it. The height is the
     sum rather than a round number, so changing the title's size or the room underneath pushes
     the box instead of squeezing what sits inside it. */
  height: 7.25rem;
  padding: 4.25rem 0 0.75rem;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: center;
  margin: 0;
  /* rem, not vw: the app already scales its root font with the stage, so a viewport unit
     here would drift out of step with everything around it. */
  font-size: 2.25rem;
  /* Exactly the font size, so the box arithmetic above is the arithmetic the browser uses —
     a default line box is taller than the type and would make the reserved space a guess. */
  line-height: 1;
  font-weight: 900;
  letter-spacing: 0.1em;
  /* The tracking adds a trailing gap after the last letter; pulling it back keeps the mark
     optically centred. */
  text-indent: 0.1em;
  line-height: 1;
  color: var(--ink);
  text-align: center;
  white-space: nowrap;
}

.mode-grid {
  --gap: 0.625rem;
  /* The one elastic box on the screen. The title above it and the ticker below are both fixed,
     so every change — a mode added, a corner mark resized — lands here and nothing else moves. */
  flex: 1 1 0%;
  min-height: 0;
  width: 100%;
  max-width: 23rem;
  display: flex;
  flex-direction: column;
  /* Rows start at the top. Adding a mode makes each card a little shorter rather than pushing
     the whole block down toward the ticker. */
  justify-content: flex-start;
  gap: var(--gap);
  padding: 0.25rem 0;
}

/* `flex: 1 1 0` divides .mode-grid's now-guaranteed-definite height evenly between rows; the cap
   is what stops a short menu (one row, in the "more tools" group) from stretching to fill the
   whole slice — the leftover goes to `justify-content: flex-end` above instead. */
.mode-row {
  flex: 1 1 0%;
  min-height: 0;
  max-height: 3.25rem;
  display: flex;
  gap: var(--gap);
}

.mode-card {
  /* Half the row, and capped there so a lone card on the last row doesn't stretch across. */
  flex: 1 1 0;
  /* A third of the row, so a last row holding one or two cards keeps them the same width
     as the full rows above rather than spreading them across. */
  max-width: calc((100% - var(--gap) * 2) / 3);
  min-width: 0;
  min-height: 0;
  /* Overridden rather than changing .select-card or --radius: those are shared with every
     other picker in the app, and only this menu's cards got smaller. */
  border-radius: 0.5rem;
  /* Stronger than the global --shadow. That one is tuned for large cards, where a wide soft
     spread reads as depth; at this size it spreads further than the card itself and vanishes.
     A tighter, darker drop keeps the cards sitting on the board. */
  box-shadow: 0 0.125rem 0.375rem rgba(60, 60, 50, 0.16);
  transition: box-shadow 0.12s, transform 0.1s;
  /* 圖示在左、文字在右。`.select-card` 是直排的（每個挑選畫面共用那一條），這裡要明寫
     成橫排 —— 不寫的話圖示會疊到標題上方，把卡片撐成兩層。 */
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  /* 間距與左右內距都比加圖示之前再收一點。圖示本身就吃掉了標題三成的寬度，不把這兩處讓
     出來的話，Handbook 這種「一個字、斷不開」的標題會直接被卡片的 overflow 切掉半截 ——
     那比小一點的字難看得多，而且中文版完全看不出來，只有英日文會中。 */
  gap: 0.25rem;
  padding: 0.1875rem 0.25rem;
  overflow: hidden;
  cursor: pointer;
  border: none;
  font-family: inherit;
}
/* Never shrinks. .select-card lays its children out in a column, so the moment a second one
   appeared the title gave up its height to make room — it measured zero and the card looked
   like it had lost its name. */
.mode-card-title { flex: none; }

/* 文字自己一欄。min-width: 0 是必要的：沒有它，長標題（Dice Assembly Sim）會把這一欄撐到
   超過卡片，圖示被擠出左緣而不是標題換行。 */
.mode-card-text {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.0625rem;
  min-width: 0;
}

/* Two lines in a card built for one. The inherited 0.625rem gap and the card's own padding
   together left less room than the two lines need, so both are pulled in here rather than
   changing the cards that are still single-line. */
.mode-card.locked {
  /* 直排的是裡面那一欄文字，不是整張卡 —— 卡片本身永遠是「圖示 | 文字」的橫排。 */
  gap: 0.25rem;
  padding-top: 0.0625rem;
  padding-bottom: 0.0625rem;
  /* Not pressable, and not dimmed either: fading the card is what makes a player squint at
     the one thing on this screen that is trying to tell them something. It stays as legible
     as every card beside it; the chip below says what the state is. */
  cursor: default;
}
.mode-card.locked .mode-card-title { line-height: 1.05; }
.mode-card.locked:active { transform: none; }
.mode-card.locked:hover { box-shadow: 0 0.125rem 0.375rem rgba(60, 60, 50, 0.16); }

/* A status chip, not a caption. Dark text on the board's own rule colour — readable from the
   same distance as the title, while clearly being a label about the card rather than part of
   its name. */
.mode-card-soon {
  flex: none;
  padding: 0.0625rem 0.3125rem;
  border-radius: 999px;
  background: var(--line);
  color: var(--ink);
  font-size: 0.5rem;
  font-weight: 800;
  letter-spacing: 0.06em;
  line-height: 1.5;
  white-space: nowrap;
}

.mode-card { text-decoration: none; color: inherit; }
.mode-card:hover { box-shadow: 0 0.1875rem 0.5rem rgba(60, 60, 50, 0.22); }
.mode-card:active { transform: scale(.97); box-shadow: 0 0.0625rem 0.1875rem rgba(60, 60, 50, 0.2); }

.mode-back { flex-shrink: 0; padding-top: 0.875rem; }

/* Full width so the mark lands on the board's right edge — the corner — rather than on the
   right edge of the centred menu. Sized to its own content (`0 0 auto`) rather than a shared
   ratio like its siblings: the mark+bubble's real height doesn't divide evenly into a slice of
   the screen, and giving it a ratio anyway let the artwork overflow its box and bleed into the
   ticker below. Fixed-content size here, with the grid/ticker/credit's ratios absorbing the
   (small, roughly even) difference, is what actually keeps every section's content inside its
   own box. */
.mode-mark-row {
  /* Anchored to the board's bottom-right, above the ticker. `bottom` clears the ticker and the
     credit line beneath it; the marks sit in the empty band between the cards and the ticker,
     which is space the grid was never using. */
  position: absolute;
  /* 跟左上角的頭像切齊（PlayerChip 的 left 也是 0.5rem）。貼著邊的話，同一個畫面上
     會有兩條不一樣的左緣。 */
  left: calc(0.5rem + env(safe-area-inset-left, 0px));
  /* Inset from the edge rather than flush against it — the board's own side padding stops at
     the flow content, and an absolutely positioned strip would otherwise sit tight to the
     screen edge while everything else breathes. */
  right: calc(0.75rem + env(safe-area-inset-right, 0px));
  bottom: 4.25rem;
  display: flex;
  align-items: flex-end;
  /* The gift grows leftward via its own auto margin rather than `space-between`, which would
     shove the Line mark across whenever no gift is waiting. */
  justify-content: flex-end;
  pointer-events: none;
}
/* Only the marks themselves take clicks — the strip spans the board and would otherwise
   swallow taps aimed at the cards behind it. */
.mode-mark-row > * { pointer-events: auto; }

/* Loud on purpose, and animated until it is opened — the reason grants moved out of the
   profile screen is that nobody noticed them there. */
.mode-mail {
  margin-right: auto;
  position: relative;
  display: grid;
  place-items: center;
  width: 2.125rem;
  height: 2.125rem;
  padding: 0;
  border: none;
  border-radius: var(--radius-sm);
  background: rgba(26, 26, 24, 0.08);
  color: #1A1A18;
  cursor: pointer;
}
.mode-mail:active { transform: scale(.96); }
/* 有禮物沒領時才動。公告不跳 —— 會跳的東西多了就沒有東西在跳了。 */
.mode-mail.nudge { animation: mode-gift-pulse 1.8s ease-in-out infinite; }
@media (prefers-reduced-motion: reduce) {
  .mode-mail.nudge { animation: none; }
}
.mode-mail-icon { font-size: 1.0625rem; }
.mode-mail-badge {
  position: absolute;
  top: -0.25rem;
  right: -0.25rem;
  min-width: 1.0625rem;
  padding: 0 0.25rem;
  border-radius: 999px;
  background: #D0401F;
  color: #fff;
  font-size: 0.625rem;
  font-weight: 800;
  line-height: 1.0625rem;
  font-variant-numeric: tabular-nums;
}

.mode-gift {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  padding: 0.375rem 0.625rem;
  border: none;
  border-radius: var(--radius-sm);
  /* Black on a pale board. Everything else down here is light — the Line mark, the cards, the
     ground — so the one thing asking to be tapped is the one thing that inverts. */
  background: #1A1A18;
  color: #FFFFFF;
  font-family: inherit;
  font-size: 0.75rem;
  font-weight: 800;
  cursor: pointer;
  box-shadow: 0 0.125rem 0.5rem rgba(26, 26, 24, .3);
  animation: mode-gift-pulse 1.8s ease-in-out infinite;
}
.mode-gift:active { transform: scale(.96); }
.mode-gift-icon { font-size: 1rem; flex-shrink: 0; }
.mode-gift-label { white-space: nowrap; }

@keyframes mode-gift-pulse {
  0%, 100% { transform: scale(1); }
  50%      { transform: scale(1.05); }
}
@media (prefers-reduced-motion: reduce) {
  .mode-gift { animation: none; }
}

/* Mark and bubble are one target: the whole thing is the invitation, so either half opens it. */
/* The two marks share a column. Back at full size now that the strip is out of flow and the
   height costs the cards nothing. */
.mode-marks {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.4375rem;
}

.mode-mark {
  display: flex;
  flex-direction: column;
  align-items: center;
  /* It is a <button> for the leaderboard and an <a> for Line; neither should look like either. */
  border: none;
  background: none;
  padding: 0;
  font-family: inherit;
  cursor: pointer;
  /* Leaves the tail somewhere to sit without it touching the artwork. */
  gap: 0.3125rem;
  text-decoration: none;
}
.mode-mark:active { transform: scale(.95); }
.mode-mark:focus-visible { outline: 0.125rem solid var(--accent-strong); outline-offset: 0.1875rem; border-radius: var(--radius-sm); }

/* Line's own green rather than the app's lime: the words name Line, and the brand colour is
   what makes it read as that at this size instead of as another small label. */
.mode-mark-bubble {
  position: relative;
  padding: 0.1875rem 0.4375rem;
  border-radius: 0.3125rem;
  background: #06C755;
  color: #fff;
  font-size: 0.5625rem;
  font-weight: 700;
  line-height: 1.4;
  white-space: nowrap;
}

/* The leaderboard is a screen in this app, not an outside service, so it wears the app's own
   ink rather than borrowing a brand's colour.
   No tail either: the Line bubble is speaking for a mark that stands for somewhere else, while
   this one is just the label of the button it sits under — a pointer back at its own artwork
   says nothing. */
.mode-mark-bubble-lb { background: #1F1F1D; }
.mode-mark-bubble-lb::before { content: none; }

/* The tail, pointing back up at the mark it is speaking for. */
.mode-mark-bubble::before {
  content: '';
  position: absolute;
  left: 50%;
  bottom: 100%;
  transform: translateX(-50%);
  border: 0.25rem solid transparent;
  border-top-width: 0;
  border-bottom-color: #06C755;
}

/* Height-led, width from the artwork: the mark is 1800x1536 and pinning the height is what
   keeps it the same visual weight as the type around it. */
.mode-mark img {
  display: block;
  height: 2.75rem;
  width: auto;
}
/* QR 自己帶白底與一點內距：黑色模組直接壓在版面的米色上，掃描器讀邊界會吃力。 */
.mode-mark-qr {
  width: 2.75rem;
  border-radius: 0.25rem;
  background: #fff;
  padding: 0.125rem;
  box-sizing: border-box;
}

/* Fixed height, and the only thing on this screen that is pinned. It used to be flex: 1, so
   anything above it changing size moved it — the ticker is the last line before the credit and
   has no business drifting because a mode was added or a corner mark moved out of flow. */
.mode-ticker {
  flex: none;
  height: 1.5rem;
  display: flex;
  align-items: center;
  overflow: hidden;
  background: #1F1F1D;
  /* Full-bleed: the board has side padding, and a band that stops short of the edges reads as
     a box rather than as a ticker running across the screen.
     要拉出去的不只 .select-board 的 0.625rem —— #app 另外還有一層 safe-area 的
     padding（見 style.css），橫握時那一層在瀏海那side是五十幾 px。只扣 0.625rem 的話
     帶子會在兩邊各短一截，看起來就不是一條橫貫畫面的跑馬燈了。 */
  margin-left: calc(-0.625rem - env(safe-area-inset-left, 0px));
  margin-right: calc(-0.625rem - env(safe-area-inset-right, 0px));
  width: calc(100% + 1.25rem);
}

.mt-track {
  display: flex;
  width: max-content;
  animation: mt-scroll 22s linear infinite;
}

.mt-text {
  /* The gap belongs to the text, not the track — a flex gap would be halved at the seam. */
  padding-right: 3rem;
  font-size: 0.6875rem;
  font-weight: 700;
  color: #fff;
  white-space: nowrap;
}

@keyframes mt-scroll {
  from { transform: translateX(0); }
  to { transform: translateX(var(--shift)); }
}

/* Motion that never stops is the kind people ask to be rid of. Held still and centred, the
   message still reads — it just stops moving. */
@media (prefers-reduced-motion: reduce) {
  .mt-track { animation: none; justify-content: center; width: 100%; }
  .mt-text { padding-right: 0; }
  .mt-text:not(:first-child) { display: none; }
}

/* The global .btn is sized for screens whose controls are the main event. Here it sits under
   a menu of 0.875rem labels, and at 1rem/800 in full ink it read as the heaviest thing on the
   screen — which is what kept looking "too dark" while the fill was already almost white. */
.mode-back .btn {
  padding: 0.4375rem 1.125rem;
  font-size: 0.8125rem;
  font-weight: 700;
  /* Colour comes from .btn.secondary; only the size is this menu's business. */
  box-shadow: 0 0.0625rem 0.25rem rgba(0, 0, 0, 0.18);
}

/* Two lines allowed before it truncates — "Character strength ranking" does not fit on one
   at any size the card can afford, and clipping a mode's name is worse than wrapping it. */
.mode-card-title {
  max-width: 100%;
  font-size: 0.875rem;
  line-height: 1.25;
  text-align: center;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

/* Smaller and tighter than the shared .select-credit (used as-is on other select-board screens)
   — the grid sitting closer to the ticker now leaves this less room, and clipped attribution
   text is worse than small attribution text. */
.mode-select .select-credit {
  /* Natural height, not a share of what's left. It used to grow, which meant it and the grid
     split the slack between them — so the ticker and the credit floated in the middle of the
     screen instead of sitting at the bottom of it. The grid is the only elastic box here. */
  flex: none;
  display: flex;
  flex-direction: column;
  justify-content: center;
  font-size: 0.3125rem;
  line-height: 1.3;
  padding: 0 0.5rem;
}


/* Small, raised, and in the muted ink rather than an accent: it marks the wordmark without
   competing with it. The egg is the roster, not this. */
.mode-beta {
  font-size: 0.3em;
  font-weight: 800;
  letter-spacing: 0.04em;
  margin-left: 0.25rem;
  vertical-align: super;
  color: var(--sub);
}
</style>
