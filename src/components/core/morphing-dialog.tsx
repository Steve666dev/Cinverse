"use client";

import React, {
  createContext,
  useContext,
  useState,
  useId,
  useRef,
  useEffect,
  useSyncExternalStore,
  type Dispatch,
  type SetStateAction,
} from "react";
import { createPortal } from "react-dom";
import gsap from "gsap";
import { X } from "lucide-react";
import { lockBodyScroll, unlockBodyScroll } from "../../utils/scrollLock";
import { useDialogFocusTrap } from "../../utils/dialogFocusTrap";
import { prefersReducedMotion } from "../../utils/motionPrefs";

interface MorphingDialogContextType {
  isOpen: boolean;
  setIsOpen: Dispatch<SetStateAction<boolean>>;
  uniqueId: string;
  triggerRef: React.RefObject<HTMLDivElement | null>;
}

const MorphingDialogContext = createContext<MorphingDialogContextType | null>(null);

function useMorphingDialog() {
  const context = useContext(MorphingDialogContext);
  if (!context) {
    throw new Error("useMorphingDialog must be used within a MorphingDialog");
  }
  return context;
}

export interface MorphingDialogProps {
  children: React.ReactNode;
  transition?: Record<string, unknown>;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export function MorphingDialog({ children, open, onOpenChange }: MorphingDialogProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const rawId = useId();
  const uniqueId = rawId.replace(/[^a-zA-Z0-9_-]/g, "");
  const triggerRef = useRef<HTMLDivElement>(null);

  const isOpen = open !== undefined ? open : internalOpen;
  const setIsOpen =
    onOpenChange !== undefined
      ? (val: SetStateAction<boolean>) => {
          const next = typeof val === "function" ? (val as (prev: boolean) => boolean)(isOpen) : val;
          onOpenChange(next);
        }
      : setInternalOpen;

  return (
    <MorphingDialogContext.Provider value={{ isOpen, setIsOpen, uniqueId, triggerRef }}>
      {children}
    </MorphingDialogContext.Provider>
  );
}

export interface MorphingDialogTriggerProps {
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
  onClick?: () => void;
  ariaHidden?: boolean;
}

export function MorphingDialogTrigger({
  children,
  className = "",
  style,
  onClick,
  ariaHidden = false,
}: MorphingDialogTriggerProps) {
  const { isOpen, setIsOpen, triggerRef } = useMorphingDialog();

  const handleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onClick?.();
    setIsOpen(true);
  };

  const a11yProps = ariaHidden
    ? { "aria-hidden": true as const }
    : {
        role: "button" as const,
        tabIndex: 0,
        "aria-haspopup": "dialog" as const,
        "aria-expanded": isOpen,
      };

  return (
    <div
      ref={triggerRef}
      onClick={handleClick}
      className={className}
      style={{
        cursor: "pointer",
        touchAction: "manipulation",
        WebkitTapHighlightColor: "transparent",
        ...style,
      }}
      {...a11yProps}
    >
      {children}
    </div>
  );
}

export interface MorphingDialogContainerProps {
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
}

const emptySubscribe = () => () => {};

export function MorphingDialogContainer({
  children,
  className = "",
  style,
}: MorphingDialogContainerProps) {
  const { isOpen, setIsOpen } = useMorphingDialog();
  const mounted = useSyncExternalStore(emptySubscribe, () => true, () => false);
  const backdropRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen || !backdropRef.current || prefersReducedMotion()) return;
    gsap.fromTo(backdropRef.current, { opacity: 0 }, { opacity: 1, duration: 0.2, ease: "power2.out" });
  }, [isOpen]);

  if (!mounted || !isOpen) return null;

  return createPortal(
    <div
      className={`morphing-dialog-portal ${className}`}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 99999,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "max(16px, env(safe-area-inset-top, 16px)) 16px max(16px, env(safe-area-inset-bottom, 16px))",
        boxSizing: "border-box",
        overscrollBehavior: "contain",
        ...style,
      }}
    >
      <div
        ref={backdropRef}
        onClick={() => setIsOpen(false)}
        style={{
          position: "absolute",
          inset: 0,
          background: "rgba(0, 0, 0, 0.85)",
          backdropFilter: "blur(8px)",
          WebkitBackdropFilter: "blur(8px)",
        }}
      />
      {children}
    </div>,
    document.body
  );
}

export interface MorphingDialogContentProps {
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
  "aria-labelledby"?: string;
  "aria-label"?: string;
}

export function MorphingDialogContent({
  children,
  className = "",
  style,
  "aria-labelledby": ariaLabelledBy,
  "aria-label": ariaLabel,
}: MorphingDialogContentProps) {
  const { isOpen, setIsOpen } = useMorphingDialog();
  const contentRef = useRef<HTMLDivElement>(null);
  useDialogFocusTrap(contentRef, isOpen);

  useEffect(() => {
    if (!isOpen || !contentRef.current || prefersReducedMotion()) return;
    gsap.fromTo(
      contentRef.current,
      { opacity: 0, scale: 0.94, y: 12 },
      { opacity: 1, scale: 1, y: 0, duration: 0.24, ease: "power3.out" }
    );
  }, [isOpen]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsOpen(false);
    };
    if (isOpen) window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, setIsOpen]);

  useEffect(() => {
    if (!isOpen) return;
    lockBodyScroll();
    return () => unlockBodyScroll();
  }, [isOpen]);

  return (
    <div
      ref={contentRef}
      onClick={(e) => e.stopPropagation()}
      className={className}
      style={{
        position: "relative",
        zIndex: 1,
        boxSizing: "border-box",
        maxHeight: "min(92vh, 92dvh)",
        overscrollBehavior: "contain",
        ...style,
      }}
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel || (ariaLabelledBy ? undefined : "Dialog")}
      aria-labelledby={ariaLabel ? undefined : ariaLabelledBy}
    >
      {children}
    </div>
  );
}

export function MorphingDialogTitle({
  children,
  className = "",
  style,
}: {
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
}) {
  return <div className={className} style={style}>{children}</div>;
}

export function MorphingDialogSubtitle({
  children,
  className = "",
  style,
}: {
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
}) {
  return <div className={className} style={style}>{children}</div>;
}

export function MorphingDialogImage({
  src,
  alt = "",
  className = "",
  style,
}: {
  src: string;
  alt?: string;
  className?: string;
  style?: React.CSSProperties;
}) {
  return <img src={src} alt={alt} className={className} style={style} />;
}

export function MorphingDialogClose({
  className = "",
  style,
  children,
}: {
  className?: string;
  style?: React.CSSProperties;
  children?: React.ReactNode;
}) {
  const { setIsOpen } = useMorphingDialog();
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        setIsOpen(false);
      }}
      className={className}
      style={{
        touchAction: "manipulation",
        WebkitTapHighlightColor: "transparent",
        ...style,
      }}
      aria-label="Close dialog"
    >
      {children || <X size={16} />}
    </button>
  );
}

export default MorphingDialog;
