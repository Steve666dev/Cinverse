type WebGLProbe = { supported: boolean; software: boolean };
let cachedProbe: WebGLProbe | null = null;

// Three.js r163+ requires WebGL2; a WebGL1 context is not enough to construct a renderer.
function probeWebGL2(): WebGLProbe {
  if (cachedProbe !== null) return cachedProbe;
  if (typeof document === 'undefined') return { supported: false, software: false };
  let supported = false;
  let software = false;
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    supported = Boolean(gl);
    if (gl) {
      try {
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const renderer = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER) || '');
        software = /swiftshader|llvmpipe|softpipe|software|microsoft basic render/i.test(renderer);
      } catch {
        software = false;
      }
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch {
    supported = false;
  }
  cachedProbe = { supported, software };
  return cachedProbe;
}

export function hasWebGL2Support(): boolean {
  return probeWebGL2().supported;
}

// Software WebGL (e.g. SwiftShader headless CI) is far too slow for large real-time canvases.
export function isSoftwareWebGL(): boolean {
  return probeWebGL2().software;
}
