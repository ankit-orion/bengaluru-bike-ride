// The mountain bike's measurements, shared by the model (src/bikemodel.js), the rider's poses
// (pipeline/people/cyclist.mjs) and the ride itself. Plain numbers only, so Node can read it too.
//
// Bike frame: metres, x to the rider's right, y up, the front of the bike towards -z. The origin is on the
// road under the rider's head, as the ride has always had it.
export const WHEEL_R = 0.35;                 // to the top of the tread
export const REAR = [0, 0.35, 0.66];         // rear axle
export const FRONT = [0, 0.35, -0.46];       // front axle
export const BB = [0, 0.31, 0.23];           // bottom bracket
export const CRANK = 0.17;                   // crank length
export const PEDAL_X = 0.14;                 // pedal centre from the middle of the bike
export const PEDAL_TOP = 0.012;              // pedal's top face above its axle
export const SEAT_ANGLE = 73 * Math.PI / 180;
const st = [0, Math.sin(SEAT_ANGLE), Math.cos(SEAT_ANGLE)]; // up the seat tube
export const along = (d) => [0, BB[1] + st[1] * d, BB[2] + st[2] * d];
export const SADDLE = along(0.62);           // top of the saddle, on the seat tube's line
export const SEAT = [0, SADDLE[1] + 0.002, SADDLE[2] + 0.02]; // where the rider sits
// steering: the axis leans back 21 degrees from upright and passes through PIVOT (top of the head tube)
export const HEAD_TILT = 21 * Math.PI / 180;
export const AXIS = [0, Math.cos(HEAD_TILT), Math.sin(HEAD_TILT)];
export const RAKE = 0.044;                   // the axle sits this far ahead of the axis
const fw = [0, Math.sin(HEAD_TILT), -Math.cos(HEAD_TILT)]; // square to the axis, forwards
const axisAtAxle = [0, FRONT[1] - fw[1] * RAKE, FRONT[2] - fw[2] * RAKE];
export const onAxis = (d) => [0, axisAtAxle[1] + AXIS[1] * d, axisAtAxle[2] + AXIS[2] * d]; // d metres up the axis from beside the axle
export const CROWN = onAxis(0.498);          // fork crown
export const HT_BOTTOM = onAxis(0.512);
export const PIVOT = onAxis(0.625);          // top of the head tube
export const BAR = [0, PIVOT[1] + 0.058, PIVOT[2] - 0.046]; // middle of the handlebar
// the bar's centre line, from the middle out to the right-hand end, relative to BAR
export const BAR_LINE = [[0, 0, 0], [0.05, 0, 0], [0.13, 0.012, 0.004], [0.22, 0.02, 0.018], [0.365, 0.022, 0.046]];
export const GRIP = [0.3, BAR[1] + 0.0215, BAR[2] + 0.033]; // middle of the right grip (x is mirrored for the left)
export const GRIP_R = 0.0165;
export const STEER_MAX = 0.42;               // radians of bar turn the rider's poses cover

// p turned about the steering axis by d radians (the same sense as three's rotation.y on a group whose y is the axis)
export function steered(p, d) {
  const v = [p[0] - PIVOT[0], p[1] - PIVOT[1], p[2] - PIVOT[2]], u = AXIS, c = Math.cos(d), s = Math.sin(d), k = (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) * (1 - c);
  const cx = u[1] * v[2] - u[2] * v[1], cy = u[2] * v[0] - u[0] * v[2], cz = u[0] * v[1] - u[1] * v[0];
  return [PIVOT[0] + v[0] * c + cx * s + u[0] * k, PIVOT[1] + v[1] * c + cy * s + u[1] * k, PIVOT[2] + v[2] * c + cz * s + u[2] * k];
}
export function steeredDir(v, d) { const p = steered([PIVOT[0] + v[0], PIVOT[1] + v[1], PIVOT[2] + v[2]], d); return [p[0] - PIVOT[0], p[1] - PIVOT[1], p[2] - PIVOT[2]]; }
// middle of a pedal's axle: side +1 is the right pedal, a is the crank angle (0: right pedal at the top, growing as it goes forwards and down)
export function pedal(side, a) { const t = side > 0 ? a : a + Math.PI; return [side * PEDAL_X, BB[1] + CRANK * Math.cos(t), BB[2] - CRANK * Math.sin(t)]; }
