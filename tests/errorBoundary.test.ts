import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ErrorBoundary } from '../src/components/ErrorBoundary';

describe('ErrorBoundary', () => {
  it('returns hasError=true from getDerivedStateFromError', () => {
    expect(ErrorBoundary.getDerivedStateFromError()).toEqual({ hasError: true });
  });

  it('logs errors only to console.error with no network calls', () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const instance = new ErrorBoundary({ name: 'MovieReel:trending', children: null });
    instance.componentDidCatch(new Error('boom'), { componentStack: '\n at BrokenCard' });
    expect(errSpy).toHaveBeenCalledTimes(1);
    expect(errSpy.mock.calls[0][0]).toBe('[ErrorBoundary:MovieReel:trending]');
    expect(fetchSpy).not.toHaveBeenCalled();
    errSpy.mockRestore();
    fetchSpy.mockRestore();
  });

  it('resets automatically when resetKeys change and stays tripped otherwise', () => {
    const onReset = vi.fn();
    const instance = new ErrorBoundary({ children: null, resetKeys: [1], onReset });
    instance.state = { hasError: true };
    const setStateSpy = vi.spyOn(instance, 'setState').mockImplementation(() => {});

    instance.componentDidUpdate({ children: null, resetKeys: [1], onReset });
    expect(setStateSpy).not.toHaveBeenCalled();

    instance.props = { children: null, resetKeys: [2], onReset };
    instance.componentDidUpdate({ children: null, resetKeys: [1], onReset });
    expect(onReset).toHaveBeenCalledTimes(1);
    expect(setStateSpy).toHaveBeenCalledWith({ hasError: false });
  });

  it('isolates a failed reel fallback while sibling reels keep rendering', () => {
    const brokenReel = new ErrorBoundary({ name: 'MovieReel:broken', children: React.createElement('div', null, 'Broken') });
    brokenReel.state = { hasError: true };
    const brokenMarkup = renderToStaticMarkup(brokenReel.render() as React.ReactElement);

    const healthyMarkup = renderToStaticMarkup(
      React.createElement(
        ErrorBoundary,
        { name: 'MovieReel:healthy' },
        React.createElement('section', { id: 'healthy-reel' }, 'Healthy Movies')
      )
    );

    expect(brokenMarkup).toContain('Try again');
    expect(brokenMarkup).toContain('Reload Page');
    expect(healthyMarkup).toContain('Healthy Movies');
  });
});