// 血量轉盤的規則。沒有 DOM、沒有 Vue —— 指標在圓盤上轉了多少度要換算成幾滴血，這件事
// 在對戰桌上錯一次就是一次爭議，所以它要能單獨被測。
//
// 轉盤跟傳統加減按鈕的差別在這裡：按鈕每按一次是一個明確的事件，轉盤收到的是一連串
// 連續的角度，而「從 359° 轉到 1°」跟「從 1° 轉到 359°」在數字上長得一模一樣，意思
// 卻是相反的。下面 normalizeDelta 就是在回答這一題。

// 進化兩次，每次 +30。初始 120，所以三個階段是 120 / 150 / 180。
export const STAGE_MAX = [120, 150, 180]
export const MAX_STAGE = STAGE_MAX.length - 1
export const BASE_MAX = STAGE_MAX[0]

// 每格 10 滴。桌遊本身的傷害都是 10 的倍數，吸附到 10 不是為了好按，是為了讓轉盤只停在
// 真的可能出現的數字上。
export const HP_STEP = 10

export function createFighter(id) {
  return { id, hp: BASE_MAX, max: BASE_MAX, stage: 0 }
}

export function canEvolve(f) {
  return f.stage < MAX_STAGE
}

export function evolutionsLeft(f) {
  return MAX_STAGE - f.stage
}

// 進化是「上限 +30，當前血量也 +30」，不是回滿。50/120 進化後是 80/150，不是 150/150 ——
// 這是規則書上的行為，也是這個工具最容易被寫錯的一條。
export function evolve(f) {
  if (!canEvolve(f)) return f
  const stage = f.stage + 1
  return { ...f, stage, max: STAGE_MAX[stage], hp: f.hp + (STAGE_MAX[stage] - f.max) }
}

export function resetFighter(f) {
  return createFighter(f.id)
}

// 把任意角度差收進 (-180, 180]。手指從 359° 滑到 1° 時，原始差是 -358，但人做的動作是
// 「順時針轉了 2 度」—— 不收這一下，過 12 點鐘方向血量就會整圈跳掉。
export function normalizeDelta(deg) {
  let d = deg % 360
  if (d > 180) d -= 360
  if (d <= -180) d += 360
  return d
}

// 累加角度而不是「角度直接對應血量」。直接對應的話，指標一定得黏在手指下面，手指離開
// 圓周遠一點就會亂跳；累加則是「轉多少加多少」，手指在圓盤外面繞一樣算數。
//
// 回傳的是沒有吸附過的連續值，吸附交給 snapHp。兩件事一定要分開：每收到一次事件就吸附
// 一次的話，慢慢拖的時候每一步都只有一兩滴，四捨五入之後全部變成 0，餘數被丟掉 ——
// 結果是「轉得慢就完全轉不動」，而轉得快又正常，是最難重現的那種 bug。
export function hpAfterDrag(rawHp, max, deltaDeg) {
  return clampHp(rawHp + (normalizeDelta(deltaDeg) / 360) * max, max)
}

// 顯示與落點用的格子。拖曳途中用它算要顯示什麼，放手時把連續值收斂成它。
export function snapHp(rawHp, max, step = HP_STEP) {
  return clampHp(Math.round(clampHp(rawHp, max) / step) * step, max)
}

// 把任意角度收進 [0, 360)。
export function normalizeAngle(deg) {
  const a = deg % 360
  return a < 0 ? a + 360 : a
}

// 點一下圓環直接跳到那個血量。這跟拖曳是兩種不同的對應關係，刻意分開兩個函式：
// 拖曳是相對的（轉多少加多少，所以手指在圓盤外面繞也算），點擊是絕對的（點哪裡就是
// 哪個值）。同一個互動混用兩種會變成「有時候跳、有時候加」。
//
// 12 點鐘方向同時是 0 與滿血，這裡一律算 0 —— 兩者只能擇一，而「點最上面歸零」比
// 「點最上面回滿」好預測：回滿有 RESET，歸零在對戰中反而是真的會發生的事。
export function hpFromAngle(deg, max, step = HP_STEP) {
  return snapHp((normalizeAngle(deg) / 360) * max, max, step)
}

export function clampHp(hp, max) {
  if (!Number.isFinite(hp)) return 0
  return Math.min(max, Math.max(0, hp))
}

export function angleForHp(hp, max) {
  if (max <= 0) return 0
  return (clampHp(hp, max) / max) * 360
}

// 顏色分段用絕對血量，不是百分比。桌上的人問的是「他還剩幾滴」，而 30 滴就是危險，
// 不會因為那隻進化過、上限變成 180 就比較安全。
export function hpTone(hp) {
  if (hp <= 0) return 'down'
  if (hp <= 30) return 'danger'
  if (hp <= 60) return 'warn'
  return 'ok'
}
