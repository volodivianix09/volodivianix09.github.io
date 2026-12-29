import { useRef, type HTMLAttributes } from 'react';
import { useHorizontalWheel } from '../hooks/useHorizontalWheel';

type ChipRowProps = HTMLAttributes<HTMLDivElement>;

/**
 * Горизонтальная лента чипов: свайп на телефоне, колесо мыши и тонкий скроллбар на десктопе.
 */
export function ChipRow({ className = '', children, ...rest }: ChipRowProps) {
  const ref = useRef<HTMLDivElement>(null);
  useHorizontalWheel(ref);
  return (
    <div ref={ref} className={`chip-scroll ${className}`.trim()} {...rest}>
      {children}
    </div>
  );
}
