/** The one vertex layout every mesh uses: `x, y` in device pixels from the region's top left, then premultiplied `r, g, b, a`. */
export const VERTEX_FLOATS = 6;
/** Two triangles over the unit square, which a texture is drawn with. */
export const QUAD = new Float32Array([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1]);
