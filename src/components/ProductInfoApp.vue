<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { exportElementAsPng } from '../data/exportImage'
import { typeChipColor } from '../data/constants'
import { CONCAVE_TYPES, CONVEX_TYPES } from '../game/diceParts'
import {
  CATEGORY_ORDER, TYPE_TO_ZH, isReleased, productParts, releaseIsMonthOnly
} from '../data/productParts'
import ChipIcon from './dice/ChipIcon.vue'

const emit = defineEmits(['back'])
const { t } = useI18n()

// 分類順序跟分類本身放在一起（productParts.js）。資料裡出現沒列到的分類時排在最後，
// 不會消失。

/* ── 搜尋晶片 ────────────────────────────────────────────────────────────
   「我缺這一片，哪一盒有？」—— 這一頁本來只能靠一片一片掃過去找，而晶片欄有時候是
   二十幾片。

   條件做成一份清單，而不是「多選幾個單片＋一組雙片」：兩者混在一起的時候，畫面要同時
   表達「選了哪些單片」和「雙片湊到哪一半」，而那兩種狀態長得不一樣，擠在同一排誰都讀
   不懂自己現在選了什麼。清單只有一種東西 —— 一條就是一個條件，右上角的 × 就是拿掉它。

   草稿與生效仍然分開：按下搜尋才套用並關窗。邊加邊篩的話，清單會在加第二個條件之前先
   跳成一個沒人要的結果，而窗還開著根本看不到。
   ──────────────────────────────────────────────────────────────────── */
const ALL_TYPES = [...CONVEX_TYPES, ...CONCAVE_TYPES]

const showSearch = ref(false)
// 草稿：開窗時從生效中的條件複製一份，這樣再打開看到的是「現在篩的是什麼」而不是空的
const conditions = ref([])
// 生效中
const activeConditions = ref([])
// 雙晶片的兩個槽。兩個都選到就自動加進清單並清空 —— 加錯一條，右上角的 × 一下就拿掉。
const dualA = ref(null)
const dualB = ref(null)

// 一條條件的識別字串。單片是 'くさ'，雙片是排序過的 'あく+くさ' —— 跟 productParts 的
// dual key 同一種寫法，比對的時候才對得上。
function condKey(types) {
  return [...types].sort().join('+')
}

// 同一種晶片可以加很多次，加五次就是「這盒要有五片火」。所以清單不去重，而每一條要有
// 自己的 id —— 用 key 當 v-for 的 key 的話，五片火會被 Vue 當成同一個節點。
let condSeq = 0

function countOf(types) {
  const k = condKey(types)
  return conditions.value.filter(c => c.key === k).length
}

function addCondition(types) {
  conditions.value.push({ id: ++condSeq, key: condKey(types), types: [...types] })
}

function removeCondition(id) {
  conditions.value = conditions.value.filter(c => c.id !== id)
}

// 生效中的條件也拿得掉，而且是立刻重篩 —— 那一排就是「現在篩的是什麼」，在那裡按 ×
// 想的是「不要這個條件了」，不是「開窗去改」。
function removeActive(id) {
  activeConditions.value = activeConditions.value.filter(c => c.id !== id)
}

// 雙晶片用兩個獨立的槽，不是在同一排點兩下 —— 「草＋草」是真的印出來的晶片
// （見 productParts 的 RAW 註解），一排單選清單表達不了同一個型別選兩次。
function pickDual(slot, ja) {
  const target = slot === 'a' ? dualA : dualB
  target.value = target.value === ja ? null : ja
  if (dualA.value && dualB.value) {
    addCondition([dualA.value, dualB.value])
    dualA.value = null
    dualB.value = null
  }
}

function openSearch() {
  conditions.value = activeConditions.value.map(c => ({ ...c }))
  dualA.value = null
  dualB.value = null
  showSearch.value = true
}

const filtering = computed(() => activeConditions.value.length > 0)

function runSearch() {
  activeConditions.value = conditions.value.map(c => ({ ...c }))
  showSearch.value = false
}

