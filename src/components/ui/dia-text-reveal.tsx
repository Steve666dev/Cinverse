"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
import gsap from "gsap";
import { prefersReducedMotion } from "../../utils/motionPrefs";
import "./dia-text-reveal.css";

export interface DiaTextRevealProps {
  text?: string | string[];
  repeat?: boolean;
  repeatDelay?: number;
  duration?: number;
  colors?: string[];
  className?: string;
  style?: React.CSSProperties;
}

const DEFAULT_DIA_COLORS = [
  "#c679c4",
  "#fa3d1d",
  "#ffb005",
  "#ec4899",
  "#38bdf8",
  "#c679c4",
];

export function DiaTextReveal({
  text = "experience",
  repeat = true,
  repeatDelay = 1.2,
  duration = 2.4,
  colors = DEFAULT_DIA_COLORS,
  className = "",
  style,
}: DiaTextRevealProps) {
  const items = useMemo(() => {
    if (!text) return ["experience"];
    return Array.isArray(text) ? text : [text];
  }, [text]);

  const [currentIndex, setCurrentIndex] = useState(0);
  const textRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (items.length <= 1 || prefersReducedMotion()) return;
    if (!repeat && currentIndex >= items.length - 1) return;

    const timeout = setTimeout(() => {
      setCurrentIndex((prev) => (prev + 1) % items.length);
    }, (duration + repeatDelay) * 1000);

    return () => clearTimeout(timeout);
  }, [currentIndex, items, repeat, repeatDelay, duration]);

  const currentText = items[currentIndex] || items[0] || "experience";

  useEffect(() => {
    if (!textRef.current || prefersReducedMotion()) return;
    gsap.fromTo(
      textRef.current,
      { opacity: 0, y: 6 },
      { opacity: 1, y: 0, duration: 0.32, ease: "power3.out", overwrite: "auto" }
    );
  }, [currentIndex, currentText]);

  const gradient = useMemo(() => `linear-gradient(115deg, ${colors.join(", ")})`, [colors]);

  return (
    <span
      className={`dia-text-reveal-container ${className}`}
      style={{
        display: "inline-flex",
        position: "relative",
        verticalAlign: "baseline",
        ...style,
      }}
    >
      <span
        ref={textRef}
        className="dia-text-reveal-chromatic"
        style={{
          backgroundImage: gradient,
          backgroundSize: "280% 100%",
          WebkitBackgroundClip: "text",
          backgroundClip: "text",
          WebkitTextFillColor: "transparent",
          color: "transparent",
          display: "inline-block",
          whiteSpace: "nowrap",
        }}
      >
        {currentText}
      </span>
    </span>
  );
}

export function DiaTextRevealDemo3() {
  return (
    <div className="text-foreground flex min-h-64 items-center justify-center p-8">
      <h1 className="text-center text-3xl font-semibold tracking-tight md:text-4xl">
        Share your{" "}
        <DiaTextReveal repeat repeatDelay={1.2} text={["experience", "thoughts", "ideas"]} />
      </h1>
    </div>
  );
}

export default DiaTextReveal;
