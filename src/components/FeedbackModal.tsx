import { fetchWithTimeout } from '../utils/fetchTimeout';
import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X, Send, CheckCircle2, Mail, MessageSquare, AlignLeft } from 'lucide-react';
import confetti from 'canvas-confetti';
import { BorderBeam } from './ui/border-beam';
import { DiaTextReveal } from '@/registry/magicui/dia-text-reveal';
import { lockBodyScroll, unlockBodyScroll } from '../utils/scrollLock';

interface FeedbackModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const COMMON_FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, Helvetica, Arial, sans-serif';

import { safeLocalStorage } from '../utils/safeStorage';
import { prefersReducedMotion } from '../utils/motionPrefs';

const FEEDBACK_DRAFT_KEY = 'cineverse_feedback_draft';

function loadFeedbackDraft(): { email: string; subject: string; description: string } {
  // Purge legacy permanent feedback history key if present on returning clients
  safeLocalStorage.removeItem('cineverse_feedback_drafts');
  const parsed = safeLocalStorage.getJson<Record<string, unknown> | null>(FEEDBACK_DRAFT_KEY, null);
  if (parsed && typeof parsed === 'object') {
    return {
      email: typeof parsed.email === 'string' ? parsed.email : '',
      subject: typeof parsed.subject === 'string' ? parsed.subject : '',
      description: typeof parsed.description === 'string' ? parsed.description : ''
    };
  }
  return { email: '', subject: '', description: '' };
}

