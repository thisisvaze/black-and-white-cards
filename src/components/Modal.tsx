import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { motion } from 'motion/react';

interface ModalProps {
  className: string;
  titleId: string;
  onClose: () => void;
  children: ReactNode;
}

export function Modal({ className, titleId, onClose, children }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    // Read the title first. Don't preselect an action such as Leave or Shuffle.
    const title = document.getElementById(titleId)!;
    title.tabIndex = -1;
    title.autofocus = true;
    dialog.showModal();
    if (document.activeElement !== title) title.focus({ preventScroll: true });
    return () => dialog.close();
  }, [titleId]);

  return (
    <dialog
      className={className}
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        // Escape in the face picker should return to the underlying Settings.
        event.stopPropagation();
        onClose();
      }}
    >
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18, ease: 'easeOut' }}
      >
        {children}
      </motion.div>
    </dialog>
  );
}
