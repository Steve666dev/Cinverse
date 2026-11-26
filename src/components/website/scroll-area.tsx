import React from "react";

export interface ScrollAreaProps extends React.HTMLAttributes<HTMLDivElement> {
  type?: string;
  className?: string;
  children: React.ReactNode;
}

export function ScrollArea({
  type: _type,
  className = "",
  children,
  style,
  ...props
}: ScrollAreaProps) {
  return (
    <div
      data-lenis-prevent
      className={`overflow-y-auto ${className}`}
      style={{
        overflowY: "auto",
        WebkitOverflowScrolling: "touch",
        overscrollBehavior: "contain",
        scrollbarWidth: "thin",
        ...style,
      }}
      {...props}
    >
      {children}
    </div>
  );
}

export default ScrollArea;
