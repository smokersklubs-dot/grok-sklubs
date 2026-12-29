/**
 * Conversation épurée : au tactile, les actions d'un message viennent à l'appui long
 * (450 ms), pas en barre permanente sous chaque message (components/SimpleMode.css).
 * Un appui long sur un lien, un bouton ou une sélection de texte ne déclenche rien ;
 * un déplacement de plus de 12 px (défilement) annule. La souris n'est pas concernée :
 * le survol montre déjà les actions.
 */
import { useRef, useState } from "react";

export function useLongPressActions() {
  const [actionsSeq, setActionsSeq] = useState<number | null>(null);
  const press = useRef<{ timer?: number; x: number; y: number }>({ x: 0, y: 0 });
  const pressStart = (seq: number) => (e: React.PointerEvent) => {
    if (e.pointerType === "mouse") return;
    if ((e.target as Element).closest("button, a, input, textarea, select")) return;
    window.clearTimeout(press.current.timer);
    press.current = {
      x: e.clientX, y: e.clientY,
      timer: window.setTimeout(() => {
        if (!window.getSelection()?.toString()) setActionsSeq((v) => (v === seq ? null : seq));
      }, 450),
    };
  };
  const pressEnd = () => window.clearTimeout(press.current.timer);
  const pressMove = (e: React.PointerEvent) => {
    if (Math.hypot(e.clientX - press.current.x, e.clientY - press.current.y) > 12) pressEnd();
  };
  return { actionsSeq, pressStart, pressEnd, pressMove };
}
