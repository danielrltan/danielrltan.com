export const G2_GLSL = `
  float g2RoundRect(vec2 p, vec2 halfSize, float r) {
    vec2 q = abs(p) - halfSize + r;
    vec2 m = max(q, 0.0);
    vec2 m2 = m * m;
    return sqrt(sqrt(m2.x * m2.x + m2.y * m2.y)) + min(max(q.x, q.y), 0.0) - r;
  }
`;
