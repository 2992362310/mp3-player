import { watch, onBeforeUnmount, type Ref } from 'vue';

/**
 * 弹窗无障碍辅助：
 * - 打开时把焦点移入弹窗内第一个可聚焦元素
 * - 关闭时把焦点归还给触发元素
 * - 统一的 ESC 关闭（capture 阶段拦截，避免冒泡触发全局快捷键）
 */
export function useModalA11y(
  open: Ref<boolean>,
  panel: Ref<HTMLElement | null>,
  onClose: () => void,
) {
  let previouslyFocused: HTMLElement | null = null;

  function onKeydown(e: KeyboardEvent) {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    onClose();
  }

  watch(open, (value) => {
    if (value) {
      previouslyFocused = document.activeElement as HTMLElement | null;
      window.addEventListener('keydown', onKeydown, true);
      requestAnimationFrame(() => {
        const target =
          panel.value?.querySelector<HTMLElement>('input, button, [tabindex]') ??
          panel.value;
        target?.focus();
      });
    } else {
      window.removeEventListener('keydown', onKeydown, true);
      previouslyFocused?.focus?.();
      previouslyFocused = null;
    }
  });

  onBeforeUnmount(() => {
    window.removeEventListener('keydown', onKeydown, true);
  });
}
