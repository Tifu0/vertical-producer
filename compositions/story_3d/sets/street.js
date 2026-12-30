export const sky = "day";
export const surface = [0, 0.02, 0.7];

export function build({ box, ball, group }, root) {
  box(root, [14, 0.1, 5], [0, -0.05, 0.4], "#cfc6b8", 0.01);
  for (let i = -7; i <= 7; i++) box(root, [0.015, 0.004, 5], [i * 0.8, 0.001, 0.4], "#aaa091", 0.001);
  box(root, [14, 0.1, 8], [0, -0.12, 6.8], "#5b6078", 0.01);

  const houses = [
    ["#ef8e6b", -2.7, 2.1, 2.3],
    ["#7fc4a4", -0.45, 2.3, 2.6],
    ["#f3c969", 1.95, 2.4, 2.1],
  ];
  for (const [color, x, width, height] of houses) {
    const house = group(root, x, 0, -2.2);
    box(house, [width, height, 0.8], [0, height / 2, 0], color, 0.04, 0.9);
    box(house, [width + 0.16, 0.16, 0.95], [0, height, 0], "#fff3dc");
    for (const side of [-1, 1])
      for (const y of [0.75, 1.65]) {
        box(house, [0.56, 0.68, 0.06], [side * width * 0.24, y, 0.41], "#fff3dc");
        box(house, [0.44, 0.56, 0.04], [side * width * 0.24, y, 0.44], "#5a86b8", 0.02, 0.3);
      }
    box(house, [0.52, 1.02, 0.08], [0, 0.51, 0.41], "#7a4a35", 0.04);
    ball(house, [0.06, 0.06, 0.05], [0.17, 0.5, 0.47], "#f6c445", 0.3);
  }

  for (const x of [-1.25, 1.3]) {
    box(root, [0.14, 1, 0.14], [x, 0.5, -1.25], "#7a4a35", 0.05);
    ball(root, [0.95, 0.9, 0.8], [x, 1.35, -1.25], "#4fa866", 0.9);
    ball(root, [0.6, 0.6, 0.6], [x + 0.3, 1.75, -1.3], "#62bd78", 0.9);
  }
  for (const [x, y] of [
    [-1.5, 3.5],
    [1.1, 3.9],
  ]) {
    ball(root, [1.2, 0.4, 0.3], [x, y, -3.5], "#ffffff", 1);
    ball(root, [0.7, 0.5, 0.3], [x + 0.2, y + 0.2, -3.5], "#ffffff", 1);
  }
}
