"use client";

import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { prefersReducedMotion } from '../../utils/motionPrefs';
import './dock.css';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const DEFAULT_MAGNIFICATION = 78;
const DEFAULT_DISTANCE = 130;
const DEFAULT_SIZE = 54;

export type DockProps = {
  children: React.ReactNode;
  className?: string;
  distance?: number;
  magnification?: number;
  panelHeight?: number;
  direction?: 'top' | 'middle' | 'bottom';
  spring?: Record<string, unknown>;
};

export type DockIconProps = {
  size?: number;
  magnification?: number;
  distance?: number;
  className?: string;
  children: React.ReactNode;
  onClick?: (e?: React.MouseEvent) => void;
  active?: boolean;
} & React.HTMLAttributes<HTMLDivElement>;

export type DockLabelProps = {
  className?: string;
  children: React.ReactNode;
};

type MouseListener = (x: number) => void;

export type DockContextType = {
  subscribeMouseX: (fn: MouseListener) => () => void;
  distance: number;
  magnification: number;
  direction: 'top' | 'middle' | 'bottom';
};

const DockContext = createContext<DockContextType | undefined>(undefined);

function useDock() {
  const context = useContext(DockContext);
  if (!context) {
    throw new Error('useDock must be used within a DockProvider');
  }
  return context;
}

interface DockItemContextType {
  isHovered: boolean;
}

const DockItemContext = createContext<DockItemContextType | null>(null);

function useDockItem() {
  return useContext(DockItemContext);
}

export const Dock = React.forwardRef<HTMLDivElement, DockProps>(
  (
    {
      children,
      className,
      distance = DEFAULT_DISTANCE,
      magnification = DEFAULT_MAGNIFICATION,
      direction = 'middle',
    },
    ref
  ) => {
    const listenersRef = useRef<Set<MouseListener>>(new Set());

    const subscribeMouseX = React.useCallback((fn: MouseListener) => {
      listenersRef.current.add(fn);
      return () => {
        listenersRef.current.delete(fn);
      };
    }, []);

    const notify = (x: number) => {
      listenersRef.current.forEach((fn) => fn(x));
    };

    const directionClass = {
      top: 'items-start',
      middle: 'items-center',
      bottom: 'items-end',
    }[direction] || 'items-center';

    return (
      <DockContext.Provider value={{ subscribeMouseX, distance, magnification, direction }}>
        <div
          ref={ref}
          onPointerMove={(e) => {
            if (e.pointerType === 'mouse' && !prefersReducedMotion()) notify(e.clientX);
          }}
          onPointerLeave={() => notify(Infinity)}
          className={cn(
            'dock dock-container relative flex flex-row w-max mx-auto justify-center gap-3 bg-transparent border-none shadow-none pointer-events-auto',
            directionClass,
            className
          )}
          style={{ background: 'transparent', backgroundColor: 'transparent' }}
          role="toolbar"
          aria-label="Application dock"
        >
          {children}
        </div>
      </DockContext.Provider>
    );
  }
);
Dock.displayName = 'Dock';

export const DockItem = React.forwardRef<HTMLDivElement, DockIconProps>(
  (
    {
      children,
      className,
      onClick,
      active,
      size = DEFAULT_SIZE,
      magnification: overrideMagnification,
      distance: overrideDistance,
      ...props
    },
    forwardedRef
  ) => {
    const innerRef = useRef<HTMLDivElement>(null);
    const ref = (forwardedRef as React.RefObject<HTMLDivElement>) || innerRef;
    const { distance: defaultDist, magnification: defaultMag, subscribeMouseX } = useDock();
    const [isHovered, setIsHovered] = useState(false);

    const distance = overrideDistance ?? defaultDist;
    const magnification = overrideMagnification ?? defaultMag;

    useEffect(() => {
      const el = ref.current;
      if (!el) return;
      gsap.set(el, { width: size, height: size });

      return subscribeMouseX((mouseX) => {
        const node = ref.current;
        if (!node) return;
        let target = size;
        if (Number.isFinite(mouseX) && !prefersReducedMotion()) {
          const rect = node.getBoundingClientRect();
          const dist = Math.abs(mouseX - (rect.left + rect.width / 2));
          if (dist < distance) {
            const ratio = 1 - dist / distance;
            target = size + (magnification - size) * ratio;
          }
        }
        gsap.to(node, {
          width: target,
          height: target,
          duration: prefersReducedMotion() ? 0 : 0.22,
          ease: 'power3.out',
          overwrite: 'auto',
        });
      });
    }, [distance, magnification, ref, size, subscribeMouseX]);

    return (
      <DockItemContext.Provider value={{ isHovered }}>
        <div
          ref={ref}
          style={{ width: size, height: size, touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent' }}
          onPointerEnter={(e) => { if (e.pointerType === 'mouse') setIsHovered(true); }}
          onPointerLeave={() => setIsHovered(false)}
          onFocus={(e) => { if (e.currentTarget.matches(':focus-visible')) setIsHovered(true); }}
          onBlur={() => setIsHovered(false)}
          className={cn(
            'dock-item relative flex aspect-square cursor-pointer items-center justify-center select-none rounded-full transition-colors',
            active && 'dock-item-active',
            className
          )}
          tabIndex={0}
          role="button"
          aria-haspopup="true"
          onClick={onClick}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onClick?.();
            }
          }}
          {...props}
        >
          {children}
        </div>
      </DockItemContext.Provider>
    );
  }
);
DockItem.displayName = 'DockItem';

export const DockIcon = React.forwardRef<HTMLDivElement, DockIconProps>((props, ref) => {
  const itemContext = useDockItem();
  if (itemContext) {
    const { children, className, size: _s, magnification: _m, distance: _d, active: _a, ...rest } = props;
    return (
      <div
        ref={ref}
        className={cn('dock-icon flex items-center justify-center w-full h-full pointer-events-none', className)}
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '100%', height: '100%', pointerEvents: 'none' }}
        {...rest}
      >
        {children}
      </div>
    );
  }
  return <DockItem ref={ref} {...props} />;
});
DockIcon.displayName = 'DockIcon';

export function DockLabel({ children, className }: DockLabelProps) {
  const itemContext = useDockItem();
  const isHovered = Boolean(itemContext?.isHovered);

  if (!isHovered) return null;

  return (
    <div
      style={{
        position: 'absolute',
        bottom: 'calc(100% + 12px)',
        left: '50%',
        transform: 'translateX(-50%)',
        pointerEvents: 'none',
        zIndex: 999999,
        whiteSpace: 'nowrap',
        backgroundColor: '#000000',
        color: '#ffffff',
        border: '1px solid rgba(255, 255, 255, 0.25)',
        boxShadow: '0 8px 24px rgba(0, 0, 0, 0.75)',
        borderRadius: '6px',
        padding: '4px 10px',
        fontSize: '11px',
        fontWeight: 500,
        letterSpacing: '0.01em',
        fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      }}
      className={className}
      role="tooltip"
    >
      {children}
      <div
        style={{
          position: 'absolute',
          top: '100%',
          left: '50%',
          transform: 'translateX(-50%)',
          width: 0,
          height: 0,
          borderLeft: '4px solid transparent',
          borderRight: '4px solid transparent',
          borderTop: '4px solid #000000',
        }}
      />
    </div>
  );
}

export default Dock;
