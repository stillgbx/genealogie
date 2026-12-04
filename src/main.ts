import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import { i18n } from './i18n'
import { router } from './router'
import { useSettingsStore } from './stores/settings'
import './styles/app.css'

const pinia = createPinia()
const app = createApp(App).use(pinia).use(i18n).use(router)
// Language and theme applied before the mount.
useSettingsStore(pinia)
app.mount('#app')
