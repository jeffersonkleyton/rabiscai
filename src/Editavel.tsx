import { useEffect, useRef } from 'react';

type Props = { valor: string; className?: string; onConfirmar: (texto: string) => void; onTab?: () => void };

export function Editavel({ valor, className, onConfirmar, onTab }: Props) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current!;
    el.innerText = valor;
    el.focus();
    const selecao = window.getSelection();
    selecao?.selectAllChildren(el);
  }, []);

  return (
    <div
      ref={ref}
      className={`editavel nodrag nopan nowheel ${className ?? ''}`}
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      onBlur={(e) => onConfirmar(e.currentTarget.innerText.replace(/\n+$/, ''))}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Tab' && onTab && !e.shiftKey) {
          e.preventDefault();
          e.currentTarget.blur();
          // Depois que o texto confirmado chegar ao React Flow.
          requestAnimationFrame(onTab);
          return;
        }
        if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey)) {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
    />
  );
}
