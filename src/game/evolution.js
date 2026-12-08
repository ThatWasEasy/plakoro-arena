// 一隻角色進化過幾次：種子 0、中間型 1、最終型 2。
//
// 卡表裡沒有「階段」這一欄，也不需要：進化鏈已經寫在「進化チャンス！」那張招式上了
// （`chara_name` 是誰進化、`evolves_into` 是變成誰），階段就是沿著那條鏈往回數幾步。
// 另外替每隻角色填一個數字，等於把同一件事寫兩遍 —— 兩邊遲早會有一邊忘了改，而且
// 錯的那一邊不會喊。新的進化套組只要照常填 `evolves_into`，階段就自己對了。
//
// 吃的是 cards.json 的原始列，不是 useCharacterData 整理過的物件：階段要在角色物件
// 建起來的時候就放上去，而且這樣測試不必把 Vue 與 i18n 一起載進來。
const trimmed = value => (value === null || value === undefined ? '' : String(value).trim())

/**
 * @param {Array} charaRows  cards.json 的 chara
 * @param {Array} wazaRows   cards.json 的 waza
 * @returns {Map<string, number>} 角色 id → 階段。沒有人會進化成它的角色是 0。
 */
export function evolutionStages(charaRows, wazaRows) {
  const idByName = new Map(charaRows.map(c => [trimmed(c.name), trimmed(c.id)]))

  // 進化後的 id → 進化前的 id。
  const previousOf = new Map()
  wazaRows.forEach(w => {
    const into = trimmed(w.evolves_into)
    const from = idByName.get(trimmed(w.chara_name))
    if (into && from) previousOf.set(into, from)
  })

  const stages = new Map()
  charaRows.forEach(c => {
    const id = trimmed(c.id)
    let stage = 0
    // seen 擋的是資料填成一個圈（A 進化成 B、B 又進化成 A）。那是資料錯了，但錯的資料
    // 不該讓整個 app 在載入時卡死。
    const seen = new Set([id])
    for (let at = previousOf.get(id); at && !seen.has(at); at = previousOf.get(at)) {
      seen.add(at)
      stage += 1
    }
    stages.set(id, stage)
  })
  return stages
}
