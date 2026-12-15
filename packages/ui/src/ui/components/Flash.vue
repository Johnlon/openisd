<script setup lang="ts">
import {useApp} from '../../logic/app.js';

const { logging } = useApp();
const { message } = logging;
const dismiss = () => logging.flash('');
</script>
<template>
  <div v-if="message" class="flash">
    <span :key="message" class="flash-message" role="status" tabindex="0">{{ message }}</span>
    <button type="button" class="flash-dismiss" aria-label="Dismiss message" title="Dismiss message" @click="dismiss"></button>
  </div>
</template>
