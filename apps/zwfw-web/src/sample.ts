import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './ui/App.vue'
import { examples, firstArea, secondArea, SampleClient, sampleSuggestions, type Example } from './guide/sample'
import './ui/style.css'

const key = new URLSearchParams(location.search).get('case') || 'medical'
const selected: Example = Object.hasOwn(examples, key) ? (key as Example) : 'medical'
createApp(App, {
  open: async () => new SampleClient(selected, sessionStorage),
  samples: examples,
  sampleSuggestions,
  sampleAreas: [firstArea.name, firstArea.code, secondArea.name, secondArea.code],
  selected,
})
  .use(createPinia())
  .mount('#app')