function clearSearch() {
  conditions.value = []
  activeConditions.value = []
  dualA.value = null
  dualB.value = null
}

// 條件之間是「而且」：選了火單片又選了火／水雙片，要找的是同時有這兩種的那一盒。
// 「或」會把幾乎整份清單都留下來，等於沒篩。
//
// 同一條加了幾次就要有幾片：火加五次，找的是有五片以上火單晶片的盒子。所以比對之前先
// 把相同的條件合併成「這一種要幾片」，而不是一條一條各自檢查「有沒有」—— 後者的話加
// 五次跟加一次會篩出一模一樣的結果，而使用者明明點了五下。
const requiredCounts = computed(() => {
  const m = new Map()
  for (const c of activeConditions.value) {
    const hit = m.get(c.key)
    if (hit) hit.n += 1
    else m.set(c.key, { key: c.key, dual: c.types.length > 1, n: 1 })
  }
  return [...m.values()]
})
const visibleParts = computed(() => {
  if (!filtering.value) return productParts
  return productParts.filter(p => requiredCounts.value.every(r =>
    ((r.dual ? p.dual[r.key] : p.single[r.key]) || 0) >= r.n))
})

const groups = computed(() => {
  const seen = []
  for (const p of visibleParts.value) {
    if (!seen.includes(p.category)) seen.push(p.category)
  }
  return seen
    .sort((a, b) => {
      const ia = CATEGORY_ORDER.indexOf(a)
      const ib = CATEGORY_ORDER.indexOf(b)
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib)
    })
    .map(key => ({ key, items: visibleParts.value.filter(p => p.category === key) }))
})

function entries(counts) {
  return Object.entries(counts || {})
    .filter(([, n]) => n > 0)
    // 多的排前面。一格裡要回答的是「這盒主要補什麼」，而那就是數量最多的那幾個。
    .sort((a, b) => b[1] - a[1])
}

/**
 * 一片一片攤開，不是「一片加一個數字」。
 *
 * 盒子裡裝的就是三片草晶片，那一欄看起來也該是三片 —— 寫成「草 ×3」要讀的人自己把
 * 數字換回畫面，而這一頁存在的理由正是省掉那一步。同一型別的排在一起，所以「這盒
 * 主要補什麼」仍然一眼看得出來。
 */
function pieces(counts, kind) {
  const out = []
  for (const [key, n] of entries(counts)) {
    const types = key.split('+')
    const zh = types.map(ja => TYPE_TO_ZH[ja] || ja).join('／')
    for (let i = 0; i < n; i++) out.push({ key: `${kind}${key}-${i}`, types, zh })
  }
  return out
}

/** 骰蓋。凸在前、凹在後 —— 一顆骰子要一凸一凹，分開看才知道缺的是哪一半。 */
function halves(p) {
  return [...pieces(p.convex, 'cv'), ...pieces(p.concave, 'cc')]
}

/*
 * 進化骰的兩片蓋。跟能量蓋同一欄，但自己一段。
 *
 * 要分段是因為它們不通用：進化蓋鎖不上エネコロ，能量蓋也鎖不上進化骰。接在同一排會被
 * 讀成「這盒多給了兩片蓋」，而那兩片湊不出任何一顆能量骰。晶片那欄是同樣的道理。
 */
function evoHalves(p) {
  return pieces(p.evoDie?.halves, 'ev')
}

/*
 * 晶片分兩段：圓（單屬性）一段、方（雙屬性）另起一段，跟盒子裡分裝的方式一致。
 *
 * 分開是因為這兩種是不同的東西，而排在同一串裡時它們只差「有沒有斜線」——
 * 掃過去的時候要一片一片認，而不是看兩段各有多少。
 *
 * `types` 直接交給 ChipIcon —— 雙屬性是一片斜角分成兩色的晶片，不是兩片。組骰模擬器
 * 已經是這樣畫的，這裡用同一個元件，兩個畫面講的才會是同一種東西。
 */
