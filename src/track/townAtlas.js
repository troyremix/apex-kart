// One small shared atlas keeps the town's shutters, shops and signs in the
// same draw as the surrounding masonry. Tile 15 stays white for solid colors.
export function townTile(tile) {
  if (tile === undefined) return [0.875, 0.125, 0, 0];
  const inset = 0.004;
  return [(tile % 4) / 4 + inset, 0.75 - Math.floor(tile / 4) / 4 + inset,
    0.25 - 2 * inset, 0.25 - 2 * inset];
}

export function townAtlas(tf) {
  if (tf.cache.has('harbour')) return tf.cache.get('harbour');
  const canvas = tf._makeCanvas(2048, 2048);
  if (!canvas) return null;
  const c = canvas.getContext('2d');
  function rect(color, x, y, w, h) {
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
  }
  function label(text, y, size, color) {
    c.fillStyle = color;
    c.textAlign = 'center';
    c.font = 'italic 900 ' + size + 'px Arial, sans-serif';
    c.fillText(text, 256, y, 450);
  }
  const trim = ['#136999','#137976','#cc5136','#246591','#448096','#b33f29'];
  const walls = ['#fff0ce','#f6ba80','#fff4df','#ffda87','#fce4a9','#c1e1e4'];
  const white = '#fffdf2';
  rect('#fff', 0, 0, canvas.width, canvas.height);
  for (let tile = 0; tile < 15; tile++) {
    c.setTransform(1, 0, 0, 1, (tile % 4) * 512, Math.floor(tile / 4) * 512);
    if (tile < 12) {
      const paint = trim[tile % 6];
      const floors = tile < 6 ? 3 : 2;
      const storey = 466 / floors;
      rect(walls[tile % 6], 0, 0, 512, 512);
      rect('#9a614839', 0, 0, 512, 34);
      rect('#fdf6de', 0, 25, 512, 10);
      for (let j = 0; j < floors; j++) {
        const y = 48 + j * storey;
        const height = storey * 0.71;
        for (let col = 0; col < 3; col++) {
          const x = 90 + col * 166;
          const shop = j === floors - 1;
          const w = shop ? 118 : 68;
          const h = shop ? height + 45 : height;
          rect('#70371d45', x - w / 2 - 9, y - 4, w + 28, h + 24);
          rect(white, x - w / 2 - 8, y - 9, w + 16, h + 17);
          rect('#173e5d', x - w / 2, y, w, h);
          rect('#3b7396', x - w / 2 + 3, y + 6, w - 6, h * 0.68);
          rect('#78b9c8', x - w / 2 + 4, y + 6, w - 8, h * 0.26);
          rect(white, x - 2.5, y, 5, h);
          rect(white, x - w / 2, y + h * 0.31, w, 5);
          if (shop) {
            rect(paint, x - 59, y + h * 0.70, 118, h * 0.30);
            rect('#401d2840', x - 75, y - 4, 150, 22);
          } else {
            for (const a of [x - 70, x + 44]) {
              rect(paint, a, y - 2, 26, h + 4);
              for (let r = 8; r < h; r += 11) rect('#12334760', a + 2, y + r, 22, 3);
            }
            rect(white, x - 49, y + h + 5, 98, 9);
            if ((col + j + tile) % 3 !== 0) {
              rect('#318042', x - 44, y + h - 9, 88, 12);
              for (let n = 0; n < 6; n++) rect(n % 2 ? '#ffbd28' : '#e34154', x - 40 + n * 14, y + h - 14 + n % 3 * 2, 10, 9);
              rect('#c65e37', x - 40, y + h - 1, 80, 13);
            }
          }
        }
      }
      const shade = c.createLinearGradient(0, 0, 0, 512);
      shade.addColorStop(0, '#70330d47');
      shade.addColorStop(0.19, '#70330d00');
      shade.addColorStop(0.79, '#10205100');
      shade.addColorStop(1, '#10205166');
      rect(shade, 0, 0, 512, 512);
    } else if (tile === 12) {
      rect('#10416c', 0, 0, 512, 512);
      for (const [radius, color] of [[242, '#efac31'], [226, white]]) {
        c.fillStyle = color;
        c.beginPath();
        c.arc(256, 256, radius, 0, Math.PI * 2);
        c.fill();
      }
      c.translate(256, 256);
      for (let n = 0; n < 12; n++) {
        rect('#163456', -7, -202, 14, 36);
        c.rotate(Math.PI / 6);
      }
      c.rotate(-1.01);
      rect('#143a66', -10, -127, 20, 144);
      c.rotate(1.67);
      rect('#143a66', -8, -175, 16, 200);
      rect('#ef6537', -16, -16, 32, 32);
    } else if (tile === 13) {
      rect('#12449e', 0, 0, 512, 512);
      for (let i = 0; i < 10; i++) rect(i % 2 ? white : '#18c4cf', i * 52, 36, 52, 48);
      label('APEX', 300, 192, white);
      label('RACING CLUB', 419, 79, '#ffd04b');
    } else {
      rect('#fff3cf', 0, 0, 512, 512);
      for (let i = 0; i < 12; i++) rect(i % 2 ? '#ef502a' : '#fff5dc', 512 * i / 12, 0, 44, 512);
    }
  }
  const map = tf._wrapTexture(canvas, { anisotropy: 4 });
  tf.cache.set('harbour', map);
  return map;
}
