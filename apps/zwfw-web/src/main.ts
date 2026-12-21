import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './ui/App.vue'
import { EmbedClient, runtimeConfig } from './api/embed'
import './ui/style.css'

createApp(App, { open: async () => new EmbedClient(await runtimeConfig(), sessionStorage).open() })
  .use(createPinia())
  .mount('#app')
