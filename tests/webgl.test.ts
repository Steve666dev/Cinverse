import { describe, it, expect, vi, afterEach } from 'vitest';

function mockCanvasContext(impl: (type: string) => unknown) {
  vi.stubGlobal('document', {
    createElement: () => ({ getContext: (type: string) => impl(type) }),
  });
}

function mockGl(rendererName: string) {
  return {
    RENDERER: 0x1f01,
    getExtension: (name: string) =>
      name === 'WEBGL_debug_renderer_info' ? { UNMASKED_RENDERER_WEBGL: 0x9246 } : null,
    getParameter: () => rendererName,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('webgl utils', () => {
  it('reports WebGL2 support and flags software renderers', async () => {
    mockCanvasContext((type) =>
      type === 'webgl2'
        ? mockGl('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)')
        : null
    );
    const { hasWebGL2Support, isSoftwareWebGL } = await import('../src/utils/webgl');
    expect(hasWebGL2Support()).toBe(true);
    expect(isSoftwareWebGL()).toBe(true);
  });

  it('treats hardware renderers as hardware', async () => {
    mockCanvasContext((type) => (type === 'webgl2' ? mockGl('ANGLE (NVIDIA GeForce RTX 3060 Direct3D11)') : null));
    const { hasWebGL2Support, isSoftwareWebGL } = await import('../src/utils/webgl');
    expect(hasWebGL2Support()).toBe(true);
    expect(isSoftwareWebGL()).toBe(false);
  });

  it('reports unsupported when only WebGL1 or no context is available', async () => {
    mockCanvasContext((type) => (type === 'webgl2' ? null : mockGl('WebKit WebGL')));
    const mod = await import('../src/utils/webgl');
    expect(mod.hasWebGL2Support()).toBe(false);
    expect(mod.isSoftwareWebGL()).toBe(false);
  });
});
