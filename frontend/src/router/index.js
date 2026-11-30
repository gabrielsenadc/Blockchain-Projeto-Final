import { createRouter, createWebHistory } from 'vue-router'
import HomeView from '../views/HomeView.vue'
import MyCrowdfundingsView from '../views/MyCrowdfundingsView.vue'
import CrowdfundingView from '../views/CrowdfundingView.vue'

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/',
      name: 'home',
      component: HomeView,
    },
    {
      path: '/my-crowdfundings',
      name: 'my-crowdfundings',
      component: MyCrowdfundingsView,
    },
    {
      path: '/crowdfunding/:id',
      name: 'crowdfunding',
      component: CrowdfundingView,
    },
  ],
})

export default router
