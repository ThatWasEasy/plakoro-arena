<script setup>
import { computed, defineAsyncComponent, nextTick, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { randomDie, faceTypes, FACE_KEYS, CONVEX_TYPES, CONCAVE_TYPES, CHIP_TYPES } from '../../game/diceParts'
import { asset } from '../../data/assetPath'
import MoveOddsView from './MoveOddsView.vue'
import DicePartsPlanView from './DicePartsPlanView.vue'
import ChipIcon from './ChipIcon.vue'
import { pureDie } from '../../game/suggestedDice'
import { loadSavedSets, saveSets } from '../../data/diceBuilderMemory'
import { exportElementAsPng } from '../../data/exportImage'

// Three.js + cannon-es (pulled in by DiceRoll3DCanvas and diceTextures) add roughly 600kB to
// the bundle — code-split so only players who actually open the dice builder and roll pay
// for it, instead of it loading for every player of the actual battle modes.
const DiceRoll3DCanvas = defineAsyncComponent(() => import('./DiceRoll3DCanvas.vue'))

// A character and the build another screen wants examined — see App.vue's modeRequest.
const props = defineProps({
  openOdds: { type: Object, default: null }
})
const emit = defineEmits(['back'])
const { t } = useI18n()

// No fixed count any more — set A always exists, every other set is an opt-in copy of it, and
// there's no longer a hard stop past two. 26 covers any reasonable comparison; the labels are
// just A, B, C... so running past Z would mean something else is wrong long before that.
//
// This is the ALPHABET, not the sets. Anything rendering one label per set reads `setLabels`
// below instead — rendering this directly is what asked "which of twenty-six groups?" when two
// were open.
const SET_LABELS = Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i))

function cloneDie(die) {
  return {
    convexType: die.convexType,
    concaveType: die.concaveType,
    singleSlots: die.singleSlots.map(s => ({ ...s })),
    dualSlots: die.dualSlots.map(s => ({ ...s, types: [...s.types] }))
  }
}

// 目前的遊戲是三顆能量骰，所以新的一組從三顆開始 —— 但數量是可以改的，之後出了用
// 更多顆的玩法，這裡不必跟著改。
const DEFAULT_DICE = 3

// 上限。機率表要窮舉每一顆骰的每一面，六面 ^ 顆數，所以這不是畫面擠不擠的問題，是第
// 七顆開始整張表要算 28 萬種組合、按下去會卡住。
const MAX_DICE = 7

function newDiceSet() {
  return {
    dice: Array.from({ length: DEFAULT_DICE }, () => randomDie()),
    // Whether die 2 onwards are locked to always mirror die 1's setup. One flag per die after
    // the first, so this array is always one shorter than `dice`.
    // Scoped per set — set B's checkboxes mirror set B's own die 1, never set A's.
    sameAsDie1: Array.from({ length: DEFAULT_DICE - 1 }, () => false)
  }
}

function cloneDiceSet(set) {
  return { dice: set.dice.map(cloneDie), sameAsDie1: [...set.sameAsDie1] }
}

// A saved build from last time beats a fresh random one — the player came back to keep
// tweaking, not to start over. `openOdds` below still wins when it's set: that deep link
// carries its own specific build, which is the whole reason it's there.
const sets = ref(loadSavedSets() || [newDiceSet()])

// The labels that actually exist right now. Derived rather than sliced at each call site,
// because every site that sliced it by hand was one that could forget to.
const setLabels = computed(() => SET_LABELS.slice(0, sets.value.length))
const hasCompare = computed(() => sets.value.length > 1)

function syncCheckedDice() {
  sets.value.forEach(set => {
    for (let i = 1; i < set.dice.length; i++) {
      if (set.sameAsDie1[i - 1]) set.dice[i] = cloneDie(set.dice[0])
    }
  })
}

// Keep die 2 / die 3 mirroring die 1 live — any edit to die 1 (picking a new energy on one of
// its faces, or a quick pure-type apply) should immediately propagate to the locked dice.
// Watching only each set's die 1 keeps this from re-triggering itself: the handler writes to
// dice[1] onwards, which aren't part of the watched source.
watch(() => sets.value.map(s => s.dice[0]), syncCheckedDice, { deep: true })

// Every edit (a face repick, toggling compare on/off, adding/clearing set B) persists
// immediately, so there's never a "forgot to save" moment — reloading mid-tweak keeps
// whatever was last on screen.
watch(sets, saveSets, { deep: true })

function onToggleSame(setIndex, dieIndex, checked) {
  const set = sets.value[setIndex]
  set.sameAsDie1[dieIndex - 1] = checked
  if (checked) set.dice[dieIndex] = cloneDie(set.dice[0])
}

// No cap: a player comparing more than two builds at once just gets more rows, same as
// deciding to compare two did.
//
// 複製的是「按下按鈕的那一組」，不是永遠的 A —— 每張卡上都有自己的新增鍵，在 B 上面按
// 卻長出一份 A 的拷貝，那顆按鈕就是在說謊。新的一組接在最後面而不是插在來源後面：A/B/C
// 是位置標籤，插隊會讓畫面上既有的骰組集體換名字，連同別處記著的骰組編號一起對不上。
function addCompareSet(fromIndex = 0) {
  sets.value.push(cloneDiceSet(sets.value[fromIndex] || sets.value[0]))
  // A previous roll didn't cover the new set, so it would render as a short row under a
  // header that now promises one more. Clear it and let the player roll them all together.
  rollResults.value = null
  charaRollResult.value = null
}

// 這一組多一顆骰。新的一顆是複製最後那一顆，不是隨機生一顆 —— 會按這顆按鈕的人正
// 在把一套配置往外加，隨機的話等於每加一顆都要從頭挑六個面。複製的是最後一顆而不
// 是骰1：往下加的時候，手邊最近調好的就是它。
//
// 複製出來的那顆不打勾「與骰1相同」。它現在跟誰一樣是這一刻的事實，勾起來則是從今
// 以後跟著骰1變，兩者不同 —— 真要鏡像，旁邊那個勾選框就是在做這件事。
function addDie(si) {
  const set = sets.value[si]
  if (!set || set.dice.length >= MAX_DICE) return
  set.dice.push(cloneDie(set.dice[set.dice.length - 1]))
  set.sameAsDie1.push(false)
  // 上一次擲骰少一顆，接著渲染會是一列對不上標頭的結果。
  rollResults.value = null
  charaRollResult.value = null
}

// 拿掉其中一顆。最後一顆不能拿掉 —— 沒有骰子的骰組沒有東西可以算。
function removeDie(si, di) {
  const set = sets.value[si]
  if (!set || set.dice.length <= 1) return
  set.dice.splice(di, 1)
  // 刪掉的是骰1的話，後面那些「與骰1相同」指的已經是另一顆骰了。與其默默把它們改寫
  // 成新骰1的拷貝，不如把勾選全部放掉 —— 玩家留在畫面上的骰面不該因為刪了別的一顆
  // 而跟著變。
  if (di === 0) set.sameAsDie1 = set.dice.slice(1).map(() => false)
  else set.sameAsDie1.splice(di - 1, 1)
  // 還指著這一顆的狀態要跟著收掉或往前挪。
  const es = editingSlot.value
  if (es && es.setIndex === si) {
    if (es.dieIndex === di) editingSlot.value = null
    else if (es.dieIndex > di) editingSlot.value = { ...es, dieIndex: es.dieIndex - 1 }
  }
  rollResults.value = null
  charaRollResult.value = null
  closeQuickApply()
}

