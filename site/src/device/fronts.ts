/** The device seen from the front, in mm around its centre, after the same files as the 3D models. */
export interface Front {
  /** Half the width and height of the picture in public/fronts. */
  half: [number, number];
  /** Centre and size of the display. */
  screen: [x: number, y: number, w: number, h: number];
  /** What can be pressed, by the name of its group in `controls`; a circle is x, y, r, a bar x, y, w, h. */
  keys: [part: string, shape: number[]][];
}

export const FRONTS: Record<string, Front> = {
  "t-embed-cc1101": {
    half: [52, 25],
    screen: [-10.1, 0, 43, 22.84],
    keys: [
      ["Wheel", [29.5, 0, 12.2]],
      ["Side key", [-33.6, 20.2, 9, 5]],
      ["Side key", [27.5, 20.2, 9, 5]],
    ],
  },
  "t-display-s3": {
    half: [35, 15.5],
    screen: [3.2, 0, 43, 22.84],
    keys: [
      ["BOOT", [-27.8, -8.6, 4.6, 5.6]],
      ["KEY", [-27.8, 8.6, 4.6, 5.6]],
    ],
  },
  "m5stick-s3": {
    half: [28, 15],
    screen: [-6.9, 0, 24.9, 14],
    keys: [
      ["Blue button, KEY1", [13.8, 0, 3.6, 12.4]],
      ["Side button, KEY2", [0, -12.1, 11, 1.8]],
    ],
  },
};
