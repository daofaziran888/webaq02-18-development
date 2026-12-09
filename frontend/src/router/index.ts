/**
 * 极简路由：history API + 异步视图组件 + RouterLink/RouterView。
 *
 * 视图全部按需加载：首屏只带框架与数据层，走到哪个页面再拉哪个页面的代码；
 * 同时不再为单页导航引入整套路由库，把首屏传输量留给业务页面。
 */
import { computed, defineAsyncComponent, defineComponent, h, reactive } from 'vue'
import type { App, Component } from 'vue'

const Overview = defineAsyncComponent(() => import('@/views/Overview.vue'))
const StakeoutView = defineAsyncComponent(() => import('@/views/StakeoutView.vue'))
const WorkbenchView = defineAsyncComponent(() => import('@/views/WorkbenchView.vue'))

type ResolvedRoute = {
  component: Component
  props: Record<string, unknown>
}

function resolveRoute(path: string): ResolvedRoute {
  if (path === '/') return { component: Overview, props: {} }
  if (path === '/stakeout') return { component: StakeoutView, props: {} }
  // 其余路径按业务模块键处理，与原有 /:moduleKey 约定一致
  return { component: WorkbenchView, props: { moduleKey: path.replace(/^\/+/, '') } }
}

const state = reactive({
  path: typeof window === 'undefined' ? '/' : window.location.pathname || '/',
})

const resolvedRoute = computed(() => resolveRoute(state.path))

export function navigateTo(path: string): void {
  if (path === state.path) return
  window.history.pushState({}, '', path)
  state.path = path
}

if (typeof window !== 'undefined') {
  window.addEventListener('popstate', () => {
    state.path = window.location.pathname || '/'
  })
}

const RouterLink = defineComponent({
  name: 'RouterLink',
  props: {
    to: { type: String, required: true },
  },
  setup(props, { slots }) {
    const active = computed(() => state.path === props.to)
    function onClick(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return
      }
      event.preventDefault()
      navigateTo(props.to)
    }
    return () =>
      h(
        'a',
        {
          href: props.to,
          class: active.value ? 'router-link-active router-link-exact-active' : '',
          onClick,
        },
        slots.default ? slots.default() : [],
      )
  },
})

const RouterView = defineComponent({
  name: 'RouterView',
  setup() {
    return () => {
      const route = resolvedRoute.value
      return h(route.component, { key: state.path, ...route.props })
    }
  },
})

const router = {
  install(app: App) {
    app.component('RouterLink', RouterLink)
    app.component('RouterView', RouterView)
    // 模板里的 $route.path 保持可用（响应式）
    app.config.globalProperties.$route = state
  },
}

export default router
