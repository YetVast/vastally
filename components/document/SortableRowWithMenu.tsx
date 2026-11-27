"use client";

import { useEffect, useRef } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import styles from "./DocumentProcessing.module.css";
import { ArrowDown, ArrowUp, GripVertical, Trash2 } from "lucide-react";

interface SortableRowWithMenuProps {
  id: string;
  index: number;
  total: number;
  isMenuOpen: boolean;
  onToggleMenu: (id: string) => void;
  onCloseMenu: () => void;
  onDelete: (id: string) => void;
  onMoveUp?: (index: number) => void;
  onMoveDown?: (index: number) => void;
  wasDraggingRef: React.MutableRefObject<boolean>;
  dragLabel?: string;
  children: React.ReactNode;
}

/**
 * Sortable item container with a left-side drag handle supporting pointer/touch long-press
 * dragging and click-to-open context menu with Delete (never deleting on direct click).
 */
export function SortableRowWithMenu({
  id,
  index,
  total,
  isMenuOpen,
  onToggleMenu,
  onCloseMenu,
  onDelete,
  onMoveUp,
  onMoveDown,
  wasDraggingRef,
  dragLabel = "Drag to reorder or click for options",
  children,
}: SortableRowWithMenuProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id });

  const anchorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isMenuOpen) return;

    const handleOutsidePointerDown = (e: PointerEvent | MouseEvent) => {
      if (anchorRef.current && !anchorRef.current.contains(e.target as Node)) {
        onCloseMenu();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onCloseMenu();
      }
    };

    document.addEventListener("pointerdown", handleOutsidePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handleOutsidePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isMenuOpen, onCloseMenu]);

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`${styles.sortableItemWrapper} ${
        isDragging ? styles.sortableItemDragging : ""
      }`}
      data-sortable-id={id}
    >
      <div className={styles.dragHandleAnchor} ref={anchorRef}>
        <button
          type="button"
          className={styles.dragHandleButton}
          aria-label={dragLabel}
          aria-haspopup="menu"
          aria-expanded={isMenuOpen}
          title="Long-press & drag to reorder, or click for Delete menu"
          {...attributes}
          {...listeners}
          onClick={(e) => {
            e.stopPropagation();
            if (wasDraggingRef.current) {
              wasDraggingRef.current = false;
              return;
            }
            onToggleMenu(id);
          }}
        >
          <GripVertical size={18} />
        </button>

        {isMenuOpen && (
          <div className={styles.handleContextMenu} role="menu" aria-label="Row actions">
            {onMoveUp && (
              <button
                type="button"
                role="menuitem"
                className={styles.handleMenuItem}
                disabled={index <= 0}
                onClick={() => {
                  onMoveUp(index);
                  onCloseMenu();
                }}
              >
                <ArrowUp size={14} /> Move Up
              </button>
            )}
            {onMoveDown && (
              <button
                type="button"
                role="menuitem"
                className={styles.handleMenuItem}
                disabled={index >= total - 1}
                onClick={() => {
                  onMoveDown(index);
                  onCloseMenu();
                }}
              >
                <ArrowDown size={14} /> Move Down
              </button>
            )}
            <button
              type="button"
              role="menuitem"
              className={`${styles.handleMenuItem} ${styles.handleMenuItemDanger}`}
              onClick={() => {
                onCloseMenu();
                onDelete(id);
              }}
            >
              <Trash2 size={14} /> Delete
            </button>
          </div>
        )}
      </div>

      <div className={styles.sortableContent}>{children}</div>
    </div>
  );
}
