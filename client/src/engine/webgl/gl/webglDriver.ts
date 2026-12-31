import type { BufferHandle, GlDriver, ProgramHandle, Region, ShaderHandle, ShaderKind, TextureHandle } from './driver';
import { QUAD, VERTEX_FLOATS } from './format';

export type WebGlContext = WebGLRenderingContext | WebGL2RenderingContext;

interface Program {
  program: WebGLProgram;
  position: number;
  color: number;
  resolution: WebGLUniformLocation | null;
}

const BYTES = Float32Array.BYTES_PER_ELEMENT;

/** The driver over a real context. WebGL 1 and 2 share every call made here. */
export function webglDriver(gl: WebGlContext): GlDriver {
  /** Draws into, and only into, the region, blending premultiplied alpha over what is there. */
  function into(region: Region): void {
    // GL measures from the bottom of the canvas.
    const bottom = gl.drawingBufferHeight - region.y - region.height;
    gl.viewport(region.x, bottom, region.width, region.height);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(region.x, bottom, region.width, region.height);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); // premultiplied alpha
  }

  return {
    isContextLost: () => gl.isContextLost(),

    createShader(kind: ShaderKind, source: string): ShaderHandle {
      const shader = gl.createShader(kind === 'vertex' ? gl.VERTEX_SHADER : gl.FRAGMENT_SHADER)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      // A context lost mid-build fails every status check; the device rebuilds when it is restored.
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) {
        const log = gl.getShaderInfoLog(shader);
        gl.deleteShader(shader);
        throw new Error(`shader did not compile: ${log}`);
      }
      return shader;
    },
    deleteShader: (shader) => gl.deleteShader(shader as WebGLShader),

    createProgram(vertex, fragment): ProgramHandle {
      const program = gl.createProgram()!;
      gl.attachShader(program, vertex as WebGLShader);
      gl.attachShader(program, fragment as WebGLShader);
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
        const log = gl.getProgramInfoLog(program);
        gl.deleteProgram(program);
        throw new Error(`program did not link: ${log}`);
      }
      const handle: Program = {
        program,
        position: gl.getAttribLocation(program, 'a_position'),
        color: gl.getAttribLocation(program, 'a_color'),
        resolution: gl.getUniformLocation(program, 'u_resolution'),
      };
      return handle;
    },
    deleteProgram: (program) => gl.deleteProgram((program as Program).program),

    createBuffer: (): BufferHandle => gl.createBuffer()!,
    deleteBuffer: (buffer) => gl.deleteBuffer(buffer as WebGLBuffer),
    bufferData(buffer, data) {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer as WebGLBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    },
    bufferSubData(buffer, byteOffset, data) {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer as WebGLBuffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, byteOffset, data);
    },

    createTexture: (): TextureHandle => gl.createTexture()!,
    deleteTexture: (texture) => gl.deleteTexture(texture as WebGLTexture),
    textureImage(texture, width, height, rgba) {
      gl.bindTexture(gl.TEXTURE_2D, texture as WebGLTexture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
      // WebGL 1 samples a texture of any size only without mipmaps and clamped.
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    },

    textureSource(texture, source) {
      gl.bindTexture(gl.TEXTURE_2D, texture as WebGLTexture);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      // Drawn texel for pixel, so no filtering can blur it; WebGL 1 also needs no mipmaps and clamping.
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    },

    clear() {
      gl.disable(gl.SCISSOR_TEST);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    },

    drawTriangles(handle, buffer, vertexCount, region: Region) {
      const { program, position, color, resolution } = handle as Program;
      into(region);
      gl.useProgram(program);
      gl.uniform2f(resolution, region.width, region.height);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer as WebGLBuffer);
      gl.enableVertexAttribArray(position);
      gl.vertexAttribPointer(position, 2, gl.FLOAT, false, VERTEX_FLOATS * BYTES, 0);
      gl.enableVertexAttribArray(color);
      gl.vertexAttribPointer(color, 4, gl.FLOAT, false, VERTEX_FLOATS * BYTES, 2 * BYTES);
      gl.drawArrays(gl.TRIANGLES, 0, vertexCount);
    },

    drawTexture(handle, quad, texture, region: Region) {
      const { program, position } = handle as Program;
      into(region);
      gl.useProgram(program);
      gl.bindTexture(gl.TEXTURE_2D, texture as WebGLTexture);
      gl.bindBuffer(gl.ARRAY_BUFFER, quad as WebGLBuffer);
      gl.enableVertexAttribArray(position);
      gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.TRIANGLES, 0, QUAD.length / 2);
    },
  };
}
