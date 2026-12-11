import { isInsideNativeShell } from "@/lib/native-shell/native-shell";

const BROWSER_NAVIGATION_EDGE_PX = 24;

export function browserNavigationEdgeGuardPx(): number {
  return isInsideNativeShell() ? 0 : BROWSER_NAVIGATION_EDGE_PX;
}

export function findTouchById(touches: TouchList, id: number): Touch | null {
  for (let index = 0; index < touches.length; index += 1) {
    const touch = touches.item(index);
    if (touch?.identifier === id) return touch;
  }
  return null;
}

type ActiveTouchTracker = {
  ids: Set<number>;
  suspectIds: Set<number>;
  lastStartEvent: TouchEvent | null;
  lastStartResult: Touch | null;
};

const activeTouchTrackers = new WeakMap<Document, ActiveTouchTracker>();

function getActiveTouchTracker(doc: Document): ActiveTouchTracker {
  const existing = activeTouchTrackers.get(doc);
  if (existing !== undefined) return existing;

  const tracker: ActiveTouchTracker = {
    ids: new Set(),
    suspectIds: new Set(),
    lastStartEvent: null,
    lastStartResult: null,
  };
  activeTouchTrackers.set(doc, tracker);

  const view = doc.defaultView ?? window;
  const markIdsSuspect = () => {
    for (const id of tracker.ids) tracker.suspectIds.add(id);
    tracker.ids.clear();
    tracker.lastStartEvent = null;
    tracker.lastStartResult = null;
  };
  const onTouchMove = (event: TouchEvent) => {
    if (tracker.suspectIds.size === 0) return;
    for (let index = 0; index < event.changedTouches.length; index += 1) {
      const touch = event.changedTouches.item(index);
      if (touch !== null && tracker.suspectIds.delete(touch.identifier)) {
        tracker.ids.add(touch.identifier);
      }
    }
  };
  const onTouchEnd = (event: TouchEvent) => {
    for (let index = 0; index < event.changedTouches.length; index += 1) {
      const touch = event.changedTouches.item(index);
      if (touch !== null) {
        tracker.ids.delete(touch.identifier);
        tracker.suspectIds.delete(touch.identifier);
      }
    }
    if (event.touches.length === 0) {
      tracker.ids.clear();
      tracker.suspectIds.clear();
    }
    tracker.lastStartEvent = null;
    tracker.lastStartResult = null;
  };
  const onVisibilityChange = () => {
    if (doc.visibilityState === "hidden") markIdsSuspect();
  };

  view.addEventListener("touchmove", onTouchMove, {
    capture: true,
    passive: true,
  });
  view.addEventListener("touchend", onTouchEnd, {
    capture: true,
    passive: true,
  });
  view.addEventListener("touchcancel", onTouchEnd, {
    capture: true,
    passive: true,
  });
  view.addEventListener("resize", markIdsSuspect, { passive: true });
  view.addEventListener("blur", markIdsSuspect);
  doc.addEventListener("visibilitychange", onVisibilityChange);

  return tracker;
}

export function resolveSingleStartTouch(event: TouchEvent): Touch | null {
  const doc =
    event.target instanceof Node && event.target.ownerDocument !== null
      ? event.target.ownerDocument
      : document;
  const tracker = getActiveTouchTracker(doc);
  if (tracker.lastStartEvent === event) {
    return tracker.lastStartResult;
  }

  if (tracker.ids.size > 0) {
    for (const id of tracker.ids) {
      if (findTouchById(event.touches, id) === null) tracker.ids.delete(id);
    }
  }
  if (tracker.suspectIds.size > 0) {
    for (const id of tracker.suspectIds) {
      if (findTouchById(event.touches, id) === null) {
        tracker.suspectIds.delete(id);
      }
    }
  }

  let result: Touch | null = null;
  if (event.touches.length === 1) {
    result = event.touches.item(0);
  } else if (event.touches.length > 1 && event.changedTouches.length === 1) {
    const started = event.changedTouches.item(0);
    if (started !== null) {
      let hasOtherLiveTouch = false;
      for (let index = 0; index < event.touches.length; index += 1) {
        const touch = event.touches.item(index);
        if (
          touch !== null &&
          touch.identifier !== started.identifier &&
          tracker.ids.has(touch.identifier)
        ) {
          hasOtherLiveTouch = true;
          break;
        }
      }
      if (!hasOtherLiveTouch) {
        result = started;
      }
    }
  }

  if (event.changedTouches.length > 0) {
    for (let index = 0; index < event.changedTouches.length; index += 1) {
      const touch = event.changedTouches.item(index);
      if (touch !== null) tracker.ids.add(touch.identifier);
    }
  } else if (result !== null) {
    tracker.ids.add(result.identifier);
  }

  tracker.lastStartEvent = event;
  tracker.lastStartResult = result;
  return result;
}

export function isHorizontallyScrollableElement(element: Element): boolean {
  const view = element.ownerDocument.defaultView;
  if (view === null || !(element instanceof view.HTMLElement)) return false;
  const overflowX = view.getComputedStyle(element).overflowX;
  return (
    (overflowX === "auto" ||
      overflowX === "scroll" ||
      overflowX === "overlay") &&
    element.scrollWidth > element.clientWidth + 1
  );
}

export function hasTextSelectionWithin(root: Element): boolean {
  const selection = root.ownerDocument.getSelection();
  if (selection === null || selection.isCollapsed) return false;
  return (
    (selection.anchorNode !== null && root.contains(selection.anchorNode)) ||
    (selection.focusNode !== null && root.contains(selection.focusNode))
  );
}

export function listenToGesture<K extends keyof GlobalEventHandlersEventMap>(
  origin: EventTarget | null,
  type: K,
  listener: (event: GlobalEventHandlersEventMap[K]) => void,
  options?: AddEventListenerOptions,
): () => void {
  let lastEvent: Event | null = null;
  const handle = (event: GlobalEventHandlersEventMap[K]) => {
    if (event === lastEvent) return;
    lastEvent = event;
    listener(event);
  };
  const targets: GlobalEventHandlers[] = [window];
  if (origin instanceof HTMLElement || origin instanceof SVGElement) {
    targets.push(origin);
  }
  for (const target of targets) {
    target.addEventListener(type, handle, options);
  }
  return () => {
    for (const target of targets) {
      target.removeEventListener(type, handle, options);
    }
  };
}
