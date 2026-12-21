// government-service-demo-web-polish tasks.md 5.7：视觉折叠测试。
//
// 诚实说明测试边界：这个项目的 vitest.config.ts 用 `environment: 'node'`，没有
// 安装 jsdom 或 @vue/test-utils，无法挂载 AssistantTextBubble.vue 去量真实的
// scrollHeight/clientHeight——那需要一个真的浏览器布局引擎。这里只测量
// 「给定已经测得的高度，折叠判定逻辑对不对」这个纯函数本身，不冒充一个真的
// DOM 布局测试。真实溢出测量的正确性依赖 AssistantTextBubble.vue 里
// onMounted/onUpdated 之后读取 contentEl.scrollHeight 这一步，只能靠手动或
// 真实 Embed 联调验证（tasks.md §6 的人工验收范围）。

import { describe, expect, it } from 'vitest'
import { FOLD_LINE_COUNT, foldMaxHeightPx, isContentOverflowing } from '../overflowFold'

describe('foldMaxHeightPx', () => {
  it('折叠阈值 = 行高 × 12，不是统计文本换行符数量', () => {
    expect(FOLD_LINE_COUNT).toBe(12)
    expect(foldMaxHeightPx(20, 12)).toBe(240)
    expect(foldMaxHeightPx()).toBe(22 * 12)
  })
})

describe('isContentOverflowing', () => {
  it('未溢出：测得高度小于等于折叠阈值时不折叠', () => {
    expect(isContentOverflowing(100, foldMaxHeightPx())).toBe(false)
    expect(isContentOverflowing(foldMaxHeightPx(), foldMaxHeightPx())).toBe(false)
  })

  it('实际溢出：测得高度超过折叠阈值时判定为溢出', () => {
    expect(isContentOverflowing(500, foldMaxHeightPx())).toBe(true)
  })

  it('包含长单行文本时仍按总高度判断，不依赖换行符——单行内容渲染出的 scrollHeight 一样会被判定溢出', () => {
    // 这里用一个"单行长文本在容器里换行后测得的 scrollHeight"的模拟值，代表
    // 浏览器实际渲染出的高度，而不是文本里 \n 的数量（这段文本本身没有 \n）。
    const measuredScrollHeightOfOneVeryLongLine = 320
    expect(isContentOverflowing(measuredScrollHeightOfOneVeryLongLine, foldMaxHeightPx())).toBe(true)
  })
})