// Removes one specific set by index rather than always trimming back to set A — each card
// owns its own ✕ now, so which one goes is whichever card it's clicked on. 只剩一組的時候
// 不能刪：畫面上永遠要有一組可以編輯的骰。
function removeSet(index) {
  if (sets.value.length <= 1) return
  sets.value.splice(index, 1)
  // Drop or reindex any state still pointing at a set index, now that one's gone.
  if (editingSlot.value) {
    if (editingSlot.value.setIndex === index) editingSlot.value = null
    else if (editingSlot.value.setIndex > index) editingSlot.value = { ...editingSlot.value, setIndex: editingSlot.value.setIndex - 1 }
  }
  if (rollResults.value) rollResults.value = rollResults.value.filter((_, i) => i !== index)
  closeQuickApply()
  // A filter or grouping can be pinned to a type only set B carried. Its icon disappears
  // from the control row with set B, which would leave an invisible filter silently
  // emptying the table, so anything no longer present gets dropped.
  const stillPresent = diceHaveTypes.value
  probFilterTypes.value = probFilterTypes.value.filter(ty => stillPresent.includes(ty))
  if (groupByType.value && groupByType.value !== GROUP_TOTAL && !stillPresent.includes(groupByType.value)) {
    groupByType.value = null
    expandedGroupCounts.clear()
  }
}

// Row labels for the 6 faces, in FACE_KEYS order. The two round sockets share one label, as
// do the two square ones, so the label can't just be derived from the key.
const FACE_LABEL_KEYS = {
  convex: 'convex', concave: 'concave',
  single1: 'single', single2: 'single',
  dual1: 'dual', dual2: 'dual'
}
const FACE_ROWS = FACE_KEYS.map(key => ({ key, labelKey: FACE_LABEL_KEYS[key] }))

// The face-cell size, in rem. ChipIcon derives everything inside a chip from the size it's
// given, so this is the only measurement the grid has to decide.
const CELL = 2.5

// --- energy picker popup ---
// convex/concave faces are fixed to their own type pool (5-way / 4-way single pick).
// Round sockets hold one single-energy chip (any of the 9 types); square sockets hold one
// dual-energy chip, so picking there means choosing 2 distinct types (diagonal split).
function slotMeta(faceKey) {
  if (faceKey === 'convex') return { kind: 'convex', options: CONVEX_TYPES }
  if (faceKey === 'concave') return { kind: 'concave', options: CONCAVE_TYPES }
  if (faceKey === 'single1') return { kind: 'single', options: CHIP_TYPES, slotIndex: 0 }
  if (faceKey === 'single2') return { kind: 'single', options: CHIP_TYPES, slotIndex: 1 }
  if (faceKey === 'dual1') return { kind: 'dual', options: CHIP_TYPES, slotIndex: 0 }
  if (faceKey === 'dual2') return { kind: 'dual', options: CHIP_TYPES, slotIndex: 1 }
  return null
}

const editingSlot = ref(null) // { setIndex, dieIndex, faceKey } | null
const currentMeta = computed(() => editingSlot.value ? slotMeta(editingSlot.value.faceKey) : null)
const editingDie = computed(() => {
  const es = editingSlot.value
  return es ? sets.value[es.setIndex].dice[es.dieIndex] : null
})

function openPicker(setIndex, dieIndex, faceKey) {
  editingSlot.value = { setIndex, dieIndex, faceKey }
}

function closePicker() {
  editingSlot.value = null
}

function isTypeSelected(type) {
  const meta = currentMeta.value
  const die = editingDie.value
  if (!meta || !die) return false
  if (meta.kind === 'convex') return die.convexType === type
  if (meta.kind === 'concave') return die.concaveType === type
  if (meta.kind === 'single') return die.singleSlots[meta.slotIndex].type === type
  return false
}

// A dual-energy chip's 2 types are picked independently, one row of type icons per slot
// half — the two halves can be the same type.
const currentDualTypes = computed(() => {
  const meta = currentMeta.value
  const die = editingDie.value
  if (!die || !meta || meta.kind !== 'dual') return [null, null]
  return die.dualSlots[meta.slotIndex].types
})

function setDualType(idx, type) {
  const meta = currentMeta.value
  const die = editingDie.value
  if (!die || !meta || meta.kind !== 'dual') return
  die.dualSlots[meta.slotIndex].types[idx] = type
}

const pickerTitleKey = computed(() => {
  const kind = currentMeta.value ? currentMeta.value.kind : null
  if (kind === 'convex') return 'diceBuilder.picker.convexTitle'
  if (kind === 'concave') return 'diceBuilder.picker.concaveTitle'
  if (kind === 'single') return 'diceBuilder.picker.singleTitle'
  if (kind === 'dual') return 'diceBuilder.picker.dualTitle'
  return ''
})

function pickType(type) {
  const meta = currentMeta.value
  const die = editingDie.value
  if (!die || !meta) return

  if (meta.kind === 'convex') {
    die.convexType = type
  } else if (meta.kind === 'concave') {
    die.concaveType = type
  } else if (meta.kind === 'single') {
    die.singleSlots[meta.slotIndex] = { kind: 'single', type }
  }
  closePicker()
}

// --- quick pure-type apply ---
// Sets a die's round and square sockets to one type in one go, plus the fixed face that type
// belongs to (a convex-pool type can never sit on the concave face, or the other way round).
//
// That leaves the other fixed face still holding whatever it held, which is why there is a
// second step: picking 火 fills both sockets and the convex face, and the concave face can
// then be pinned to one of 悪/闘/超/飛 so the die is single-purpose in both halves. Skipping
// that step leaves the face untouched, which is what this used to do unconditionally.
//
// `target` is null when the whole build is the subject (which set is asked at the end), or
// {setIndex, dieIndex} when one die's own button opened it.
// `step` walks 'main' -> 'opposite' -> 'set', skipping any step with only one answer.
const quickApply = ref(null)

function openQuickApply(target = null) {
  quickApply.value = { target, step: 'main', mainType: null, oppositeType: null }
}

function closeQuickApply() {
  quickApply.value = null
}

// The second step always draws from the pool the first pick didn't come from.
const quickApplyOppositeIsConcave = computed(() =>
  !!quickApply.value && !!quickApply.value.mainType && CONVEX_TYPES.includes(quickApply.value.mainType)
)
const quickApplyOppositeOptions = computed(() =>
  quickApplyOppositeIsConcave.value ? CONCAVE_TYPES : CONVEX_TYPES
)

function applyPureType(die, mainType, oppositeType) {
  if (CONVEX_TYPES.includes(mainType)) {
    die.convexType = mainType
    if (oppositeType) die.concaveType = oppositeType
  } else {
    die.concaveType = mainType
    if (oppositeType) die.convexType = oppositeType
  }
  die.singleSlots[0].type = mainType
  die.singleSlots[1].type = mainType
  die.dualSlots[0].types = [mainType, mainType]
  die.dualSlots[1].types = [mainType, mainType]
}

function commitQuickApply(setIndexes) {
  const qa = quickApply.value
  if (!qa || qa.mainType === null) return
  const dieIndex = qa.target ? qa.target.dieIndex : null
  setIndexes.forEach(si => {
    const set = sets.value[si]
    const indexes = dieIndex === null ? set.dice.map((_, di) => di) : [dieIndex]
    indexes.forEach(di => {
      // Aiming at one locked die is a statement that it should differ from die 1, so the
      // lock comes off — otherwise the next edit to die 1 would quietly undo this.
      if (dieIndex !== null && di > 0 && set.sameAsDie1[di - 1]) set.sameAsDie1[di - 1] = false
      applyPureType(set.dice[di], qa.mainType, qa.oppositeType)
    })
  })
  closeQuickApply()
}

