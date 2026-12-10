import { createRouter, createWebHistory } from 'vue-router'

import Overview from '@/views/Overview.vue'
import WorkbenchView from '@/views/WorkbenchView.vue'

// 比较页只在从镜像层列表进入时才按需加载（动态 import 会拆出独立 chunk），
// 浏览工作台/概览时不会请求比较工作才需要的页面资源。
const BuildCompareView = () => import('@/views/BuildCompareView.vue')

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'overview', component: Overview },
    {
      path: '/docker/compare/:layerId?',
      name: 'build-compare',
      component: BuildCompareView,
    },
    { path: '/:moduleKey', name: 'module', component: WorkbenchView, props: true },
  ],
})

export default router
