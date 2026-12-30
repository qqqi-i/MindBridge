<script setup>
defineProps({ name:{type:String, required:true} })
const icons={
  plus:'M5 12h14M12 5v14', cross:'M6 6l12 12M6 18L18 6',
  search:'M18 10.5a7.5 7.5 0 1 1-15 0a7.5 7.5 0 1 1 15 0Zm-2 5.5 5 5',
  chat:'M21 11.5a9 8.5 0 0 1-9 8.5a10 10 0 0 1-4-.9L3 21l1.1-5.2a9 8.5 0 1 1 16.9-4.3ZM8.4 12h.05M12 12h.05M15.6 12h.05',
  menu:'M3 5h18M3 12h18M3 19h18',
  user:'M16 8a4 4 0 1 1-8 0a4 4 0 1 1 8 0Zm-11 12a7 6 0 0 1 14 0',
  focus:'M4 9V4h5m6 0h5v5M9 20H4v-5m16 0v5h-5M8 12h8',
  normal:'M9 4v5H4m16 0h-5V4M4 15h5v5m6 0v-5h5',
  book:'M12 6q-4-3-10-1v14q5-2 10 1 5-3 10-1V5q-6-2-10 1Zm0 0v14',
  moon:'M20.8 14.2A9 9 0 0 1 9.7 3.1a9 9 0 1 0 11.1 11.1ZM17 3v5m-2.5-2.5h5',
  cloud:'M7 18h11a4.5 4.5 0 1 0 0-9A6.6 6.6 0 0 0 5.1 10 4.1 4.1 0 0 0 7 18Z',
  sun:'M17 12a5 5 0 1 1-10 0a5 5 0 1 1 10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M19 5l-1.5 1.5m-11 11L5 19',
  cup:'M3 9h14v5a6 6 0 0 1-6 6H9a6 6 0 0 1-6-6V9ZM17 10h2a3 3 0 0 1 0 6h-2M7 6V3m5 3V3',
  shield:'M12 2.5 3.8 6v5c0 5.8 4.7 8.8 8.2 10.5 3.5-1.7 8.2-4.7 8.2-10.5V6L12 2.5ZM8.8 12l2.2 2.1 4.6-4.7',
  plane:'M21 3 2.5 10.5l8 2.9 3 8.1L21 3Zm0 0L10.5 13.4',
  copy:'M9 8.5h10A1.5 1.5 0 0 1 20.5 10v9a1.5 1.5 0 0 1-1.5 1.5H9A1.5 1.5 0 0 1 7.5 19v-9A1.5 1.5 0 0 1 9 8.5ZM4 15V5a1.5 1.5 0 0 1 1.5-1.5H15',
  check:'m4 12 5 5L20 6'
}

</script>
<template>
  <svg class="ic" :class="name" viewBox="0 0 24 24" fill="none" stroke="currentColor"
       stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path :d="icons[name]" />
  </svg>
</template>