function pickQuickApplyMain(type) {
  quickApply.value.mainType = type
  quickApply.value.step = 'opposite'
}

// `type` is null when the player opts to leave the opposite face as it is.
function pickQuickApplyOpposite(type) {
  const qa = quickApply.value
  qa.oppositeType = type
  if (qa.target) {
    commitQuickApply([qa.target.setIndex])
    return
  }
  if (!hasCompare.value) {
    commitQuickApply([0])
    return
  }
  qa.step = 'set'
}

// --- roll simulation ---
// A physics-backed 3D tray (Three.js + cannon-es, see useDiceRoll3D.js) actually decides the
// outcome now — the dice are really tossed and land on a face — rather than a plain
// Math.random() pick. It's its own full page (rather than a strip under the dice builder)
// so the tray gets real space, with the roll results listed beside it.
const ALL_FACE_KEYS = FACE_KEYS
const rollResults = ref(null) // [[{ faceKey, types }, x3], ...] — one entry per set | null
const showDiceRoll3D = ref(false)
const isRolling = ref(false)
const diceCanvasRef = ref(null)
// Bumped every time the tray is (re)opened and bound as DiceRoll3DCanvas's :key, forcing Vue
// to fully destroy and recreate the component (and its Three.js/cannon-es scene) instead of
// potentially reusing anything from a previous visit.
const diceCanvasKey = ref(0)

// The character die (キャラコロ) is a separate, fixed 6-face die — not part of the energy
// dice being assembled above — using the up/down/left/right/upright/reversed orientation
// icons that character-die move effects already reference elsewhere in the app. It's rolled
// once and shared: it belongs to neither set, so comparing two of them would be meaningless.
const charaRollResult = ref(null)

// DiceRoll3DCanvas is an async component (see the import above), so nextTick() alone isn't
// enough to guarantee diceCanvasRef is populated yet — nextTick only waits for the *sync*
// DOM patch, not for the chunk to finish downloading and the component to actually mount.
function waitForCanvas() {
  if (diceCanvasRef.value) return Promise.resolve()
  return new Promise(resolve => {
    const stop = watch(diceCanvasRef, value => {
      if (value) {
        stop()
        resolve()
      }
    })
  })
}

function openDiceRoll3D() {
  // Force a brand new DiceRoll3DCanvas instance (and Three.js/cannon-es scene) every time this
  // page is opened, rather than risk Vue reusing anything from a previous visit — this is what
  // was causing the dice to "disappear" after closing and reopening the tray.
  diceCanvasKey.value += 1
  diceCanvasRef.value = null
  rollResults.value = null
  charaRollResult.value = null
  showDiceRoll3D.value = true
  rollDice()
}

// A plain Math.random() pick, skipping the physics tray entirely — for when the player just
// wants the outcome without waiting for the toss animation.
const CHARA_DIE_FACES = ['上', '下', '左', '右', '立', '逆']

function quickRoll() {
  rollResults.value = sets.value.map(set => set.dice.map(die => {
    const faceKey = ALL_FACE_KEYS[Math.floor(Math.random() * ALL_FACE_KEYS.length)]
    return { faceKey, types: faceTypes(die, faceKey) }
  }))
  charaRollResult.value = CHARA_DIE_FACES[Math.floor(Math.random() * CHARA_DIE_FACES.length)]
}

// Builds face textures for the current dice config and drops them into the tray. The drop is
// itself a roll — the dice fall, tumble and settle, and setDice() resolves with the faces they
// land on — so opening the tray produces a result without the player doing anything.
async function rollDice() {
  if (isRolling.value) return
  isRolling.value = true
  rollResults.value = null
  charaRollResult.value = null
  try {
    const [{ buildEnergyDieFaces, buildCharaDieFaces }] = await Promise.all([
      import('../../game/diceTextures'),
      waitForCanvas()
    ])

    // Flatten every set's dice plus the shared character die into one ordered list of face
    // textures — onDiceRolled() slices the eventual result back apart by this same order.
    const energyDice = sets.value.flatMap(set => set.dice)
    const [energyFaces, charaFaces] = await Promise.all([
      Promise.all(energyDice.map(buildEnergyDieFaces)),
      buildCharaDieFaces()
    ])
    placedFaces = [...energyFaces, charaFaces]
    await diceCanvasRef.value.setDice(placedFaces)
  } finally {
    isRolling.value = false
  }
}

// The face textures currently in the tray, kept so a button throw can re-drop the same dice
// without rebuilding all 6 faces per die again (clearDice disposes the old GPU textures, and a
// fresh CanvasTexture can be built from the same canvas).
let placedFaces = null

// Button equivalent of the press-and-shake gesture, for players who'd rather press than flick
// (and for pointer devices where a flick is awkward). It re-drops the dice exactly the way
// opening the tray does — falling in from above the table and tumbling to a stop — rather than
// flinging the dice sideways, which read as a different, harsher toss.
async function throwDice() {
  if (isRolling.value || !diceCanvasRef.value) return
  // No textures built yet (the tray was opened but the first drop hasn't finished): fall back
  // to the full path, which builds them and drops them.
  if (!placedFaces) return rollDice()
  isRolling.value = true
  // Clear last throw's numbers up front — leaving them on screen during the toss reads as if
  // the new result were already in.
  rollResults.value = null
  charaRollResult.value = null
  try {
    await diceCanvasRef.value.setDice(placedFaces)
  } finally {
    isRolling.value = false
  }
}

// DiceRoll3DCanvas emits this once the physics settles after a throw, with the logical face
// name that landed up on each die in the same order rollDice() handed it faces in.
function onDiceRolled(results) {
  let i = 0
  rollResults.value = sets.value.map(set => set.dice.map(die => {
    const faceKey = results[i++]
    return { faceKey, types: faceTypes(die, faceKey) }
  }))
  charaRollResult.value = results[i]
}

// --- probability table ---
// A set's dice are rolled together — 6 faces each, so a three-die set has 6^3 = 216 equally
// likely face combinations, and a set with more dice has correspondingly more. Rather than
// listing every permutation, each one collapses to the multiset of energy types it grants
// (regardless of which die contributed which face or what order), and those outcomes get
// grouped/tallied by that resulting type set.
const showProbTable = ref(false)
const showMoveOdds = ref(false)
const showPartsPlan = ref(false)

// Opened from the tier list: set A becomes the very dice that ranking assumed — as many of
// them as it assumed, which is more than three for an evolved character, and not always one
// die repeated — and the
// odds view opens straight onto that character. Rebuilding the dice is the point — the figure
// the player tapped was computed on this build, and landing them on whatever dice happened to
// be left in the builder would show them a different number for the move they came to read.
if (props.openOdds) {
  const die = pureDie(props.openOdds.mainType, props.openOdds.secondaryType)
  const set = sets.value[0]
  const assumed = Array.isArray(props.openOdds.dice) && props.openOdds.dice.length > 0
    ? props.openOdds.dice
    : Array.from({ length: props.openOdds.diceCount || 3 }, () => die)
  set.dice = assumed.slice(0, MAX_DICE).map(cloneDie)
  // Where a die matches the first, the mirror lock says so rather than leaving dice that
  // merely happen to match until the player edits one. A die the ranking chose to differ —
  // the one かくとう die among カメックス's water — has to stay unlocked, or the first edit
  // to die 1 would overwrite it.
  const firstKey = JSON.stringify(set.dice[0])
  set.sameAsDie1 = set.dice.slice(1).map(other => JSON.stringify(other) === firstKey)
  showMoveOdds.value = true
}


