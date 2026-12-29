import { useEffect, type RefObject } from 'react';

/**
 * Горизонтальная прокрутка ленты колёсиком мыши на десктопе:
 * вертикальное колесо над лентой прокручивает её влево-вправо, а не всю страницу.
 * На тач-устройствах не вмешивается: там работает обычный свайп.
 */
export function useHorizontalWheel(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth + 1) return;
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      if (e.ctrlKey) return;
      const before = el.scrollLeft;
      el.scrollLeft += e.deltaY;
      if (el.scrollLeft !== before) e.preventDefault();
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [ref]);
}
