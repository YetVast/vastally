"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import {
  closestCenter,
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowDown, ArrowUp, GripVertical, Trash2 } from "lucide-react";
import { useCloseOnOutsideClick } from "@/lib/ui/useDismiss";
import styles from "./DocumentProcessing.module.css";

interface RowMenuProps {
  isFirst: boolean;
  isLast: boolean;
  onMove: (steps: 1 | -1) => void;
  onDelete: () => void;
}

/** What can be done with a row without dragging it, also from the keyboard. */
export function RowMenu({ isFirst, isLast, onMove, onDelete }: RowMenuProps) {
  return (
    <div className={styles.handleContextMenu} role="menu" aria-label="Row actions">
      <button
        type="button"
        role="menuitem"
        className={styles.handleMenuItem}
        disabled={isFirst}
        onClick={() => onMove(-1)}
      >
        <ArrowUp size={14} /> Move Up
      </button>
      <button
        type="button"
        role="menuitem"
        className={styles.handleMenuItem}
        disabled={isLast}
        onClick={() => onMove(1)}
      >
        <ArrowDown size={14} /> Move Down
      </button>
      <button
        type="button"
        role="menuitem"
        className={`${styles.handleMenuItem} ${styles.handleMenuItemDanger}`}
        onClick={onDelete}
      >
        <Trash2 size={14} /> Delete
      </button>
    </div>
  );
}

interface SortableRowProps {
  id: string;
  isMenuOpen: boolean;
  onHandleClick: () => void;
  onCloseMenu: () => void;
  menu: ReactNode;
  children: ReactNode;
}

function SortableRow(props: SortableRowProps) {
  const { id, isMenuOpen, onHandleClick, onCloseMenu, menu, children } = props;
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
  });
  const anchorRef = useCloseOnOutsideClick(isMenuOpen, onCloseMenu);
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`${styles.sortableItemWrapper} ${isDragging ? styles.sortableItemDragging : ""}`}
    >
      <div className={styles.dragHandleAnchor} ref={anchorRef}>
        <button
          type="button"
          className={styles.dragHandleButton}
          title="Long-press & drag to reorder, or click for Delete menu"
          {...attributes}
          {...listeners}
          aria-label="Drag to reorder or click for options"
          aria-haspopup="menu"
          aria-expanded={isMenuOpen}
          onClick={onHandleClick}
        >
          <GripVertical size={18} />
        </button>
        {isMenuOpen && menu}
      </div>
      <div className={styles.sortableContent}>{children}</div>
    </div>
  );
}

interface SortableListProps<Item extends { id: string }> {
  items: Item[];
  className: string;
  /** Short text that stands for a row while it is dragged. */
  describe: (item: Item) => string;
  onChange: (change: (items: Item[]) => Item[]) => void;
  children: (item: Item, index: number) => ReactNode;
}

/** Rows that can be dragged by their handle; a click on the handle opens a menu instead. */
export function SortableList<Item extends { id: string }>(props: SortableListProps<Item>) {
  const { items, className, describe, onChange, children } = props;
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  /** The browser reports a click at the end of a drag as well. */
  const wasDragged = useRef(false);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 6 } })
  );

  const moveTo = (id: string, findTarget: (index: number, items: Item[]) => number) =>
    onChange((current) => {
      const from = current.findIndex((item) => item.id === id);
      const to = findTarget(from, current);
      return from >= 0 && to >= 0 && to < current.length ? arrayMove(current, from, to) : current;
    });

  const endDrag = (event?: DragEndEvent) => {
    setDraggedId(null);
    setTimeout(() => {
      wasDragged.current = false;
    }, 0);
    const targetId = event?.over?.id;
    if (!event || !targetId || targetId === event.active.id) return;
    moveTo(String(event.active.id), (_from, current) =>
      current.findIndex((item) => item.id === targetId)
    );
  };

  const dragged = items.find((item) => item.id === draggedId);
  const closeMenu = () => setOpenMenuId(null);
  const id = useId();
  return (
    <DndContext
      // Otherwise the numbers it counts up by itself differ between the server and the browser.
      id={id}
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={(event) => {
        wasDragged.current = true;
        closeMenu();
        setDraggedId(String(event.active.id));
      }}
      onDragEnd={endDrag}
      onDragCancel={() => endDrag()}
    >
      <SortableContext items={items} strategy={verticalListSortingStrategy}>
        <div className={className}>
          {items.map((item, index) => (
            <SortableRow
              key={item.id}
              id={item.id}
              isMenuOpen={openMenuId === item.id}
              onCloseMenu={closeMenu}
              onHandleClick={() => {
                if (!wasDragged.current) setOpenMenuId(openMenuId === item.id ? null : item.id);
              }}
              menu={
                <RowMenu
                  isFirst={index === 0}
                  isLast={index === items.length - 1}
                  onMove={(steps) => {
                    closeMenu();
                    moveTo(item.id, (from) => from + steps);
                  }}
                  onDelete={() => {
                    closeMenu();
                    onChange((current) => current.filter((other) => other.id !== item.id));
                  }}
                />
              }
            >
              {children(item, index)}
            </SortableRow>
          ))}
        </div>
      </SortableContext>
      <DragOverlay>
        {dragged && (
          <div className={styles.sortableOverlay}>
            <GripVertical size={18} />
            <span>{describe(dragged)}</span>
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}
