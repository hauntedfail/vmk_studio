import { MutableRefObject, useEffect, useRef } from "react";

export function useModalRef(
  open: boolean,
  closeOnOutsideClick?: boolean,
  allowCancel?: boolean
): MutableRefObject<HTMLDialogElement | null> {
  const ref = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;

    if (!open) {
      dialog.close();
      return;
    }

    if (!dialog.open) {
      dialog.showModal();
    }

    let active = true;
    const cleanups: Array<() => void> = [
      () => {
        active = false;
      },
    ];

    if (allowCancel !== undefined && !allowCancel) {
      const handleCancel = () => {
        // Reopen in a timeout so it runs after the modal has actually closed.
        setTimeout(() => {
          if (active && ref.current && !ref.current.open) {
            ref.current.showModal();
          }
        });
      };

      dialog.addEventListener("cancel", handleCancel);
      cleanups.push(() => {
        dialog.removeEventListener("cancel", handleCancel);
      });
    }

    if (closeOnOutsideClick) {
      const handleClickOutside = (e: MouseEvent) => {
        const target = e.target as HTMLDialogElement | null;
        if (!target) return;

        const { top, left, width, height } = target.getBoundingClientRect();
        const clickedInDialog =
          top <= e.clientY &&
          e.clientY <= top + height &&
          left <= e.clientX &&
          e.clientX <= left + width;

        if (!clickedInDialog) {
          target.close();
        }
      };

      document.addEventListener("mousedown", handleClickOutside);
      cleanups.push(() => {
        document.removeEventListener("mousedown", handleClickOutside);
      });
    }

    return () => {
      for (const cleanup of cleanups) {
        cleanup();
      }
    };
  }, [open, closeOnOutsideClick, allowCancel]);

  return ref;
}