// 窮舉每一顆骰的每一面。原本是三層迴圈寫死三顆，改成遞迴 —— 顆數現在是玩家可以改
// 的，而「這一組有幾顆」不該是程式碼裡的巢狀深度。
function combosForDice(dice) {
  const byKey = new Map()
  if (dice.length === 0) return byKey

  // 一顆一顆併進去，狀態是「每種能量各幾個」的計數向量 —— 不是「第幾顆丟到第幾面」
  // 的路徑。兩條擲法只要集齊的能量一樣，在這裡就是同一個狀態，當場合併而不是各自走
  // 到底再去歸類。
  //
  // 差別在成本跟著什麼走。窮舉是 6^n 條路徑，跟玩家配了什麼無關：七顆全純草只有 36
  // 種結果，照樣要走完 279,936 條。這一版的成本跟相異結果數成正比，而玩家配骰是有
  // 目的的 —— 常見的配置本來就只會長出幾十到幾百種結果。
  let states = new Map([['', { counts: new Array(CHIP_TYPES.length).fill(0), ways: 1 }]])
  for (const die of dice) {
    // 每顆只查一次面，而不是在每條路徑上重查。
    const faces = ALL_FACE_KEYS.map(faceKey => faceTypes(die, faceKey).map(ty => CHIP_TYPES.indexOf(ty)))
    const next = new Map()
    for (const { counts, ways } of states.values()) {
      for (const face of faces) {
        const merged = counts.slice()
        for (const i of face) merged[i] += 1
        const key = merged.join(',')
        const hit = next.get(key)
        if (hit) hit.ways += ways
        else next.set(key, { counts: merged, ways })
      }
    }
    states = next
  }

  // 攤回型別陣列。照 CHIP_TYPES 的順序展開，等同於原本那次 sortByChipOrder，所以
  // 外面拿到的 key 與排列順序跟舊版逐字相同。
  states.forEach(({ counts, ways }) => {
    const types = []
    counts.forEach((n, i) => { for (let k = 0; k < n; k++) types.push(CHIP_TYPES[i]) })
    byKey.set(types.join(','), { types, count: ways })
  })
  return byKey
}

// One row per energy combination that ANY set can produce, carrying that combination's count
// for every set (0 for a set that can't roll it at all) so the two are directly comparable
// on the same line. Ordered by set A's probability, falling back to set B's to break ties —
// so combinations unique to B collect at the bottom instead of being scattered.
const probCombos = computed(() => {
  const maps = sets.value.map(set => combosForDice(set.dice))
  const keys = new Set()
  maps.forEach(map => map.forEach((_, key) => keys.add(key)))
  const rows = [...keys].map(key => {
    const hit = maps.map(map => map.get(key))
    return {
      key,
      types: hit.find(Boolean).types,
      counts: hit.map(entry => (entry ? entry.count : 0))
    }
  })
  return rows.sort((a, b) => (b.counts[0] - a.counts[0]) || ((b.counts[1] || 0) - (a.counts[1] || 0)))
})

// "Only show" filter: multi-select among the energy types actually present on the dice right
// now (not the full 9), narrowing the list to combos that contain every selected type. With
// two sets the pool is their union, so a type only set B carries is still filterable.
const diceHaveTypes = computed(() => {
  const present = new Set()
  sets.value.forEach(set => {
    set.dice.forEach(die => {
      ALL_FACE_KEYS.forEach(faceKey => faceTypes(die, faceKey).forEach(ty => present.add(ty)))
    })
  })
  return CHIP_TYPES.filter(ty => present.has(ty))
})

const probFilterTypes = ref([])

function toggleProbFilter(type) {
  const idx = probFilterTypes.value.indexOf(type)
  if (idx >= 0) probFilterTypes.value.splice(idx, 1)
  else probFilterTypes.value.push(type)
}

const filteredProbCombos = computed(() => {
  if (probFilterTypes.value.length === 0) return probCombos.value
  return probCombos.value.filter(combo => combo.types.every(ty => probFilterTypes.value.includes(ty)))
})

// "Group by count" — pick one energy type and combos are bucketed by how many of that type
// they contain (e.g. "3 fire" covers both fire/fire/fire/water and fire/fire/fire/water/water),
// each bucket showing its combined probability, sorted by that count descending; within a
// bucket the individual combos that make it up are still listed with their own probability.
// Each bucket also carries a cumulative "at least n" figure, which is usually the number that
// actually matters: a move costing 3 fire is payable by any roll of 3 fire or more, not only
// by exactly 3.
// 「依總能量分組」用的哨符，放在型別那一排的最前面。不是能量型別，所以不能是 CHIP_TYPES
// 裡的任何一個字串 —— 用一個加了底線的名字，跟九個型別撞不到。
//
// 這一組問的是另一個問題：型別分組回答「我這一擲能湊到幾片火」，總能量分組回答「我這
// 一擲總共有幾點能量」。後者是配完骰之後第一個想知道的數字，因為它跟任何一張招式的
// 「總費用」直接對得上，不必先決定要看哪一種顏色。
const GROUP_TOTAL = '__total__'

const groupByType = ref(null)
// Which bucket counts (the "n" of "n fire") are currently expanded to show their individual
// combos — collapsed by default so the grouped view starts as just the summary rows.
const expandedGroupCounts = reactive(new Set())

function toggleGroupBy(type) {
  groupByType.value = groupByType.value === type ? null : type
  expandedGroupCounts.clear()
}

function toggleGroupExpanded(n) {
  if (expandedGroupCounts.has(n)) expandedGroupCounts.delete(n)
  else expandedGroupCounts.add(n)
}

const groupedProbCombos = computed(() => {
  if (!groupByType.value) return null
  const groups = new Map() // count of groupByType in combo -> { n, totals: [perSet], combos }
  filteredProbCombos.value.forEach(combo => {
    const n = groupByType.value === GROUP_TOTAL
      ? combo.types.length
      : combo.types.filter(ty => ty === groupByType.value).length
    if (!groups.has(n)) groups.set(n, { n, totals: sets.value.map(() => 0), combos: [] })
    const g = groups.get(n)
    combo.counts.forEach((count, i) => { g.totals[i] += count })
    g.combos.push(combo)
  })
  groups.forEach(g => g.combos.sort((a, b) => b.counts[0] - a.counts[0]))
  const list = [...groups.values()].sort((a, b) => b.n - a.n)
  // "At least n" = every bucket from n upwards. The list is already sorted by n descending,
  // so one running total down the list gives each bucket its own cumulative figure.
  const running = sets.value.map(() => 0)
  list.forEach(g => {
    g.totals.forEach((total, i) => { running[i] += total })
    g.cumulative = [...running]
  })
  return list
})

// 分母是「這一組」的總擲法。兩組骰子數不同的時候它們不一樣大，所以要指名是哪一組
// —— 用同一個分母去除，比較出來的百分比會是錯的。
function totalRolls(si) {
  const set = sets.value[si]
  return set ? ALL_FACE_KEYS.length ** set.dice.length : 0
}

// 小數位數不是固定的。骰子愈多，分母愈大（六面的顆數次方），而一位小數的下限是
// 0.05% —— 五顆骰的 1/7776 是 0.0129%，會被四捨五入成 0.0%，跟「這個組合根本擲不
// 出來」顯示成一模一樣。對組骰的人來說那是兩件完全不同的事：一個是要賭，一個是沒
// 得賭。
//
// 所以只要次數不是 0，就一直加位數直到看得見第一個有效數字為止。真正的 0 才顯示
// 0.0，而且它本來就是用灰色標出來的。
function pct(count, si) {
  const total = totalRolls(si)
  if (!total || count === 0) return '0.0'
  const p = count / total * 100
  if (p >= 0.1) return p.toFixed(1)
  let digits = 2
  while (digits < 8 && Number(p.toFixed(digits)) === 0) digits += 1
  return p.toFixed(digits)
}

