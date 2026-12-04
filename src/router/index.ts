import { createRouter, createWebHistory } from 'vue-router'

// One view: the tree. A person's detail is a panel over it, addressed by the URL so that it can
// be bookmarked and that "back" closes it.
export const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    { path: '/', name: 'tree', component: () => import('@/views/TreeView.vue') },
    { path: '/person/:id', name: 'person', component: () => import('@/views/TreeView.vue'), props: true },
    { path: '/:rest(.*)*', redirect: '/' },
  ],
})
