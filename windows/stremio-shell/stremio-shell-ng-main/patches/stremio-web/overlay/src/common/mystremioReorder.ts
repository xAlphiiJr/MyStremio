// MyStremio: sort a vertical list by dragging. Used by Settings > Content and, through
// window.__mystremioReorder, by the addon manager (custom_addon_manager.js).
//
// Markup: every row carries data-key and holds one focusable [data-handle]. With a mouse the whole row can
// be dragged, with touch only the handle (the rest scrolls). Keyboard: Enter on the handle picks the row up,
// the arrow keys move it, Enter or Escape puts it down.

type OnMove = (from: number, to: number) => void;

const EASE = 'cubic-bezier(0.2, 0.7, 0.2, 1)';
const START_DISTANCE = 4;
const EDGE = 48;
const CONTROLS = 'button, input, a, [role="switch"], [role="checkbox"]';

const scrollerOf = (element: HTMLElement) => {
    for (let parent: HTMLElement | null = element; parent; parent = parent.parentElement) {
        if (parent.scrollHeight > parent.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(parent).overflowY)) return parent;
    }
    return null;
};

const attachReorder = (list: HTMLElement, onMove: OnMove) => {
    const rows = () => Array.from(list.children).filter((row): row is HTMLElement => row instanceof HTMLElement && row.dataset.key !== undefined);
    let cancelDrag: (() => void) | null = null;
    let pickedKey: string | null = null;
    let moving = false;

    const onPointerDown = (event: PointerEvent) => {
        const target = event.target as HTMLElement;
        const handle = target.closest('[data-handle]');
        if (cancelDrag || event.button !== 0 || !event.isPrimary) return;
        if (!handle && (event.pointerType !== 'mouse' || target.closest(CONTROLS))) return;
        const items = rows();
        const from = items.findIndex((row) => row.contains(target));
        if (from < 0 || items.length < 2) return;

        const row = items[from];
        const scroller = scrollerOf(list);
        const boxes = items.map((item) => item.getBoundingClientRect());
        const step = from + 1 < boxes.length ? boxes[from + 1].top - boxes[from].top : boxes[from].bottom - boxes[from - 1].bottom;
        const startScroll = scroller?.scrollTop ?? 0;
        const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
        const transition = reduced ? 'none' : `translate 200ms ${EASE}`;
        let pointerY = event.clientY;
        let to = from;
        let frame = 0;

        const update = () => {
            const first = boxes[0].top - boxes[from].top;
            const last = boxes[boxes.length - 1].bottom - boxes[from].bottom;
            const moved = pointerY - event.clientY + (scroller?.scrollTop ?? 0) - startScroll;
            const offset = Math.min(last, Math.max(first, moved));
            const top = boxes[from].top + offset;
            const bottom = boxes[from].bottom + offset;
            to = from;
            boxes.forEach((box, index) => {
                const middle = (box.top + box.bottom) / 2;
                if (index < from && top < middle) to = Math.min(to, index);
                if (index > from && bottom > middle) to = Math.max(to, index);
            });
            row.style.translate = `0 ${offset}px`;
            items.forEach((item, index) => {
                if (index === from) return;
                const shift = index > from && index <= to ? -step : index < from && index >= to ? step : 0;
                item.style.translate = `0 ${shift}px`;
            });
        };

        // Keeps scrolling while the pointer rests near the edge it was dragged towards.
        const autoScroll = () => {
            if (scroller) {
                const area = scroller.getBoundingClientRect();
                const above = area.top + EDGE - pointerY;
                const below = pointerY - (area.bottom - EDGE);
                const speed = above > 0 && pointerY < event.clientY ? -above : below > 0 && pointerY > event.clientY ? below : 0;
                if (speed) {
                    scroller.scrollTop += Math.max(-EDGE, Math.min(EDGE, speed)) / 4;
                    update();
                }
            }
            frame = requestAnimationFrame(autoScroll);
        };

        const clear = () => {
            items.forEach((item) => {
                item.style.transition = 'none';
                item.style.translate = '';
                delete item.dataset.dragging;
            });
            delete list.dataset.reordering;
            requestAnimationFrame(() => items.forEach((item) => {
                item.style.transition = '';
            }));
            cancelDrag = null;
        };

        const stopListening = () => {
            cancelAnimationFrame(frame);
            window.removeEventListener('pointermove', onPointerMove);
            window.removeEventListener('pointerup', onPointerUp);
            window.removeEventListener('pointercancel', onCancel);
            window.removeEventListener('keydown', onEscape, true);
        };

        const onPointerMove = (moveEvent: PointerEvent) => {
            if (moveEvent.pointerId !== event.pointerId) return;
            pointerY = moveEvent.clientY;
            if (!frame) {
                if (Math.abs(pointerY - event.clientY) < START_DISTANCE) return;
                items.forEach((item) => {
                    item.style.transition = item === row ? 'none' : transition;
                });
                row.dataset.dragging = 'true';
                list.dataset.reordering = 'true';
                frame = requestAnimationFrame(autoScroll);
            }
            update();
        };

        // The row glides into its slot first, then the list takes the new order in the same frame.
        const settle = (target: number) => {
            stopListening();
            if (!frame) {
                cancelDrag = null;
                return;
            }
            const offset = target > from ? boxes[target].bottom - boxes[from].bottom : boxes[target].top - boxes[from].top;
            row.style.transition = transition;
            row.style.translate = `0 ${offset}px`;
            window.setTimeout(() => {
                clear();
                if (target !== from && list.isConnected) onMove(from, target);
            }, reduced ? 0 : 200);
        };

        const onPointerUp = (upEvent: PointerEvent) => {
            if (upEvent.pointerId !== event.pointerId) return;
            if (frame) {
                // The click after a drag is not meant for whatever lies under the pointer.
                const swallow = (clickEvent: Event) => clickEvent.stopImmediatePropagation();
                window.addEventListener('click', swallow, true);
                window.setTimeout(() => window.removeEventListener('click', swallow, true), 0);
            }
            settle(to);
        };

        const onCancel = () => {
            stopListening();
            clear();
        };

        const onEscape = (keyEvent: KeyboardEvent) => {
            if (keyEvent.key !== 'Escape' || !frame) return;
            keyEvent.preventDefault();
            keyEvent.stopImmediatePropagation();
            onCancel();
        };

        cancelDrag = onCancel;
        window.addEventListener('pointermove', onPointerMove);
        window.addEventListener('pointerup', onPointerUp);
        window.addEventListener('pointercancel', onCancel);
        window.addEventListener('keydown', onEscape, true);
    };

    const pick = (key: string | null) => {
        pickedKey = key;
        rows().forEach((row) => {
            if (row.dataset.key === key) row.dataset.picked = 'true';
            else delete row.dataset.picked;
            row.querySelector('[data-handle]')?.setAttribute('aria-pressed', String(row.dataset.key === key));
        });
    };

    const onKeyDown = (event: KeyboardEvent) => {
        const handle = (event.target as HTMLElement).closest('[data-handle]');
        const items = rows();
        const from = items.findIndex((row) => handle && row.contains(handle));
        if (from < 0) return;
        const key = items[from].dataset.key as string;
        const picked = pickedKey === key;
        if (event.key === 'Enter' || event.key === ' ') {
            pick(picked ? null : key);
        } else if (picked && event.key === 'Escape') {
            pick(null);
        } else if (picked && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
            const to = from + (event.key === 'ArrowUp' ? -1 : 1);
            if (to >= 0 && to < items.length) {
                moving = true;
                onMove(from, to);
                // The list renders the new order first, which can drop the focus.
                requestAnimationFrame(() => {
                    pick(key);
                    const moved = rows().find((row) => row.dataset.key === key);
                    moved?.querySelector<HTMLElement>('[data-handle]')?.focus({ preventScroll: true });
                    moved?.scrollIntoView({ block: 'nearest' });
                    moving = false;
                });
            }
        } else {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
    };

    const onFocusOut = () => {
        if (pickedKey !== null && !moving) pick(null);
    };

    list.addEventListener('pointerdown', onPointerDown);
    list.addEventListener('keydown', onKeyDown);
    list.addEventListener('focusout', onFocusOut);
    return () => {
        cancelDrag?.();
        list.removeEventListener('pointerdown', onPointerDown);
        list.removeEventListener('keydown', onKeyDown);
        list.removeEventListener('focusout', onFocusOut);
    };
};

(window as any).__mystremioReorder = attachReorder;

export default attachReorder;