// 一個分組桶有兩個都要看的數字：剛好 n 個的機率，以及 n 個以上的機率。後者通常才是
// 真正要的 —— 一招要三個火，擲出四個火一樣付得起。
//
// 原本兩者共用一欄、靠一顆鍵切換，因為並排會讓每一列變寬一倍。但那顆鍵等於要人記住
// 「現在看的是哪一種」，而這兩個數字的意義是要互相對照的：恰好四個很罕見、四個以上
// 卻未必，分開看就讀不出這件事。所以改成上下兩行並存，欄寬跟著放寬。

// The percentage is what a player actually reads; the raw "n/216" tally is opt-in detail. With
// it off the figure is just the percentage, so the parenthesis only belongs there when the
// tally precedes it.
const showCounts = ref(false)

function pctText(count, si) {
  return showCounts.value ? `（${pct(count, si)}%）` : `${pct(count, si)}%`
}

// Narrower when only the percentage is on screen, so the column doesn't sit in dead space.
const figureColWidth = computed(() => {
  if (!hasCompare.value) return 'auto'
  // 分組時每一格是上下兩行，第二行多了「≥n」這個前綴，所以要比單行時寬一截。
  if (showCounts.value) return groupByType.value ? '9.5rem' : '7.5rem'
  return groupByType.value ? '5.75rem' : '4.5rem'
})

function openProbTable() {
  showProbTable.value = true
  probFilterTypes.value = []
  groupByType.value = null
  expandedGroupCounts.clear()
}

// Snapshots the dice grid (every set, every face) as a PNG, so a build can be shared as a
// picture instead of asking the other person to recreate it face by face from a description.
const diceGridRef = ref(null)
const exportingDiceImage = ref(false)

async function exportDiceImage() {
  if (!diceGridRef.value || exportingDiceImage.value) return
  exportingDiceImage.value = true
  try {
    await exportElementAsPng(diceGridRef.value, 'plakoro-dice-build')
  } finally {
    exportingDiceImage.value = false
  }
}

// 機率表要能帶走 —— 這張表是拿去跟人討論「這組骰到底行不行」的東西，而討論通常不在
// 這個畫面前面發生。
//
// 匯出的是表格本身，不是整個畫面：上面那排篩選鍵與勾選框是用來操作的，不是結論的
// 一部分。截出來的是整張表而不只是看得到的那一截 —— 捲動的是外層的 board，這個元
// 素自己是完整攤開的。
const probTableRef = ref(null)
const exportingProbImage = ref(false)

async function exportProbImage() {
  if (!probTableRef.value || exportingProbImage.value) return
  exportingProbImage.value = true
  try {
    await exportElementAsPng(probTableRef.value, 'plakoro-dice-odds')
  } finally {
    exportingProbImage.value = false
  }
}
</script>

