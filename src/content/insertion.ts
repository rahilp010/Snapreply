// src/content/insertion.ts
import { detectEditableElement, getLastSavedSelection } from './editable-detection';
import { copyToClipboard } from '../shared/utils/clipboard';
import { InsertResult } from '../shared/types';

function setNativeInputValue(
  el: HTMLInputElement | HTMLTextAreaElement,
  value: string
) {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
  if (descriptor?.set) {
    descriptor.set.call(el, value);
  } else {
    el.value = value;
  }
}

/**
 * Safely inserts text into the active or last-focused editable element.
 * STRICT SAFETY RULE: NEVER triggers Enter, submit buttons, form submissions, or auto-send!
 */
export async function insertTextSafely(text: string): Promise<InsertResult> {
  if (!text) {
    return { success: false, fallbackToCopy: false, reason: 'No text provided for insertion.' };
  }

  const target = detectEditableElement();

  // If no editable target or read-only, copy to clipboard
  if (!target.canInsert || !target.element) {
    await copyToClipboard(text);
    return {
      success: false,
      fallbackToCopy: true,
      reason: target.isReadOnly
        ? 'Field is read-only. Reply copied to clipboard instead!'
        : 'No editable field focused. Reply copied to clipboard instead!',
    };
  }

  const el = target.element;
  const saved = getLastSavedSelection(el);

  try {
    if (target.type === 'input' || target.type === 'textarea') {
      const inputEl = el as HTMLInputElement | HTMLTextAreaElement;
      inputEl.focus();

      const start =
        saved.inputSel?.start ?? inputEl.selectionStart ?? inputEl.value.length;
      const end =
        saved.inputSel?.end ?? inputEl.selectionEnd ?? inputEl.value.length;

      const val = inputEl.value || '';
      const nextVal = val.substring(0, start) + text + val.substring(end);

      setNativeInputValue(inputEl, nextVal);

      try {
        const caret = start + text.length;
        inputEl.setSelectionRange(caret, caret);
      } catch {
        // Some input types do not support setSelectionRange
      }

      // Dispatch standard InputEvent + change so React / Vue / Angular state updates cleanly
      inputEl.dispatchEvent(
        new InputEvent('input', {
          bubbles: true,
          cancelable: true,
          inputType: 'insertText',
          data: text,
        })
      );
      inputEl.dispatchEvent(new Event('change', { bubbles: true, cancelable: true }));

      return { success: true, fallbackToCopy: false };
    }

    if (target.type === 'contenteditable') {
      el.focus();

      const sel = window.getSelection();
      if (sel) {
        if (saved.range) {
          sel.removeAllRanges();
          sel.addRange(saved.range);
        } else if (!sel.rangeCount || !el.contains(sel.anchorNode)) {
          const range = document.createRange();
          range.selectNodeContents(el);
          range.collapse(false);
          sel.removeAllRanges();
          sel.addRange(range);
        }
      }

      // Use document.execCommand('insertText') for native browser undo history & rich editors
      const execSuccess = document.execCommand('insertText', false, text);

      if (!execSuccess) {
        if (sel && sel.rangeCount > 0) {
          const range = sel.getRangeAt(0);
          range.deleteContents();
          const textNode = document.createTextNode(text);
          range.insertNode(textNode);

          range.setStartAfter(textNode);
          range.setEndAfter(textNode);
          sel.removeAllRanges();
          sel.addRange(range);
        } else {
          el.appendChild(document.createTextNode(text));
        }
      }

      // Notify host page framework of content mutation
      el.dispatchEvent(
        new InputEvent('input', {
          bubbles: true,
          cancelable: true,
          inputType: 'insertText',
          data: text,
        })
      );
      return { success: true, fallbackToCopy: false };
    }
  } catch (err) {
    console.warn('[SnapReply] Insertion error, falling back to copy:', err);
  }

  // Graceful fallback to clipboard copy
  await copyToClipboard(text);
  return {
    success: false,
    fallbackToCopy: true,
    reason: 'Could not directly insert into this rich editor. Copied to clipboard!',
  };
}