function singles(p) {
  return pieces(p.single, 's')
}

function duals(p) {
  return pieces(p.dual, 'd')
}

/*
 * 進化骰插在中間四個槽的晶片。只有進化套組有（兩片蓋走 halves()）。
 *
 * 另起一段、而且標了字，是因為它跟上面那些晶片不通用 —— 進化面裝不進エネコロ，エネコロ
 * 的晶片也裝不上進化骰。混在同一排會被讀成「這盒多給了四片晶片」，那是錯的。
 *
 * 空白面分開數，不走 ChipIcon：那個元件是去 image/ICON/ 撈該屬性的圖，而「空白」本來就
 * 沒有圖可撈，硬塞只會得到一個破圖。它在實物上也真的是一面什麼都沒有的白面，所以就畫成
 * 一塊空的格子。
 */
function evoFaces(p) {
  const { 空白: _blank, ...marked } = p.evoDie?.chips || {}
  return pieces(marked, 'e')
}

function evoBlanks(p) {
  return p.evoDie?.chips?.['空白'] || 0
}

function hasEvoDie(p) {
  return !!p.evoDie
}

// 空白面在實物上是一塊白底、斜著畫一道進化色的線。顏色從 constants 取，不在樣式表裡
// 再抄一次 —— 抄第二份的那天，改了其中一邊就會對不起來。
const blankFace = computed(() => {
  const c = typeChipColor('進化')
  return { backgroundImage: `linear-gradient(135deg, transparent 42%, ${c} 42%, ${c} 58%, transparent 58%)` }
})

/*
 * 少到一眼數得完的時候就不分段。
 *
 * 分段是為了讓「單屬性幾片、雙屬性幾片」不必一片片去認，但探險盒一共才四片 —— 那個
 * 問題本來就不存在，分段只是多佔一行，而這一頁是上下比較用的，每一列多一行就少看到
 * 一盒。
 *
 * 門檻取八：晶片欄一排大約放得下五片，八片是「一排放不下、但兩排也還看得完」的那個
 * 區間的上緣。再多就值得分段了。
 */
const ONE_ROW_MAX = 8

function splitRows(p) {
  return singles(p).length + duals(p).length > ONE_ROW_MAX
}

function note(p) {
  if (!isReleased(p)) {
    if (!p.release) return t('productInfo.releaseUnknown')
    return releaseIsMonthOnly(p)
      ? t('productInfo.releaseMonth', { month: p.release })
      : t('productInfo.releaseOn', { date: p.release })
  }
  if (p.status === 'random') return t('productInfo.statusRandom')
  if (p.status === 'unknown') return t('productInfo.statusUnknown')
  return ''
}

/* ── 匯出圖片 ────────────────────────────────────────────────────────────
   截的是標題加整份清單。這一頁沒有任何可切換的狀態 —— 看到什麼就是什麼 —— 所以不像
   招式期望排行那樣要把操作用的按鈕排除掉，只要把底下那排留在框外就好。
   ──────────────────────────────────────────────────────────────────── */
const exportTargetRef = ref(null)
const exporting = ref(false)

async function exportImage() {
  if (!exportTargetRef.value || exporting.value) return
  exporting.value = true
  try {
    await exportElementAsPng(exportTargetRef.value, 'plakoro-products')
  } finally {
    exporting.value = false
  }
}

/* 底下那排是 sticky 的，捲到最後時會蓋住清單的尾巴，所以清單要空出它的高度。
   量出來而不是寫死一個數字：搜尋面板一展開，那個高度就從一排按鈕變成三排晶片，
   而寫死的值只能對其中一種情況。 */
const dockRef = ref(null)
const dockH = ref(48)
let dockObserver = null
watch(dockRef, el => {
  dockObserver?.disconnect()
  dockObserver = null
  if (!el || typeof ResizeObserver === 'undefined') return
  dockObserver = new ResizeObserver(() => { dockH.value = el.offsetHeight })
  dockObserver.observe(el)
  dockH.value = el.offsetHeight
}, { immediate: true })
onBeforeUnmount(() => dockObserver?.disconnect())
</script>

