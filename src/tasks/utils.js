// Рисует текст с переносом по словам внутри maxWidth.
// x, y — верхний левый угол блока текста (не базовая линия первой строки).
export function wrapText(ctx, text, x, y, maxWidth, lineHeight) {
  let ty = y;

  for (const para of text.split('<br>')) {
    let line = '';
    for (const w of para.split(' ')) {
      const test = line ? line + ' ' + w : w;
      if (ctx.measureText(test).width > maxWidth && line) {
        ctx.fillText(line, x, ty);
        line = w;
        ty += lineHeight;
      } else {
        line = test;
      }
    }
    if (line) ctx.fillText(line, x, ty);
    ty += lineHeight;
  }
  return ty;
}