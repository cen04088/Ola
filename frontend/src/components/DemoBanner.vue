<template>
  <Teleport to="body">
    <aside :class="['demo-banner', { collapsed, 'on-guardian': onGuardian }]" role="note" aria-label="데모 안내">
      <button v-if="collapsed" class="demo-banner-chip" type="button" @click="collapsed = false">데모 안내</button>
      <template v-else>
        <p><strong>데모 버전</strong> {{ message }}</p>
        <button class="demo-banner-close" type="button" aria-label="안내 접기" @click="collapsed = true">×</button>
      </template>
    </aside>
  </Teleport>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';

const route = useRoute();
const collapsed = ref(false);

// 보호자 화면은 아래쪽에 119 버튼이 있어 안내를 위쪽에 둔다
const onGuardian = computed(() => route.path.startsWith('/safe/'));

const message = computed(() => {
  if (route.path === '/safe-link' || onGuardian.value) {
    return '위치가 다른 사람에게 전송되지 않습니다. 실제 산행에 사용하지 마세요.';
  }
  if (route.path === '/chat') return 'AI 대신 미리 준비한 예시 답변을 보여 줍니다.';
  if (route.path === '/guide') return '날씨와 추천 등급은 예시입니다. 실제 산행 판단에 사용하지 마세요.';
  return '예시 데이터이며, 작성한 내용은 이 브라우저에만 저장됩니다.';
});

// 안내 내용이 바뀌면 접어 둔 상태라도 다시 보여 준다
watch(message, () => { collapsed.value = false; });
</script>

<style scoped>
.demo-banner {
  position: fixed;
  left: 50%;
  bottom: 16px;
  z-index: 9000;
  display: flex;
  align-items: center;
  gap: 8px;
  width: max-content;
  max-width: calc(100vw - 24px);
  padding: 9px 8px 9px 16px;
  border-radius: 12px;
  background: #17382a;
  color: #fff;
  font-size: 13px;
  line-height: 1.45;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.22);
  transform: translateX(-50%);
}
.demo-banner.collapsed { left: auto; right: 16px; padding: 0; transform: none; }
.demo-banner p { margin: 0; word-break: keep-all; }
.demo-banner strong { margin-right: 6px; color: #a9e5b8; }
.demo-banner button { border: 0; background: none; color: inherit; cursor: pointer; font: inherit; }
.demo-banner-chip { min-height: 36px; padding: 0 14px; font-weight: 700; }
.demo-banner-close { flex: none; width: 32px; height: 32px; font-size: 18px; }
@media (max-width: 768px) {
  .demo-banner { bottom: calc(84px + env(safe-area-inset-bottom)); }
}
.demo-banner.on-guardian { top: 76px; bottom: auto; }
</style>
