<script setup lang="ts">
import {onMounted, ref, useTemplateRef} from 'vue';

const props = defineProps<{name: string; suggestion: string}>();
const emit = defineEmits<{rename: [name: string]; cancel: []}>();
const draft = ref(props.name);
const dialog = useTemplateRef<HTMLDialogElement>('dialog');
const field = useTemplateRef<HTMLInputElement>('field');

onMounted(() => {
  dialog.value?.showModal();
  field.value?.select();
});

function rename(): void {
  const name = draft.value.trim();
  if (!name) return;
  dialog.value?.close();
  emit('rename', name);
}

function cancel(): void {
  dialog.value?.close();
  emit('cancel');
}
</script>

<template>
  <dialog ref="dialog" class="project-name-dialog" aria-label="Rename project" @keydown.esc.stop @cancel.prevent="cancel">
    <form @submit.prevent="rename">
      <h2>Rename project</h2>
      <label>
        Project name
        <input ref="field" v-model="draft" type="text" autocomplete="off" autofocus>
      </label>
      <div class="project-name-actions">
        <button type="button" @click="draft = suggestion">Suggest</button>
        <button type="button" @click="cancel">Cancel</button>
        <button type="submit" class="project-name-confirm" :disabled="!draft.trim()">Rename</button>
      </div>
    </form>
  </dialog>
</template>

<style scoped>
.project-name-dialog {
  position: fixed;
  inset: var(--rename-viewport-top, 0px) 0 auto;
  box-sizing: border-box;
  width: min(360px, calc(100% - 24px));
  max-height: calc(var(--rename-viewport-height, 100dvh) - 60px);
  margin: min(10dvh, 48px) auto 0;
  padding: 16px;
  overflow: auto;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--panel);
  color: var(--fg);
}
.project-name-dialog::backdrop { background: rgba(4, 8, 14, .55); }
form { display: grid; gap: 14px; }
h2 { margin: 0; font-size: 18px; }
label { display: grid; gap: 4px; font-size: 14px; }
input {
  box-sizing: border-box;
  width: 100%;
  min-height: 44px;
  padding: 8px 10px;
  border: 1px solid var(--line);
  border-radius: 4px;
  background: var(--panel);
  color: inherit;
  font: inherit;
  font-size: 16px;
}
.project-name-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; }
button { min-height: 44px; padding: 0 12px; }
.project-name-confirm { border-color: var(--acc); background: var(--acc); color: #fff; }
.project-name-confirm:disabled { opacity: .5; }
</style>
