<script setup>
import { inject } from 'vue'
import { useI18n } from 'vue-i18n'
import { typeBgColor } from '../data/constants'
import { asset } from '../data/assetPath'
import { isBeta } from '../data/betaMode'

const props = defineProps({
  playerKey: { type: String, required: true }
})

const battle = inject('battle')
const { characters, characterGroups } = inject('characterData')
const { t } = useI18n()

// Unreleased cards are pickable once the version-number egg is on (data/betaMode.js).
function playable(c) {
  return c.battleReady || isBeta.value
}

function pick(c) {
  // Guarded here as well as in the markup: the class alone is a look, not a rule.
  if (!playable(c)) return
  battle.openMoveSelect(props.playerKey, c)
}
</script>

<template>
  <div class="modal-title">{{ t('charSelect.title') }}</div>
  <div v-if="characters.length === 0" style="text-align:center; color:var(--sub); font-size:0.75rem; padding:1rem 0.625rem; line-height:1.6;">
    {{ t('charSelect.empty') }}
  </div>
  <!-- 一組一個標題，不是一整片 23 張。現場要找的是「我手上這盒裡的那隻」，而盒子就是
       玩家分類寶可夢的方式。分組來自 useCharacterData 的 characterGroups，跟單人爬塔
       的選角共用同一份 —— 兩個清單看到的分法要一樣。 -->
  <template v-else>
    <!-- 標題放在 grid 裡、橫跨整列，而不是擺在 grid 外面。三個選角畫面的外層容器不
         一樣（有的置中、有的靠左），標題在外面就會跟著容器跑，對不齊它底下那排卡。 -->
    <div v-for="g in characterGroups" :key="g.key" class="grid-2">
      <h3 class="pick-group">{{ t(`charSelect.group.${g.key}`) }}</h3>
        <div
          v-for="c in g.items"
          :key="c.id"
          class="pick-card"
          :class="{ 'coming-soon': !playable(c) }"
          @click="pick(c)"
        >
          <div v-if="!playable(c)" class="pick-soon">{{ t('charSelect.comingSoon') }}</div>
          <div class="pick-top" :style="{ background: typeBgColor(c.type) }">
            <div class="pick-type-icon"><img :src="asset(`image/ICON/${c.type}.png`)" class="img-icon" :alt="c.type"></div>
            <div class="ic"><img :src="c.imageUrl || asset(`image/CHARA/${c.name}.png`)" class="img-icon" :alt="c.name"></div>
          </div>
          <div class="pick-bottom">
            <div class="nm-row">
              <span class="nm">{{ c.name }}</span>
              <span v-if="c.weaknesses.length > 0" class="nm-wk-line">
                <span>{{ t('charSelect.weaknessShort') }}</span>
                <img v-for="w in c.weaknesses" :key="w.type" :src="asset(`image/ICON/${w.type}.png`)" class="img-icon nm-wk-icon" :alt="w.type">
              </span>
            </div>
          </div>
        </div>
    </div>
  </template>
</template>
