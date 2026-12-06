// src/shared/components/CustomControls.tsx
import React, { useState, useRef, useEffect } from 'react';
import { ChevronDown, Check, Search } from 'lucide-react';

export interface SelectOption {
  value: string;
  label: string;
}

interface SelectPickerProps {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  searchable?: boolean;
  size?: 'sm' | 'md';
  align?: 'left' | 'right';
  className?: string;
  menuClassName?: string;
}

/**
 * Custom Obsidian Glass SelectPicker matching SnapReply's UI.
 * Works seamlessly in both standard DOM and Shadow DOM.
 */
export const SelectPicker: React.FC<SelectPickerProps> = ({
  value,
  onChange,
  options,
  placeholder = 'Select...',
  searchable = false,
  size = 'md',
  align = 'left',
  className = '',
  menuClassName = '',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const selectedOption = options.find((opt) => opt.value === value);

  const filteredOptions =
    searchable && query.trim()
      ? options.filter(
          (opt) =>
            opt.label.toLowerCase().includes(query.toLowerCase()) ||
            opt.value.toLowerCase().includes(query.toLowerCase())
        )
      : options;

  useEffect(() => {
    if (!isOpen) {
      setQuery('');
      return;
    }

    if (searchable) {
      setTimeout(() => searchInputRef.current?.focus(), 20);
    }

    const handleOutside = (e: MouseEvent) => {
      const targetNode = (e.composedPath?.()[0] || e.target) as Node | null;
      if (containerRef.current && targetNode && !containerRef.current.contains(targetNode)) {
        setIsOpen(false);
      }
    };

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [isOpen, searchable]);

  const triggerClasses =
    size === 'sm'
      ? 'h-6 px-2.5 rounded-full text-[11px] gap-1.5 bg-white/[0.06] border-white/[0.12] hover:bg-white/[0.11]'
      : 'h-9 px-3.5 rounded-2xl text-xs gap-2 bg-black/75 border-white/12 hover:border-white/25 w-full';

  return (
    <div ref={containerRef} className={`relative ${size === 'md' ? 'w-full' : 'inline-block'} ${className}`}>
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className={`border flex items-center justify-between text-white font-medium transition-all duration-200 cursor-pointer select-none ${triggerClasses} ${
          isOpen ? 'border-white/35 bg-white/[0.12]' : ''
        }`}
      >
        <span className="truncate text-left">
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <ChevronDown
          className={`shrink-0 text-white/50 transition-transform duration-200 ${
            size === 'sm' ? 'w-3 h-3' : 'w-3.5 h-3.5'
          } ${isOpen ? 'rotate-180 text-white' : ''}`}
        />
      </button>

      {/* Animated Obsidian Glass Popover */}
      <div
        className={`absolute z-[100] mt-1.5 p-1.5 bg-[#0d0d13]/95 backdrop-blur-xl border border-white/15 rounded-2xl shadow-[0_20px_50px_rgba(0,0,0,0.9)] transition-all duration-200 ease-out ${
          align === 'right' ? 'right-0 origin-top-right' : 'left-0 origin-top-left'
        } ${size === 'sm' ? 'min-w-[165px]' : 'w-full min-w-[210px]'} ${
          isOpen
            ? 'opacity-100 scale-100 translate-y-0 pointer-events-auto'
            : 'opacity-0 scale-95 -translate-y-1 pointer-events-none'
        } ${menuClassName}`}
      >
        {searchable && (
          <div className="relative mb-1.5">
            <Search className="w-3 h-3 text-white/40 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search..."
              className="w-full text-[11px] pl-7 pr-2.5 py-1.5 rounded-xl bg-white/[0.06] border border-white/10 text-white placeholder:text-white/35 focus:outline-hidden focus:border-white/25"
            />
          </div>
        )}

        <div className="max-h-48 overflow-y-auto sr-thin-scroll space-y-0.5 pr-0.5">
          {filteredOptions.length === 0 ? (
            <div className="px-2.5 py-2 text-[11px] text-white/40 text-center">
              No matches found
            </div>
          ) : (
            filteredOptions.map((opt) => {
              const isSelected = opt.value === value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    onChange(opt.value);
                    setIsOpen(false);
                  }}
                  className={`w-full text-left px-2.5 py-1.5 text-xs rounded-xl flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-white text-black font-semibold'
                      : 'text-white/80 hover:bg-white/10 hover:text-white font-medium'
                  }`}
                >
                  <span className="truncate">{opt.label}</span>
                  {isSelected && <Check className="w-3 h-3 text-black shrink-0" />}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

interface ToggleSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  ariaLabel?: string;
}

/**
 * Custom Obsidian Glass Toggle Switch replacing native browser checkboxes
 */
export const ToggleSwitch: React.FC<ToggleSwitchProps> = ({
  checked,
  onChange,
  ariaLabel,
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    onClick={() => onChange(!checked)}
    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-all duration-200 cursor-pointer mt-0.5 ${
      checked
        ? 'bg-white border-white shadow-[0_0_12px_rgba(255,255,255,0.22)]'
        : 'bg-white/[0.08] border-white/15 hover:bg-white/[0.14]'
    }`}
  >
    <span
      className={`inline-block h-3.5 w-3.5 rounded-full transition-transform duration-200 ${
        checked ? 'translate-x-[18px] bg-black' : 'translate-x-[2px] bg-white/60'
      }`}
    />
  </button>
);