<template>
  <MoveOddsView
    v-if="showMoveOdds"
    :sets="sets"
    :set-labels="setLabels"
    :initial-character-id="openOdds ? openOdds.characterId : null"
    @back="showMoveOdds = false"
  />

  <DicePartsPlanView v-else-if="showPartsPlan" :sets="sets" :set-labels="setLabels" @back="showPartsPlan = false" />

  <div v-else-if="showDiceRoll3D" class="board select-board" style="display:flex; flex-direction:column; align-items:center; min-height:0;">
    <div class="modal-title" style="margin:0.5rem 0 0.25rem; flex-shrink:0;">{{ t('diceBuilder.rollButton') }}</div>

    <div style="flex:1; min-height:0; width:100%; max-width:56rem; display:flex; gap:0.75rem; padding:0 0.625rem;">
      <div style="flex:1.6; min-width:0; border-radius:0.75rem; overflow:hidden; background:linear-gradient(180deg,#EDEBE3,#F6F5F0);">
        <DiceRoll3DCanvas :key="diceCanvasKey" ref="diceCanvasRef" @rolled="onDiceRolled" />
      </div>

      <div style="flex:1; min-width:0; overflow-y:auto; display:flex; flex-direction:column; gap:0.875rem; padding:0.125rem;">
        <div v-if="!rollResults" style="font-size:0.8125rem; color:var(--sub); text-align:center; padding-top:1rem;">{{ t('diceBuilder.rollingHint') }}</div>
        <template v-else>
          <div v-for="(setResult, si) in rollResults" :key="si" style="display:flex; flex-direction:column; gap:0.5rem;">
            <div v-if="hasCompare" style="font-size:0.8125rem; font-weight:800; color:var(--ink);">{{ t('diceBuilder.set', { label: SET_LABELS[si] }) }}</div>
            <div v-for="(res, ri) in setResult" :key="ri" style="display:flex; align-items:center; gap:0.5rem;">
              <ChipIcon :types="res.types" :size="2.25" />
              <span style="font-size:0.8125rem; font-weight:800; color:var(--sub);">{{ t('diceBuilder.die', { n: ri + 1 }) }}</span>
            </div>
            <div v-if="si === 0" style="display:flex; align-items:center; gap:0.5rem;">
              <div style="width:2.25rem; height:2.25rem; border-radius:0.5rem; overflow:hidden; background:#fff; border:0.125rem solid var(--line); flex-shrink:0;">
                <img :src="asset(`image/ICON/${charaRollResult}.png`)" class="img-icon" :alt="charaRollResult">
              </div>
              <span style="font-size:0.8125rem; font-weight:800; color:var(--sub);">{{ t('diceBuilder.charaDie') }}</span>
            </div>
          </div>
        </template>
      </div>
    </div>

    <div style="display:flex; gap:0.625rem; justify-content:center; padding:0.875rem 0 0.25rem; flex-shrink:0;">
      <button class="btn" :disabled="isRolling" :style="isRolling ? 'opacity:.45;' : ''" @click="throwDice">{{ t('diceBuilder.throwButton') }}</button>
      <button class="btn secondary" :disabled="isRolling" :style="isRolling ? 'opacity:.45;' : ''" @click="quickRoll">{{ t('diceBuilder.quickRollButton') }}</button>
      <button class="btn secondary" @click="showDiceRoll3D = false">{{ t('common.back') }}</button>
    </div>
  </div>

  <div v-else-if="showProbTable" class="board select-board" style="overflow-y:auto; align-items:center;">
    <div class="modal-title" style="margin:0.5rem 0 0.25rem;">{{ t('diceBuilder.probTitle') }}</div>
    <div class="center-hint" style="padding-bottom:0.375rem;">{{ t('diceBuilder.probHint') }}</div>

    <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:1rem; flex-wrap:wrap; width:100%; max-width:40rem; padding:0 0.625rem 0.625rem;">
      <div style="display:flex; align-items:center; gap:0.375rem; flex-wrap:wrap;">
        <span style="font-size:0.75rem; font-weight:800; color:var(--sub); flex-shrink:0;">{{ t('diceBuilder.probFilterLabel') }}</span>
        <div
          v-for="ty in diceHaveTypes"
          :key="ty"
          @click="toggleProbFilter(ty)"
          :style="{
            width: '1.75rem', height: '1.75rem', borderRadius: '0.375rem', overflow: 'hidden',
            background: '#fff', cursor: 'pointer',
            border: probFilterTypes.includes(ty) ? '0.1875rem solid #AEFF3E' : '0.125rem solid var(--line)'
          }"
        >
          <img :src="asset(`image/ICON/${ty}.png`)" class="img-icon" :alt="ty">
        </div>
      </div>

      <div style="display:flex; align-items:center; gap:0.375rem; flex-wrap:wrap; justify-content:flex-end;">
        <span style="font-size:0.75rem; font-weight:800; color:var(--sub); flex-shrink:0;">{{ t('diceBuilder.probGroupLabel') }}</span>
        <!-- 總能量排在九個型別之前：它是配完骰之後最先要看的那一個，而且它不是型別，
             混在圖示中間會讓人以為自己漏看了一張晶片。 -->
        <div
          @click="toggleGroupBy(GROUP_TOTAL)"
          :style="{
            height: '1.75rem', padding: '0 0.4375rem', borderRadius: '0.375rem',
            display: 'flex', alignItems: 'center', background: '#fff', cursor: 'pointer',
            fontSize: '0.625rem', fontWeight: 800, color: 'var(--ink)', whiteSpace: 'nowrap',
            border: groupByType === GROUP_TOTAL ? '0.1875rem solid #AEFF3E' : '0.125rem solid var(--line)'
          }"
        >{{ t('diceBuilder.probGroupTotal') }}</div>
        <div
          v-for="ty in diceHaveTypes"
          :key="ty"
          @click="toggleGroupBy(ty)"
          :style="{
            width: '1.75rem', height: '1.75rem', borderRadius: '0.375rem', overflow: 'hidden',
            background: '#fff', cursor: 'pointer',
            border: groupByType === ty ? '0.1875rem solid #AEFF3E' : '0.125rem solid var(--line)'
          }"
        >
          <img :src="asset(`image/ICON/${ty}.png`)" class="img-icon" :alt="ty">
        </div>
        <label style="display:flex; align-items:center; gap:0.1875rem; font-size:0.625rem; font-weight:800; color:var(--sub); cursor:pointer; flex-shrink:0;">
          <input type="checkbox" v-model="showCounts" style="width:0.75rem; height:0.75rem; margin:0;">
          {{ t('diceBuilder.showCountsLabel') }}
        </label>
      </div>
    </div>

    <div ref="probTableRef" style="width:100%; max-width:40rem; padding:0 0.625rem;">
      <div v-if="hasCompare" style="display:flex; align-items:center; justify-content:space-between; gap:0.625rem; padding:0 0.125rem 0.25rem; border-bottom:0.125rem solid var(--line);">
        <span style="font-size:0.6875rem; font-weight:800; color:var(--sub);">{{ t('diceBuilder.probTypeHeader') }}</span>
        <div style="display:flex; gap:0.5rem; flex-shrink:0;">
          <span v-for="(label, si) in setLabels" :key="si" :style="{ fontSize: '0.6875rem', fontWeight: 800, color: 'var(--sub)', width: figureColWidth, textAlign: 'right', whiteSpace: 'nowrap' }">{{ t('diceBuilder.set', { label }) }}</span>
        </div>
      </div>

      <!-- 總能量夠不等於打得出來：費用上的顏色還是要對得上。只有全無色的費用才是
           精確答案，其餘情況這張表給的是上限。不寫出來的話，「≥4 有 85%」很容易被
           讀成「我那張四費招有 85% 打得出來」。 -->
      <div v-if="groupByType === GROUP_TOTAL" style="width:100%; max-width:40rem; font-size:0.625rem; font-weight:700; color:var(--sub); padding:0 0.125rem 0.375rem; line-height:1.5;">
        {{ t('diceBuilder.probGroupTotalHint') }}
      </div>

      <div v-if="groupByType" style="display:flex; flex-direction:column; gap:0.625rem;">
        <div v-for="group in groupedProbCombos" :key="group.n">
          <div
            @click="toggleGroupExpanded(group.n)"
            style="display:flex; align-items:center; justify-content:space-between; gap:0.5rem; padding:0.3125rem 0.125rem; background:rgba(0,0,0,.05); border-radius:0.375rem; cursor:pointer;"
          >
            <span style="display:flex; align-items:center; gap:0.3125rem; font-size:0.8125rem; font-weight:800;">
              <span style="font-size:0.625rem; color:var(--sub); width:0.75rem; display:inline-block;">{{ expandedGroupCounts.has(group.n) ? '▼' : '▶' }}</span>
              <span v-if="groupByType === GROUP_TOTAL" style="font-size:0.75rem; font-weight:800; color:var(--sub);">{{ t('diceBuilder.probGroupTotal') }}</span>
              <span v-else style="width:1.25rem; height:1.25rem; border-radius:0.3125rem; overflow:hidden; background:#fff; border:0.09375rem solid var(--line); flex-shrink:0;">
                <img :src="asset(`image/ICON/${groupByType}.png`)" class="img-icon" :alt="groupByType">
              </span>
              × {{ group.n }}
            </span>
            <div style="display:flex; gap:0.5rem; flex-shrink:0;">
              <div
                v-for="(_, si) in group.totals"
                :key="si"
                :style="{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--sub)', width: figureColWidth, textAlign: 'right', whiteSpace: 'nowrap' }"
              >
                <div><span v-if="showCounts">{{ group.totals[si] }}/{{ totalRolls(si) }}</span><span :style="{ fontWeight: 900, color: group.totals[si] === 0 ? 'var(--line)' : 'var(--ink)' }">{{ pctText(group.totals[si], si) }}</span></div>
                <!-- 「n 個以上」。≥ 不必翻譯，而且比「以上」窄 —— 這一欄每多一個字，
                     兩組並排時就少一點空間。 -->
                <div :style="{ fontSize: '0.6875rem', fontWeight: 700, opacity: 0.85 }">≥{{ group.n }} <span v-if="showCounts">{{ group.cumulative[si] }}/{{ totalRolls(si) }}</span><span :style="{ fontWeight: 900, color: group.cumulative[si] === 0 ? 'var(--line)' : 'var(--sub)' }">{{ pctText(group.cumulative[si], si) }}</span></div>
              </div>
            </div>
          </div>
          <template v-if="expandedGroupCounts.has(group.n)">
            <div v-for="combo in group.combos" :key="combo.key" style="display:flex; align-items:center; justify-content:space-between; gap:0.625rem; padding:0.25rem 0.125rem 0.25rem 0.875rem; border-bottom:1px solid var(--line);">
              <div style="display:flex; gap:0.1875rem; flex-wrap:wrap;">
                <div v-for="(ty, ti) in combo.types" :key="ti" style="width:1.375rem; height:1.375rem; border-radius:0.3125rem; overflow:hidden; background:#fff; border:0.09375rem solid var(--line); flex-shrink:0;">
                  <img :src="asset(`image/ICON/${ty}.png`)" class="img-icon" :alt="ty">
                </div>
              </div>
              <div style="display:flex; gap:0.5rem; flex-shrink:0;">
                <div
                  v-for="(count, si) in combo.counts"
                  :key="si"
                  :style="{ fontSize: '0.6875rem', fontWeight: 600, color: count === 0 ? 'var(--line)' : 'var(--sub)', width: figureColWidth, textAlign: 'right', whiteSpace: 'nowrap' }"
                ><span v-if="showCounts">{{ count }}/{{ totalRolls(si) }}</span><span :style="{ fontWeight: 900, color: count === 0 ? 'var(--line)' : 'var(--ink)' }">{{ pctText(count, si) }}</span></div>
              </div>
            </div>
          </template>
        </div>
      </div>

      <div v-else style="display:flex; flex-direction:column; gap:0.375rem;">
        <div v-for="combo in filteredProbCombos" :key="combo.key" style="display:flex; align-items:center; justify-content:space-between; gap:0.625rem; padding:0.25rem 0.125rem; border-bottom:1px solid var(--line);">
          <div style="display:flex; gap:0.1875rem; flex-wrap:wrap;">
            <div v-for="(ty, ti) in combo.types" :key="ti" style="width:1.5rem; height:1.5rem; border-radius:0.3125rem; overflow:hidden; background:#fff; border:0.09375rem solid var(--line); flex-shrink:0;">
              <img :src="asset(`image/ICON/${ty}.png`)" class="img-icon" :alt="ty">
            </div>
          </div>
          <div style="display:flex; gap:0.5rem; flex-shrink:0;">
            <div
              v-for="(count, si) in combo.counts"
              :key="si"
              :style="{ fontSize: '0.75rem', fontWeight: 600, color: count === 0 ? 'var(--line)' : 'var(--sub)', width: figureColWidth, textAlign: 'right', whiteSpace: 'nowrap' }"
            ><span v-if="showCounts">{{ count }}/{{ totalRolls(si) }}</span><span :style="{ fontWeight: 900, color: count === 0 ? 'var(--line)' : 'var(--ink)' }">{{ pctText(count, si) }}</span></div>
          </div>
        </div>
      </div>
    </div>

    <div style="display:flex; justify-content:center; gap:0.5rem; padding:0.875rem 0 0.25rem;">
      <button class="btn secondary" @click="showProbTable = false">{{ t('common.back') }}</button>
      <button class="btn secondary" :disabled="exportingProbImage" @click="exportProbImage">{{ exportingProbImage ? t('diceBuilder.exportingImage') : t('diceBuilder.exportImage') }}</button>
    </div>
  </div>

  <div v-else class="board select-board" style="align-items:center;">
    <div class="modal-title" style="margin:0.5rem 0 0.25rem; flex-shrink:0;">{{ t('diceBuilder.title') }}</div>
    <div class="center-hint" style="padding-bottom:0.375rem; flex-shrink:0;">{{ t('diceBuilder.hint') }}</div>

    <div style="flex:1; min-height:0; width:100%; overflow-y:auto; display:flex; flex-direction:column; align-items:center;">
    <div ref="diceGridRef" style="width:100%; display:flex; flex-direction:column; align-items:center;">
    <div v-for="(set, si) in sets" :key="si" style="width:100%; max-width:47.5rem; display:flex; flex-direction:column; align-items:center;">
      <div class="select-card" style="width:100%; align-items:stretch; padding:0.875rem;">
        <div style="display:flex; align-items:center; justify-content:space-between; gap:0.5rem; padding-bottom:0.375rem;">
          <div v-if="hasCompare" style="font-size:0.875rem; font-weight:800; color:var(--ink);">{{ t('diceBuilder.set', { label: SET_LABELS[si] }) }}</div>
          <div v-else></div>
          <div style="display:flex; gap:0.375rem; flex-shrink:0;">
            <button class="btn secondary" style="padding:0.1875rem 0.5rem; font-size:0.625rem;" :disabled="set.dice.length >= MAX_DICE" @click="addDie(si)">{{ t('diceBuilder.addDie') }}</button>
            <button class="btn secondary" style="padding:0.1875rem 0.5rem; font-size:0.625rem;" @click="addCompareSet(si)">{{ t('diceBuilder.addCompare') }}</button>
            <button v-if="sets.length > 1" class="btn secondary" style="padding:0.1875rem 0.5rem; font-size:0.625rem;" @click="removeSet(si)">{{ t('diceBuilder.removeSet') }}</button>
          </div>
        </div>
        <div style="display:grid; grid-template-columns: 4.375rem repeat(6, 1fr); gap:0.5rem 0.375rem; align-items:center;">
          <div></div>
          <div v-for="row in FACE_ROWS" :key="row.key" style="font-size:0.8125rem; font-weight:800; color:var(--sub); text-align:center;">{{ t('diceBuilder.face.' + row.labelKey) }}</div>

          <template v-for="(die, di) in set.dice" :key="di">
            <div style="display:flex; flex-direction:column; align-items:center; gap:0.1875rem;">
              <span style="font-size:0.875rem; font-weight:800;">{{ t('diceBuilder.die', { n: di + 1 }) }}</span>
              <label v-if="di > 0" style="display:flex; align-items:center; gap:0.1875rem; font-size:0.625rem; font-weight:800; color:var(--sub); cursor:pointer;">
                <input type="checkbox" :checked="set.sameAsDie1[di - 1]" @change="onToggleSame(si, di, $event.target.checked)" style="width:0.75rem; height:0.75rem; margin:0;">
                {{ t('diceBuilder.sameAsDie1Short') }}
              </label>
              <!-- sits with the other per-die control, so which die it acts on needs no asking -->
              <button
                class="btn secondary"
                style="padding:0.125rem 0.375rem; font-size:0.625rem; line-height:1.3;"
                @click="openQuickApply({ setIndex: si, dieIndex: di })"
              >{{ t('diceBuilder.quickApplyDieButton') }}</button>
              <!-- 加得進來就要拿得掉，否則多按一下就回不去了 -->
              <button
                v-if="set.dice.length > 1"
                class="btn secondary"
                style="padding:0.125rem 0.375rem; font-size:0.625rem; line-height:1.3;"
                @click="removeDie(si, di)"
              >{{ t('diceBuilder.removeDie') }}</button>
            </div>
            <div v-for="row in FACE_ROWS" :key="row.key" style="display:flex; justify-content:center; cursor:pointer;" @click="openPicker(si, di, row.key)">
              <ChipIcon
                v-if="faceTypes(die, row.key).length > 0"
                :types="faceTypes(die, row.key)"
                :size="CELL"
              />
              <div v-else :style="{ width: CELL + 'rem', height: CELL + 'rem', borderRadius: '0.5rem', border: '0.125rem dashed var(--sub)', flexShrink: 0 }"></div>
            </div>
          </template>
        </div>
      </div>

    </div>
    </div>
    </div>

    <div style="display:flex; gap:0.5rem; justify-content:center; flex-wrap:wrap; padding:0.875rem 0 0.25rem; flex-shrink:0;">
      <button class="btn" style="padding:0.4375rem 0.875rem; font-size:0.8125rem;" @click="openDiceRoll3D">{{ t('diceBuilder.rollButton') }}</button>
      <button class="btn secondary" style="padding:0.4375rem 0.875rem; font-size:0.8125rem;" @click="openQuickApply()">{{ t('diceBuilder.quickApplyButton') }}</button>
      <button class="btn secondary" style="padding:0.4375rem 0.875rem; font-size:0.8125rem;" @click="openProbTable">{{ t('diceBuilder.probButton') }}</button>
      <button class="btn secondary" style="padding:0.4375rem 0.875rem; font-size:0.8125rem;" @click="showMoveOdds = true">{{ t('diceBuilder.moveOddsButton') }}</button>
      <button class="btn secondary" style="padding:0.4375rem 0.875rem; font-size:0.8125rem;" @click="showPartsPlan = true">{{ t('diceBuilder.partsPlanButton') }}</button>
      <button class="btn secondary" style="padding:0.4375rem 0.875rem; font-size:0.8125rem;" :disabled="exportingDiceImage" @click="exportDiceImage">{{ exportingDiceImage ? t('diceBuilder.exportingImage') : t('diceBuilder.exportImage') }}</button>
      <button class="btn secondary" style="padding:0.4375rem 0.875rem; font-size:0.8125rem;" @click="emit('back')">{{ t('common.back') }}</button>
    </div>
  </div>

  <div v-if="editingSlot" class="modal-overlay" @click.self="closePicker">
    <div class="modal-sheet" style="max-height:75%; position:relative;">
      <button
        @click="closePicker"
        style="position:absolute; top:0.625rem; right:0.625rem; width:1.75rem; height:1.75rem; border:none; border-radius:50%; background:rgba(0,0,0,.08); color:var(--ink); font-size:0.9375rem; font-weight:800; line-height:1; cursor:pointer;"
      >✕</button>
      <div class="modal-title">{{ t(pickerTitleKey) }}</div>
      <div v-if="hasCompare" style="font-size:0.75rem; font-weight:800; color:var(--sub); text-align:center; margin:-0.25rem 0 0.5rem;">{{ t('diceBuilder.set', { label: SET_LABELS[editingSlot.setIndex] }) }} ・ {{ t('diceBuilder.die', { n: editingSlot.dieIndex + 1 }) }}</div>

      <template v-if="currentMeta && currentMeta.kind === 'dual'">
        <div style="font-size:0.75rem; color:var(--sub); text-align:center; margin:-0.25rem 0 0.625rem;">{{ t('diceBuilder.picker.dualHint') }}</div>
        <div v-for="idx in [0, 1]" :key="idx" style="margin-bottom:0.75rem;">
          <div style="font-size:0.6875rem; font-weight:800; color:var(--sub); text-align:center; margin-bottom:0.3125rem;">{{ t('diceBuilder.picker.dualSlotLabel', { n: idx + 1 }) }}</div>
          <div style="display:flex; flex-wrap:wrap; gap:0.5rem; justify-content:center;">
            <div
              v-for="ty in currentMeta.options"
              :key="ty"
              @click="setDualType(idx, ty)"
              :style="{
                width: '2.25rem', height: '2.25rem', borderRadius: '0.5rem', overflow: 'hidden',
                background: '#fff', cursor: 'pointer',
                border: currentDualTypes[idx] === ty ? '0.1875rem solid #AEFF3E' : '0.125rem solid var(--line)'
              }"
            >
              <img :src="asset(`image/ICON/${ty}.png`)" class="img-icon" :alt="ty">
            </div>
          </div>
        </div>
      </template>

      <div v-else style="display:flex; flex-wrap:wrap; gap:0.625rem; justify-content:center;">
        <div
          v-for="ty in (currentMeta ? currentMeta.options : [])"
          :key="ty"
          @click="pickType(ty)"
          :style="{
            width: '2.75rem', height: '2.75rem', borderRadius: '0.5rem', overflow: 'hidden',
            background: '#fff', cursor: 'pointer',
            border: isTypeSelected(ty) ? '0.1875rem solid #AEFF3E' : '0.125rem solid var(--line)'
          }"
        >
          <img :src="asset(`image/ICON/${ty}.png`)" class="img-icon" :alt="ty">
        </div>
      </div>
    </div>
  </div>

  <div v-if="quickApply" class="modal-overlay" @click.self="closeQuickApply">
    <div class="modal-sheet" style="max-height:75%; position:relative;">
      <button
        @click="closeQuickApply"
        style="position:absolute; top:0.625rem; right:0.625rem; width:1.75rem; height:1.75rem; border:none; border-radius:50%; background:rgba(0,0,0,.08); color:var(--ink); font-size:0.9375rem; font-weight:800; line-height:1; cursor:pointer;"
      >✕</button>
      <div class="modal-title">{{ t('diceBuilder.quickApplyTitle') }}</div>

      <!-- opened from a die's own button, so say which one it will change -->
      <div v-if="quickApply.target" style="font-size:0.75rem; font-weight:800; color:var(--ink); text-align:center; margin:-0.25rem 0 0.5rem;">
        <template v-if="hasCompare">{{ t('diceBuilder.set', { label: SET_LABELS[quickApply.target.setIndex] }) }} · </template>{{ t('diceBuilder.die', { n: quickApply.target.dieIndex + 1 }) }}
      </div>

      <template v-if="quickApply.step === 'main'">
        <div style="font-size:0.75rem; color:var(--sub); text-align:center; margin:-0.25rem 0 0.625rem;">{{ t('diceBuilder.quickApplyHint') }}</div>
        <div style="font-size:0.8125rem; font-weight:800; color:var(--sub); text-align:center; padding-bottom:0.375rem;">{{ t('diceBuilder.quickApplyStepMain') }}</div>
        <div style="display:flex; flex-wrap:wrap; gap:0.625rem; justify-content:center;">
          <div
            v-for="ty in CHIP_TYPES"
            :key="ty"
            @click="pickQuickApplyMain(ty)"
            style="width:2.75rem; height:2.75rem; border-radius:0.5rem; overflow:hidden; background:#fff; cursor:pointer; border:0.125rem solid var(--line);"
          >
            <img :src="asset(`image/ICON/${ty}.png`)" class="img-icon" :alt="ty">
          </div>
        </div>
      </template>

      <!-- the fixed face the first pick couldn't reach, since the two faces draw from
           different pools and no single type can fill both -->
      <template v-else-if="quickApply.step === 'opposite'">
        <div style="font-size:0.8125rem; font-weight:800; color:var(--sub); text-align:center; padding-bottom:0.375rem;">
          {{ t('diceBuilder.quickApplyStepOpposite', { face: t('diceBuilder.face.' + (quickApplyOppositeIsConcave ? 'concave' : 'convex')) }) }}
        </div>
        <div style="display:flex; flex-wrap:wrap; gap:0.625rem; justify-content:center;">
          <div
            v-for="ty in quickApplyOppositeOptions"
            :key="ty"
            @click="pickQuickApplyOpposite(ty)"
            style="width:2.75rem; height:2.75rem; border-radius:0.5rem; overflow:hidden; background:#fff; cursor:pointer; border:0.125rem solid var(--line);"
          >
            <img :src="asset(`image/ICON/${ty}.png`)" class="img-icon" :alt="ty">
          </div>
        </div>
        <div style="display:flex; justify-content:center; padding-top:0.75rem;">
          <button class="btn secondary" @click="pickQuickApplyOpposite(null)">{{ t('diceBuilder.quickApplyKeepOpposite') }}</button>
        </div>
      </template>

      <template v-else>
        <div style="display:flex; align-items:center; justify-content:center; gap:0.5rem; margin:-0.25rem 0 0.75rem;">
          <div style="width:2.25rem; height:2.25rem; border-radius:0.5rem; overflow:hidden; background:#fff; border:0.1875rem solid #AEFF3E; flex-shrink:0;">
            <img :src="asset(`image/ICON/${quickApply.mainType}.png`)" class="img-icon" :alt="quickApply.mainType">
          </div>
          <div v-if="quickApply.oppositeType" style="width:2.25rem; height:2.25rem; border-radius:0.5rem; overflow:hidden; background:#fff; border:0.1875rem solid #AEFF3E; flex-shrink:0;">
            <img :src="asset(`image/ICON/${quickApply.oppositeType}.png`)" class="img-icon" :alt="quickApply.oppositeType">
          </div>
          <span style="font-size:0.8125rem; font-weight:800; color:var(--sub);">{{ t('diceBuilder.applyToLabel') }}</span>
        </div>
        <!-- Only the sets that exist. SET_LABELS runs A-Z so that adding a set never needs a
             new label; offering all 26 as targets asked which of twenty-six groups to apply to
             when two were open. -->
        <div style="display:flex; flex-wrap:wrap; gap:0.625rem; justify-content:center;">
          <button v-for="(label, si) in setLabels" :key="si" class="btn secondary" @click="commitQuickApply([si])">{{ t('diceBuilder.set', { label }) }}</button>
          <!-- "all of them" rather than "both": there can be more than two. Pointless with one. -->
          <button v-if="sets.length > 1" class="btn" @click="commitQuickApply(sets.map((_, i) => i))">{{ t('diceBuilder.applyToAll') }}</button>
        </div>
      </template>
    </div>
  </div>

</template>