export function FeedbackModalContent({ onClose }: { onClose: () => void }) {
  const [initialDraft] = useState(loadFeedbackDraft);
  const [email, setEmail] = useState(initialDraft.email);
  const [subject, setSubject] = useState(initialDraft.subject);
  const [description, setDescription] = useState(initialDraft.description);
  const [submitted, setSubmitted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const confettiRafRef = useRef<number | null>(null);
  const confettiCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const confettiCleanupTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cleanupConfetti = () => {
    if (confettiRafRef.current !== null) {
      cancelAnimationFrame(confettiRafRef.current);
      confettiRafRef.current = null;
    }
    if (confettiCleanupTimerRef.current !== null) {
      clearTimeout(confettiCleanupTimerRef.current);
      confettiCleanupTimerRef.current = null;
    }
    if (confettiCanvasRef.current) {
      confettiCanvasRef.current.remove();
      confettiCanvasRef.current = null;
    }
  };

  useEffect(() => cleanupConfetti, []);

  useEffect(() => {
    if (submitted) return;
    if (!email && !subject && !description) {
      safeLocalStorage.removeItem(FEEDBACK_DRAFT_KEY);
    } else {
      safeLocalStorage.setJson(FEEDBACK_DRAFT_KEY, { email, subject, description });
    }
  }, [email, subject, description, submitted]);

  // Trigger side cannons confetti effect on submit (useWorker: false keeps strict script-src 'self' CSP clean)
  const triggerSideCannons = () => {
    if (prefersReducedMotion() || typeof document === 'undefined') return;
    cleanupConfetti();

    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    Object.assign(canvas.style, {
      position: 'fixed',
      inset: '0',
      width: '100%',
      height: '100%',
      pointerEvents: 'none',
      zIndex: '100001',
    });
    document.body.appendChild(canvas);
    confettiCanvasRef.current = canvas;

    const fire = confetti.create(canvas, { resize: true, useWorker: false });
    const end = Date.now() + 3 * 1000; // 3 seconds
    const colors = ['#a786ff', '#fd8bbc', '#eca184', '#f8deb1'];

    const frame = () => {
      if (Date.now() > end) {
        confettiRafRef.current = null;
        confettiCleanupTimerRef.current = setTimeout(() => {
          if (confettiCanvasRef.current === canvas) {
            canvas.remove();
            confettiCanvasRef.current = null;
          }
        }, 1800);
        return;
      }

      void fire({
        particleCount: 2,
        angle: 60,
        spread: 55,
        startVelocity: 60,
        origin: { x: 0, y: 0.5 },
        colors: colors,
      });
      void fire({
        particleCount: 2,
        angle: 120,
        spread: 55,
        startVelocity: 60,
        origin: { x: 1, y: 0.5 },
        colors: colors,
      });

      confettiRafRef.current = requestAnimationFrame(frame);
    };

    frame();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !subject.trim() || !description.trim()) return;

    setSubmitError(null);
    setIsSubmitting(true);

    try {
      const res = await fetchWithTimeout('/api/feedback', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: email.trim(), subject: subject.trim(), description: description.trim() }) }, 8000);
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok === true) {
        safeLocalStorage.removeItem(FEEDBACK_DRAFT_KEY);
        triggerSideCannons();
        setSubmitted(true);
      } else {
        setSubmitError(data?.error || 'Could not send feedback right now. Your draft is saved locally.');
      }
    } catch (err) {
      const isTimeout =
        err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
      setSubmitError(
        isTimeout
          ? 'Feedback request timed out. Your draft is saved locally — please try again.'
          : 'Network error while sending feedback. Your draft is saved locally.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <div
        style={{
          position: 'relative',
          maxHeight: 'min(90vh, 90dvh)',
          overflowY: 'auto',
          padding: 'clamp(16px, 4vw, 26px)',
          boxSizing: 'border-box',
          zIndex: 1,
          fontFamily: COMMON_FONT
        }}
      >
        {/* Close Button */}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close feedback modal"
          style={{
            position: 'absolute',
            top: '16px',
            right: '16px',
            width: '44px',
            height: '44px',
            minWidth: '44px',
            minHeight: '44px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: '50%',
            border: '1px solid rgba(255, 255, 255, 0.15)',
            background: 'rgba(255, 255, 255, 0.06)',
            color: '#a3a3a3',
            cursor: 'pointer',
            zIndex: 30,
            touchAction: 'manipulation',
            transition: 'color 0.2s, background 0.2s'
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.color = '#ffffff';
            e.currentTarget.style.background = 'rgba(255, 255, 255, 0.12)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.color = '#a3a3a3';
            e.currentTarget.style.background = 'rgba(255, 255, 255, 0.06)';
          }}
        >
          <X size={16} />
        </button>

        {submitted ? (
          <div style={{ padding: '20px 0', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '14px', fontFamily: COMMON_FONT }}>
            <div style={{
              width: '52px',
              height: '52px',
              borderRadius: '50%',
              background: 'rgba(255, 255, 255, 0.1)',
              border: '1px solid rgba(255, 255, 255, 0.25)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#ffffff'
            }}>
              <CheckCircle2 size={26} />
            </div>
            <div>
              <h3 style={{ fontSize: '1.25rem', fontWeight: 600, color: '#ffffff', margin: '0 0 6px', letterSpacing: '-0.01em', fontFamily: COMMON_FONT, textTransform: 'none' }}>
                Feedback sent successfully!
              </h3>
              <p style={{ fontSize: '0.85rem', color: '#a3a3a3', margin: 0, maxWidth: '340px', fontFamily: COMMON_FONT }}>
                Thank you for helping us improve Cineverse. Your comments have been logged.
              </p>
            </div>

            {/* Submission preview */}
            <div style={{
              width: '100%',
              textAlign: 'left',
              background: '#141414',
              border: '1px solid #262626',
              borderRadius: '10px',
              padding: '12px 14px',
              fontSize: '0.84rem',
              color: '#d4d4d4',
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
              boxSizing: 'border-box',
              fontFamily: COMMON_FONT
            }}>
              <div><strong style={{ color: '#ffffff' }}>Subject:</strong> {subject}</div>
              <div><strong style={{ color: '#a3a3a3' }}>From:</strong> {email}</div>
              <div style={{ paddingTop: '6px', borderTop: '1px solid #262626', color: '#b0b0b0', whiteSpace: 'pre-wrap', lineHeight: 1.5, fontFamily: COMMON_FONT }}>
                {description}
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              style={{
                marginTop: '6px',
                borderRadius: '8px',
                background: '#ffffff',
                padding: '9px 24px',
                fontSize: '0.85rem',
                fontWeight: 600,
                color: '#000000',
                border: 'none',
                cursor: 'pointer',
                fontFamily: COMMON_FONT,
                transition: 'opacity 0.2s'
              }}
              onMouseEnter={(e) => (e.currentTarget.style.opacity = '0.9')}
              onMouseLeave={(e) => (e.currentTarget.style.opacity = '1')}
            >
              Close
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px', fontFamily: COMMON_FONT }}>
            {/* Header (Black & White, Common Font & Style) */}
            <div style={{ paddingRight: '32px' }}>
              <h2
                id="feedback-title"
                style={{
                  fontSize: '1.35rem',
                  fontWeight: 600,
                  color: '#ffffff',
                  margin: '0 0 4px',
                  letterSpacing: '-0.02em',
                  fontFamily: COMMON_FONT,
                  textTransform: 'none',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.35em',
                  flexWrap: 'wrap'
                }}
              >
                <span>Share your</span>
                <DiaTextReveal
                  repeat
                  repeatDelay={1.2}
                  text={["experience", "thoughts", "ideas"]}
                  style={{ fontWeight: 700 }}
                />
              </h2>
              <p style={{ fontSize: '0.85rem', color: '#a3a3a3', margin: 0, fontFamily: COMMON_FONT }}>
                We appreciate your ideas, questions, and reports.
              </p>
            </div>

            {/* 1. Mail Address */}
            <div>
              <label htmlFor="feedback-email" style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.82rem', fontWeight: 500, color: '#e5e5e5', marginBottom: '6px', fontFamily: COMMON_FONT }}>
                <Mail size={13} color="#a3a3a3" />
                <span>Mail Address</span>
                <span style={{ color: '#737373' }}>*</span>
              </label>
              <input
                id="feedback-email"
                type="email"
                required
                maxLength={254}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                style={{
                  width: '100%',
                  borderRadius: '8px',
                  border: '1px solid #2e2e2e',
                  background: '#141414',
                  padding: '10px 12px',
                  fontSize: '16px',
                  color: '#ffffff',
                  boxSizing: 'border-box',
                  outline: 'none',
                  fontFamily: COMMON_FONT,
                  transition: 'border-color 0.2s'
                }}
                onFocus={(e) => (e.target.style.borderColor = '#ffffff')}
                onBlur={(e) => (e.target.style.borderColor = '#2e2e2e')}
              />
            </div>

            {/* 2. Subject */}
            <div>
              <label htmlFor="feedback-subject" style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.82rem', fontWeight: 500, color: '#e5e5e5', marginBottom: '6px', fontFamily: COMMON_FONT }}>
                <MessageSquare size={13} color="#a3a3a3" />
                <span>Subject</span>
                <span style={{ color: '#737373' }}>*</span>
              </label>
              <input
                id="feedback-subject"
                type="text"
                required
                maxLength={120}
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="e.g. Recommendations, Movie request, Bug report"
                style={{
                  width: '100%',
                  borderRadius: '8px',
                  border: '1px solid #2e2e2e',
                  background: '#141414',
                  padding: '10px 12px',
                  fontSize: '16px',
                  color: '#ffffff',
                  boxSizing: 'border-box',
                  outline: 'none',
                  fontFamily: COMMON_FONT,
                  transition: 'border-color 0.2s'
                }}
                onFocus={(e) => (e.target.style.borderColor = '#ffffff')}
                onBlur={(e) => (e.target.style.borderColor = '#2e2e2e')}
              />
            </div>

            {/* 3. Description */}
            <div>
              <label htmlFor="feedback-description" style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.82rem', fontWeight: 500, color: '#e5e5e5', marginBottom: '6px', fontFamily: COMMON_FONT }}>
                <AlignLeft size={13} color="#a3a3a3" />
                <span>Description</span>
                <span style={{ color: '#737373' }}>*</span>
              </label>
              <textarea
                id="feedback-description"
                required
                maxLength={2000}
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Write your feedback details here..."
                style={{
                  width: '100%',
                  borderRadius: '8px',
                  border: '1px solid #2e2e2e',
                  background: '#141414',
                  padding: '10px 12px',
                  fontSize: '16px',
                  color: '#ffffff',
                  boxSizing: 'border-box',
                  outline: 'none',
                  fontFamily: COMMON_FONT,
                  resize: 'none',
                  lineHeight: 1.5,
                  transition: 'border-color 0.2s'
                }}
                onFocus={(e) => (e.target.style.borderColor = '#ffffff')}
                onBlur={(e) => (e.target.style.borderColor = '#2e2e2e')}
              />
            </div>

            {submitError && (
              <div
                role="alert"
                style={{
                  fontSize: '0.82rem',
                  lineHeight: 1.45,
                  color: '#fca5a5',
                  background: 'rgba(127, 29, 29, 0.35)',
                  border: '1px solid rgba(248, 113, 113, 0.45)',
                  borderRadius: '8px',
                  padding: '9px 12px',
                  fontFamily: COMMON_FONT
                }}
              >
                {submitError}
              </div>
            )}

            {/* Submit Button */}
            <div style={{ paddingTop: '4px' }}>
              <button
                id="feedback-submit-btn"
                type="submit"
                disabled={isSubmitting || !email.trim() || !subject.trim() || !description.trim()}
                style={{
                  width: '100%',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  borderRadius: '8px',
                  background: '#ffffff',
                  padding: '11px 16px',
                  fontSize: '0.85rem',
                  fontWeight: 600,
                  color: '#000000',
                  border: '1px solid #ffffff',
                  cursor: isSubmitting || !email.trim() || !subject.trim() || !description.trim() ? 'not-allowed' : 'pointer',
                  opacity: isSubmitting || !email.trim() || !subject.trim() || !description.trim() ? 0.5 : 1,
                  boxShadow: '0 4px 14px rgba(255, 255, 255, 0.15)',
                  fontFamily: COMMON_FONT,
                  transition: 'background-color 0.2s, opacity 0.2s'
                }}
                onMouseEnter={(e) => {
                  if (!isSubmitting && email.trim() && subject.trim() && description.trim()) {
                    e.currentTarget.style.backgroundColor = '#e5e5e5';
                  }
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.backgroundColor = '#ffffff';
                }}
              >
                {isSubmitting ? (
                  <span>Sending...</span>
                ) : (
                  <>
                    <Send size={14} color="#000000" />
                    <span>Submit Feedback</span>
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </>
  );
}

export function FeedbackModal({ isOpen, onClose }: FeedbackModalProps) {
  useEffect(() => {
    if (!isOpen) return;

    lockBodyScroll();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      unlockBodyScroll();
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return createPortal(
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 99999,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
        background: 'rgba(0, 0, 0, 0.85)',
        backdropFilter: 'blur(8px)',
        WebkitBackdropFilter: 'blur(8px)',
        boxSizing: 'border-box'
      }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="feedback-title"
    >
      <div
        style={{
          position: 'relative',
          width: '100%',
          maxWidth: '480px',
          maxHeight: '90vh',
          borderRadius: '16px',
          border: '1px solid #2e2e2e',
          background: '#0a0a0a',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.95)',
          color: '#ffffff',
          fontFamily: COMMON_FONT,
          boxSizing: 'border-box',
          overflow: 'hidden'
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <FeedbackModalContent onClose={onClose} />
        <BorderBeam duration={8} size={100} />
      </div>
    </div>,
    document.body
  );
}

export default FeedbackModal;
