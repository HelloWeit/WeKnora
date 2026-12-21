// government-service-demo-web-polish design.md D7 / Open Questions / spec.md
// 「过长政策回答的展示层折叠」：折叠判定必须基于实际 DOM 溢出（scrollHeight
// 是否超过折叠上限），不得仅统计文本换行符数量。
//
// `scrollHeight` 即使在元素被 `max-height` + `overflow: hidden` 视觉裁剪的情况下
// 依然反映内容的完整自然高度，因此只需要它与折叠阈值比较，不需要 clientHeight。
// 这里把"给定测量到的高度，判不判定为溢出"抽成纯函数，使其可以脱离真实浏览器
// 布局引擎单测——本项目 vitest.config.ts 用的是 `environment: 'node'`，没有配置
// jsdom/@vue/test-utils，无法在测试里拿到真实的 scrollHeight。AssistantTextBubble.vue
// 里调用这个函数时传入的是组件挂载后测得的真实 DOM 值。

export const FOLD_LINE_COUNT = 12
export const FOLD_LINE_HEIGHT_PX = 22

export function foldMaxHeightPx(lineHeightPx: number = FOLD_LINE_HEIGHT_PX, lines: number = FOLD_LINE_COUNT): number {
  return lineHeightPx * lines
}

export function isContentOverflowing(scrollHeightPx: number, maxHeightPx: number): boolean {
  return scrollHeightPx > maxHeightPx + 1
}