<template>
  <div class="board select-board pi-board">
    <!-- 匯出的範圍：標題加整份清單，底下那排按鈕留在框外。 -->
    <div ref="exportTargetRef" class="pi-sheet" :style="{ paddingBottom: `${dockH + 8}px` }">
      <div class="modal-title pi-title">{{ t('productInfo.title') }}</div>

      <!-- 生效中的條件寫在匯出範圍內。截圖傳給別人時，「這是篩過的清單」必須跟著
           那張圖走 —— 不然收到的人會把它當成全部的商品。 -->
      <div v-if="filtering" class="pi-active">
        <span class="pi-active-label">{{ t('productInfo.searchActive') }}</span>
        <span v-for="c in activeConditions" :key="c.id" class="pi-cond">
          <ChipIcon :types="c.types" :size="1.375" />
          <button
            type="button"
            class="pi-cond-x pi-cond-x-sm"
            :aria-label="t('productInfo.searchRemove')"
            @click="removeActive(c.id)"
          >×</button>
        </span>
      </div>

      <p v-if="!productParts.length" class="pi-empty">{{ t('productInfo.empty') }}</p>
      <p v-else-if="!visibleParts.length" class="pi-empty">{{ t('productInfo.searchEmpty') }}</p>

      <template v-for="g in groups" :key="g.key">
        <h3 class="pi-group">{{ t(`productInfo.category.${g.key}`) }}</h3>

        <!-- 一盒一列，內容物直接攤開 —— 要比較的是「哪一盒補的是我缺的那種」，而那
             個比較只有在兩盒同時看得見的時候才做得成。摺起來的話每比一次就要開關
             兩次。 -->
        <div class="pi-table">
          <div class="pi-row pi-head">
            <span class="pi-c-name">{{ t('productInfo.colName') }}</span>
            <span class="pi-c-halves">{{ t('productInfo.colHalves') }}</span>
            <span class="pi-c-chips">{{ t('productInfo.colChips') }}</span>
          </div>

          <div v-for="p in g.items" :key="p.key" class="pi-row">
            <span class="pi-c-name">
              <span class="pi-name">{{ p.shortName || p.name }}</span>
              <!-- 還沒上市、或還沒清點過的要先講，不然一列空白的內容物看起來就像
                   「這盒什麼都沒有」。 -->
              <span v-if="note(p)" class="pi-note">{{ note(p) }}</span>
            </span>

            <span class="pi-c-halves">
              <span v-if="!halves(p).length && !evoHalves(p).length" class="pi-dash">—</span>
              <span v-if="halves(p).length" class="pi-halves-row">
                <ChipIcon v-for="h in halves(p)" :key="h.key" :types="h.types" :size="1.375" />
              </span>
              <span v-if="evoHalves(p).length" class="pi-halves-row pi-evo">
                <ChipIcon v-for="h in evoHalves(p)" :key="h.key" :types="h.types" :size="1.375" />
              </span>
            </span>

            <span class="pi-c-chips">
              <span v-if="!singles(p).length && !duals(p).length" class="pi-dash">—</span>
              <!-- 雙屬性是一片斜角分成兩色的晶片，不是兩片，所以交給 ChipIcon 畫 ——
                   跟組骰模擬器同一個元件。並排兩個圖示會被讀成「兩片單屬性」。 -->
              <template v-if="splitRows(p)">
                <span v-if="singles(p).length" class="pi-chip-row">
                  <ChipIcon v-for="c in singles(p)" :key="c.key" :types="c.types" :size="1.375" />
                </span>
                <span v-if="duals(p).length" class="pi-chip-row">
                  <ChipIcon v-for="c in duals(p)" :key="c.key" :types="c.types" :size="1.375" />
                </span>
              </template>
              <span v-else class="pi-chip-row">
                <ChipIcon
                  v-for="c in [...singles(p), ...duals(p)]"
                  :key="c.key"
                  :types="c.types"
                  :size="1.375"
                />
              </span>
              <span v-if="hasEvoDie(p)" class="pi-chip-row pi-evo">
                <ChipIcon v-for="c in evoFaces(p)" :key="c.key" :types="c.types" :size="1.375" />
                <span v-for="n in evoBlanks(p)" :key="`b${n}`" class="pi-blank" :style="blankFace" />
              </span>
            </span>
          </div>
        </div>
      </template>
    </div>

    <div ref="dockRef" class="pi-dock">
      <div class="pi-foot">
        <button class="btn secondary" @click="emit('back')">{{ t('common.back') }}</button>
        <button class="btn secondary" :disabled="exporting" @click="exportImage">
          {{ exporting ? t('productInfo.exporting') : t('productInfo.exportImage') }}
        </button>
        <button class="btn secondary" :class="{ on: filtering }" @click="openSearch">
          {{ t('productInfo.searchChip') }}
        </button>
        <!-- 清除坐在搜尋旁邊，不在窗裡：要清掉條件的時候想的是「回到完整清單」，
             那不該先開一次窗才做得到。 -->
        <button v-if="filtering" class="btn secondary" @click="clearSearch">
          {{ t('productInfo.searchClear') }}
        </button>
      </div>
    </div>

    <!-- 搜尋開在 modal，不是貼在畫面下緣的面板：條件清單會長高，而面板愈長，底下被蓋住
         的商品就愈多 —— 一邊挑條件一邊看不到自己在篩什麼。 -->
    <div v-if="showSearch" class="modal-overlay" style="z-index:400;" @click.self="showSearch = false">
      <div class="modal-sheet pi-smodal">
        <div class="pi-shead">
          <span class="modal-title pi-stitle">{{ t('productInfo.searchChip') }}</span>
          <button type="button" class="pi-sx" :aria-label="t('common.close')" @click="showSearch = false">×</button>
        </div>

        <div class="pi-srow">
          <span class="pi-slabel">{{ t('productInfo.part.single') }}</span>
          <span class="pi-schips">
            <button
              v-for="ja in ALL_TYPES"
              :key="`s${ja}`"
              type="button"
              class="pi-pick"
              :class="{ on: countOf([ja]) > 0 }"
              @click="addCondition([ja])"
            ><ChipIcon :types="[ja]" :size="1.25" /><em v-if="countOf([ja]) > 1" class="pi-pick-n">{{ countOf([ja]) }}</em></button>
          </span>
        </div>

        <div class="pi-srow">
          <span class="pi-slabel">{{ t('productInfo.part.dual') }}</span>
          <span class="pi-sdual">
            <span v-for="slot in ['a', 'b']" :key="slot" class="pi-schips">
              <em class="pi-sslot">{{ slot === 'a' ? '1' : '2' }}</em>
              <button
                v-for="ja in ALL_TYPES"
                :key="`${slot}${ja}`"
                type="button"
                class="pi-pick"
                :class="{ on: (slot === 'a' ? dualA : dualB) === ja }"
                :aria-pressed="(slot === 'a' ? dualA : dualB) === ja"
                @click="pickDual(slot, ja)"
              ><ChipIcon :types="[ja]" :size="1.25" /></button>
            </span>
          </span>
        </div>

        <div class="pi-srow pi-slist">
          <span class="pi-slabel">{{ t('productInfo.searchList') }}</span>
          <span v-if="!conditions.length" class="pi-sempty">{{ t('productInfo.searchListEmpty') }}</span>
          <span v-else class="pi-schips">
            <span v-for="c in conditions" :key="c.id" class="pi-cond">
              <ChipIcon :types="c.types" :size="1.75" />
              <button
                type="button"
                class="pi-cond-x"
                :aria-label="t('productInfo.searchRemove')"
                @click="removeCondition(c.id)"
              >×</button>
            </span>
          </span>
        </div>

        <div class="pi-shint">{{ t('productInfo.searchAnd') }}</div>

        <div class="pi-sfoot">
          <button class="btn" @click="runSearch">{{ t('productInfo.searchRun') }}</button>
          <button v-if="conditions.length" class="btn secondary" @click="clearSearch">
            {{ t('productInfo.searchClear') }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* 整塊板自己捲，不是裡面那一欄 —— 匯出要截的是「整份清單」，而一個會捲的容器量到的
   高度只有看得見的那一截。
   底部 padding 清掉，改由懸浮的那排自己帶：sticky 的 `bottom: 0` 貼的是捲動區的
   padding 內緣，留著 .board 原本那一截就會在按鈕底下露出一條還在動的內容。 */
.pi-board { align-items: center; overflow-y: auto; padding-bottom: 0; }
.pi-title { margin: 0.5rem 0 0.375rem; flex-shrink: 0; }


.pi-sheet {
  width: 100%;
  max-width: 34rem;
  /* 下緣留白由 dockH 帶（見 script）—— 懸浮的那排會蓋住最後一列，而它的高度會隨
     搜尋面板開合變動，寫死的數字只能對其中一種狀態。 */
  padding: 0 0.625rem;
  background: var(--bg);
}

/* 生效中的篩選條件。在匯出範圍內，所以截圖會帶著它。 */
.pi-active {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.25rem;
  padding: 0.3125rem 0.5rem;
  margin-bottom: 0.25rem;
  background: rgba(174, 255, 62, 0.14);
  border: 0.0625rem solid var(--line);
  border-radius: var(--radius-sm);
}

.pi-active-label {
  font-size: 0.5625rem;
  font-weight: 800;
  color: var(--sub);
  letter-spacing: 0.0625rem;
}

.pi-group {
  margin: 0.625rem 0 0.1875rem;
  font-size: 0.625rem;
  font-weight: 800;
  color: var(--sub);
  letter-spacing: 0.0625rem;
}

.pi-table {
  background: var(--card);
  border: 0.0625rem solid var(--line);
  border-radius: var(--radius-sm);
  overflow: hidden;
}

/* 名稱與蓋子兩欄固定寬，晶片欄吃掉剩下的 —— 晶片是三欄裡唯一會長到換行的，而名稱
   與蓋子要在上下兩列之間對得齊，不然一整欄讀起來就不像一欄。 */
.pi-row {
  display: grid;
  grid-template-columns: 5rem 5.5rem 1fr;
  /* 沒有間距，欄與欄之間靠分隔線分開 —— 蓋子跟晶片都是一片片的方塊，只隔一段空白
     的話兩欄會讀成同一串。線也讓每一欄的左緣對得齊。 */
  gap: 0;
  /* stretch 而不是 start：分隔線要從一列的上緣拉到下緣，而那要求格子本身就是滿高的。 */
  align-items: stretch;
  padding: 0.3125rem 0.5rem;
  border-top: 0.0625rem solid var(--line);
}

.pi-row:first-child { border-top: 0; }

.pi-head {
  background: rgba(0, 0, 0, 0.03);
  align-items: center;
  font-size: 0.5rem;
  font-weight: 800;
  color: var(--sub);
  position: sticky;
  top: 0;
  z-index: 1;
}

.pi-c-name {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 0.0625rem;
  min-width: 0;
  padding-right: 0.5rem;
}

.pi-c-halves, .pi-c-chips {
  min-width: 0;
  padding: 0 0.5rem;
  border-left: 0.0625rem solid var(--line);
  gap: 0.1875rem;
}

/* 蓋子固定三個一排。一顆骰子是三凸三凹，排成三個一列時上面那列就是凸、下面那列就
   是凹 —— 版面自己把那件事說完了，不必再加標籤。用 grid 而不是讓它自己換行：換行
   的位置會跟著字級與邊距飄，而「三個一排」是這一欄要表達的意思，不是剛好的結果。 */
/* 外層只管把「能量蓋」和「進化骰的蓋」上下疊起來；三欄排版交給裡面那一段。 */
.pi-c-halves {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: center;
}

.pi-halves-row {
  display: grid;
  grid-template-columns: repeat(3, max-content);
  gap: 0.1875rem;
  justify-content: start;
}

/* 單屬性一段、雙屬性一段，各自換行。兩段之間的間距大一點，讓「這是兩種東西」不必
   靠讀圖案上有沒有斜線才看得出來。 */
.pi-c-chips {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 0.375rem;
}

.pi-chip-row {
  display: flex;
  flex-wrap: wrap;
  gap: 0.1875rem;
}

.pi-name {
  font-size: 0.625rem;
  font-weight: 800;
  color: var(--ink);
  line-height: 1.3;
}

.pi-note { font-size: 0.5rem; font-weight: 800; color: #A8571F; }




.pi-evo { align-items: center; gap: 0.1875rem; margin-top: 0.25rem;
  padding-top: 0.25rem; border-top: 0.0625rem dotted var(--line); }
/* 進化骰的空白面。沒有圖示可以撈 —— 實物上就是白底斜一道進化色的線，照著畫。 */
.pi-blank { width: 1.375rem; height: 1.375rem; border-radius: 0.3125rem; flex: none;
  border: 0.0625rem solid rgba(0, 0, 0, 0.18); background-color: #fff; }
.pi-dash { font-size: 0.625rem; color: var(--sub); }


.pi-empty {
  font-size: 0.6875rem;
  font-weight: 700;
  color: var(--sub);
  text-align: center;
  padding: 1.5rem 0.75rem;
}

/* 懸浮在畫面下緣，不是躺在清單的尾巴。這一頁是可以捲很久的 —— 返回要是跟著內容捲
   走，想離開就得先捲到底。
   自己帶底色：底下是會動的內容，半透明的話字會疊在圖示上。 */
.pi-dock {
  position: sticky;
  bottom: 0;
  z-index: 2;
  width: 100%;
  margin-top: auto;
  flex-shrink: 0;
  background: var(--bg);
  border-top: 0.0625rem solid var(--line);
}

.pi-foot {
  width: 100%;
  padding: 0.5rem 0 calc(0.75rem + env(safe-area-inset-bottom, 0px));
  display: flex;
  justify-content: center;
  gap: 0.375rem;
  flex-wrap: wrap;
}

/* 搜尋面板。自己捲：九個型別 ×3 排在窄螢幕上會比半個畫面還高，而底下的搜尋鍵不能
   被擠出視窗外 —— 那是整個面板唯一一定要按得到的東西。 */
/* 搜尋窗。沿用全站的 .modal-overlay / .modal-sheet，只補這一頁自己的寬度與標題列。 */
.pi-smodal { max-width: 34rem; }

.pi-shead { position: relative; display: flex; align-items: center; justify-content: center; }
.pi-stitle { margin-bottom: 0.5rem; }
.pi-sx {
  position: absolute;
  right: 0;
  top: -0.125rem;
  border: none;
  background: none;
  font-size: 1.375rem;
  line-height: 1;
  font-weight: 700;
  color: var(--sub);
  cursor: pointer;
  padding: 0 0.25rem;
}

/* 一條條件：晶片本身，右上角一顆 ×。× 疊在晶片的角上而不是排在旁邊 —— 排旁邊的話
   一條條件會佔掉兩個晶片的寬度，清單長一點就換行換得很碎。 */
.pi-slist { align-items: flex-start; }
/* 篩選條件那排的 × 小一號：那排是給人看「現在篩什麼」的，不是操作面板。 */
.pi-cond-x-sm { width: 0.8125rem; height: 0.8125rem; font-size: 0.5625rem; }
/* 同一種加超過一次才標數字。只加一次的時候，外框已經說完了。 */
.pi-pick-n {
  position: absolute;
  right: -0.125rem;
  top: -0.1875rem;
  min-width: 0.75rem;
  height: 0.75rem;
  padding: 0 0.125rem;
  border-radius: 0.375rem;
  background: #1F1F1D;
  color: #fff;
  font-size: 0.5rem;
  font-style: normal;
  font-weight: 800;
  line-height: 0.75rem;
  text-align: center;
}
.pi-sempty { font-size: 0.6875rem; color: var(--sub); padding: 0.25rem 0; }
.pi-cond { position: relative; display: inline-flex; padding: 0.25rem 0.25rem 0 0; }
.pi-cond-x {
  position: absolute;
  top: -0.0625rem;
  right: -0.0625rem;
  width: 0.9375rem;
  height: 0.9375rem;
  border-radius: 50%;
  border: 0.0625rem solid var(--bg);
  background: #1F1F1D;
  color: #fff;
  font-size: 0.625rem;
  line-height: 1;
  font-weight: 800;
  cursor: pointer;
  padding: 0;
  display: flex;
  align-items: center;
  justify-content: center;
}

/* 左邊是分類、右邊是選項 —— 跟上面那張清單同一種欄位骨架，讀起來才像同一頁。 */
.pi-srow {
  display: grid;
  grid-template-columns: 4.25rem 1fr;
  align-items: center;
  gap: 0.375rem;
  padding: 0.3125rem 0;
  border-top: 0.0625rem solid var(--line);
}

.pi-srow:first-child { border-top: 0; }

.pi-slabel {
  font-size: 0.5625rem;
  font-weight: 800;
  color: var(--sub);
  line-height: 1.3;
}

.pi-schips {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.1875rem;
}

.pi-sdual { display: flex; flex-direction: column; gap: 0.25rem; }

/* 兩個獨立的選擇器要看得出是兩排，所以各自帶一個序號。 */
.pi-sslot {
  width: 0.75rem;
  font-size: 0.5625rem;
  font-weight: 800;
  font-style: normal;
  color: var(--sub);
  flex-shrink: 0;
}

/* 晶片本身就是按鈕。外框是唯一的選取記號 —— 晶片的顏色已經被型別佔用了，再拿顏色
   表示「選中」會跟型別搶同一個管道。 */
.pi-pick {
  position: relative;
  display: block;
  padding: 0.0625rem;
  border: 0.125rem solid transparent;
  border-radius: 0.375rem;
  background: none;
  cursor: pointer;
  line-height: 0;
}

.pi-pick.on { border-color: #AEFF3E; background: rgba(174, 255, 62, 0.2); }
.pi-pick:focus-visible { outline: 0.125rem solid var(--ink); outline-offset: 0.0625rem; }

.pi-shint {
  font-size: 0.5625rem;
  font-weight: 700;
  color: var(--sub);
  line-height: 1.5;
  padding: 0.25rem 0 0;
}

.pi-sfoot {
  display: flex;
  justify-content: center;
  gap: 0.375rem;
  flex-wrap: wrap;
  padding: 0.375rem 0 0.125rem;
}

/* 條件還沒湊齊時，搜尋鍵要看起來按不下去。全站的 .btn 沒有 :disabled 樣式，不自己
   加的話，一顆停用的主要按鈕會跟可按的長得一模一樣 —— 按下去沒反應，而畫面沒說為
   什麼（說明在上面那行 .pi-shint）。 */
.pi-sfoot .btn:disabled {
  opacity: 0.4;
  cursor: default;
  box-shadow: none;
}

.pi-sfoot .btn:disabled:active { transform: none; }

/* 開著的時候按鈕自己要說出來，不然面板關掉之後沒有任何東西記得它存在過。
   .btn.secondary 是 border: none，所以只改 border-color 不會有任何效果 —— 要整條
   border 重新宣告。 */
.pi-foot .btn.on {
  border: 0.125rem solid #AEFF3E;
  padding: calc(0.75rem - 0.125rem) calc(1.25rem - 0.125rem);
}
</style>
