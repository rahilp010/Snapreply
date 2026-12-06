// src/content/editable-detection.ts

export type EditableType = 'input' | 'textarea' | 'contenteditable' | 'none';

export interface EditableTarget {
  element: HTMLElement | null;
  type: EditableType;
  isReadOnly: boolean;
  canInsert: boolean;
}

let lastEditableElement: HTMLElement | null = null;
let lastSelectionRange: Range | null = null;
let lastInputSelection: { element: HTMLElement; start: number; end: number } | null = null;
let trackerRegistered = false;

function isInsideSnapReplyHost(el: Node | null): boolean {
  if (!el) return false;
  const host = document.getElementById('snapreply-host');
  return Boolean(host && (el === host || host.contains(el)));
}

function captureCurrentEditableState(rawTarget?: EventTarget | null) {
  const candidate =
    (rawTarget instanceof HTMLElement ? rawTarget : null) ||
    (document.activeElement instanceof HTMLElement ? document.activeElement : null);

  if (!candidate || isInsideSnapReplyHost(candidate)) return;

  const analyzed = analyzeElement(candidate);
  if (!analyzed.canInsert || !analyzed.element) return;

  lastEditableElement = analyzed.element;

  if (analyzed.type === 'input' || analyzed.type === 'textarea') {
    const inputEl = analyzed.element as HTMLInputElement | HTMLTextAreaElement;
    if (typeof inputEl.selectionStart === 'number' && typeof inputEl.selectionEnd === 'number') {
      lastInputSelection = {
        element: inputEl,
        start: inputEl.selectionStart,
        end: inputEl.selectionEnd,
      };
    }
  } else if (analyzed.type === 'contenteditable') {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      const range = sel.getRangeAt(0);
      if (analyzed.element.contains(range.commonAncestorContainer)) {
        lastSelectionRange = range.cloneRange();
      }
    }
  }
}

/**
 * Tracks the last focused editable field on the host webpage so clicking
 * SnapReply's floating orb, popup, or overlay does not lose the target field.
 */
export function registerEditableFocusTracker(): void {
  if (trackerRegistered || typeof document === 'undefined') return;
  trackerRegistered = true;

  document.addEventListener(
    'focusin',
    (e) => captureCurrentEditableState(e.target),
    true
  );
  document.addEventListener(
    'mouseup',
    (e) => {
      if (!isInsideSnapReplyHost(e.target as Node | null)) {
        setTimeout(() => captureCurrentEditableState(e.target), 10);
      }
    },
    true
  );
  document.addEventListener(
    'keyup',
    (e) => {
      if (!isInsideSnapReplyHost(e.target as Node | null)) {
        captureCurrentEditableState(e.target);
      }
    },
    true
  );
}

export function getLastSavedSelection(el: HTMLElement): {
  range: Range | null;
  inputSel: { start: number; end: number } | null;
} {
  const range =
    lastSelectionRange && el.contains(lastSelectionRange.commonAncestorContainer)
      ? lastSelectionRange.cloneRange()
      : null;

  const inputSel =
    lastInputSelection && lastInputSelection.element === el
      ? { start: lastInputSelection.start, end: lastInputSelection.end }
      : null;

  return { range, inputSel };
}

/**
 * Identifies whether an element, the currently focused element, or the last focused
 * webpage editable field can safely accept text insertion.
 */
export function detectEditableElement(target?: Element | null): EditableTarget {
  const active = (target || document.activeElement) as HTMLElement | null;

  if (
    active &&
    active !== document.body &&
    active !== document.documentElement &&
    !isInsideSnapReplyHost(active)
  ) {
    const analyzed = analyzeElement(active);
    if (analyzed.canInsert) {
      return analyzed;
    }
  }

  // Try to find if active selection is inside a contenteditable on the host page
  const sel = window.getSelection();
  if (sel && sel.anchorNode && !isInsideSnapReplyHost(sel.anchorNode)) {
    const parent =
      sel.anchorNode instanceof HTMLElement
        ? sel.anchorNode
        : sel.anchorNode.parentElement;
    const editableParent = parent?.closest(
      '[contenteditable="true"], [role="textbox"], .ProseMirror, .public-DraftEditor-content, textarea, input'
    ) as HTMLElement | null;
    if (editableParent && !isInsideSnapReplyHost(editableParent)) {
      const analyzed = analyzeElement(editableParent);
      if (analyzed.canInsert) return analyzed;
    }
  }

  // Fallback to the last focused editable element on the host webpage
  if (lastEditableElement && lastEditableElement.isConnected && !isInsideSnapReplyHost(lastEditableElement)) {
    const analyzed = analyzeElement(lastEditableElement);
    if (analyzed.canInsert) {
      return analyzed;
    }
  }

  return { element: null, type: 'none', isReadOnly: false, canInsert: false };
}

function analyzeElement(el: HTMLElement): EditableTarget {
  // Input fields
  if (el instanceof HTMLInputElement) {
    const validTypes = ['text', 'search', 'email', 'url', 'tel', 'password'];
    if (validTypes.includes((el.type || 'text').toLowerCase())) {
      const isReadOnly = el.readOnly || el.disabled;
      return {
        element: el,
        type: 'input',
        isReadOnly,
        canInsert: !isReadOnly,
      };
    }
    return { element: el, type: 'none', isReadOnly: false, canInsert: false };
  }

  // Textareas
  if (el instanceof HTMLTextAreaElement) {
    const isReadOnly = el.readOnly || el.disabled;
    return {
      element: el,
      type: 'textarea',
      isReadOnly,
      canInsert: !isReadOnly,
    };
  }

  // ContentEditable / Rich text editors (check element and nearest editable ancestor)
  const editableRoot = (
    el.isContentEditable ||
    el.getAttribute('contenteditable') === 'true' ||
    el.getAttribute('role') === 'textbox' ||
    el.classList.contains('ProseMirror') ||
    el.classList.contains('public-DraftEditor-content')
      ? el
      : el.closest('[contenteditable="true"], [role="textbox"], .ProseMirror, .public-DraftEditor-content')
  ) as HTMLElement | null;

  if (editableRoot && !isInsideSnapReplyHost(editableRoot)) {
    const isReadOnly = editableRoot.getAttribute('aria-readonly') === 'true';
    return {
      element: editableRoot,
      type: 'contenteditable',
      isReadOnly,
      canInsert: !isReadOnly,
    };
  }

  return { element: el, type: 'none', isReadOnly: false, canInsert: false };
}
