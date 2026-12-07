<script setup>
/* 首頁卡片左邊的圖示。形狀在 modeIconPaths.js，這裡只決定怎麼畫。
   `v-html` 吃的是同一個模組裡寫死的常數，不是任何外來字串。 */
import { computed } from 'vue'
import { MODE_ICON_PATHS } from './modeIconPaths'

const props = defineProps({ name: { type: String, required: true } })

// 查不到就什麼都不畫。少一張圖是小事，整張卡因為 undefined 爆掉不是 —— 真正該在
// 漏圖時出聲的是 modeIcons.test.js，不是正式環境的使用者。
const shape = computed(() => MODE_ICON_PATHS[props.name] || '')
</script>

<template>
  <svg
    v-if="shape"
    class="mode-icon"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.7"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    focusable="false"
    v-html="shape"
  />
</template>

<style scoped>
/* 跟著字走：卡片換顏色、鎖住變灰，圖示不用各自處理。 */
.mode-icon {
  flex: none;
  /* 比看起來該有的再小一號。這排卡片的寬度是固定的，圖示每多 1px，標題就少 1px ——
     而標題才是玩家在找的東西，圖示只是幫忙先一步認出哪一張。 */
  width: 0.9375rem;
  height: 0.9375rem;
  color: inherit;
  /* 線稿在小尺寸容易被當成可點的東西，壓一點透明度讓文字還是主角。 */
  opacity: 0.78;
}
</style>
