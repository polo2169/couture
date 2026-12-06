import { drawingControlPoints } from "./custom-drawing-geometry.js";

export function bounds(points) {
  if (!points.length) return {x: 0, y: 0, w: 1, h: 1};
  const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
  const x = Math.min(...xs), y = Math.min(...ys);
  return {x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y};
}

export function arrange(pieces) {
  const layouts = new Map(), corners = [];
  const placed = p => Array.isArray(p.sheetOrigin) && p.sheetOrigin.length === 2 && p.sheetOrigin.every(Number.isFinite);
  const reserved = pieces.filter(placed).map(p=>{
    const b = bounds(drawingControlPoints(p));
    return {...b,x:b.x+p.sheetOrigin[0],y:b.y+p.sheetOrigin[1]};
  });
  let left = 0, top = 0, rowHeight = 0;
  const columns = Math.max(2, Math.ceil(Math.sqrt(pieces.length-reserved.length)));
  let index = 0;
  for (const piece of pieces) {
    const box = bounds(drawingControlPoints(piece));
    let offset = piece.sheetOrigin;
    if (!placed(piece)) {
      if (index && index % columns === 0) { top += rowHeight + 10; left = 0; rowHeight = 0; }
      for (const obstacle of reserved.filter(b=>b.y < top+box.h+2 && top < b.y+b.h+2).sort((a,b)=>a.x-b.x)) {
        if (obstacle.x < left+box.w+2 && left < obstacle.x+obstacle.w+2) left = obstacle.x+obstacle.w+10;
      }
      offset = [left - box.x, top - box.y];
      left += Math.max(8, box.w) + 10;
      rowHeight = Math.max(rowHeight, box.h);
      index++;
    }
    layouts.set(piece.id, offset);
    corners.push([offset[0] + box.x, offset[1] + box.y], [offset[0] + box.x + box.w, offset[1] + box.y + box.h]);
  }
  return {layouts, box: corners.length ? bounds(corners) : {x: 0, y: 0, w: 75, h: 65}};
}
