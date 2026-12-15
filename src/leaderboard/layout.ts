export interface Box { left:number; top:number; right:number; bottom:number }
export interface Size { width:number; height:number }
/** Same 12px inset the menu button used when the canvas filled the viewport. */
export const MENU_BOARD_INSET = 12;
/** Largest unobstructed panel region above or beside the actual consent box. */
export function consentRegion(width:number,height:number,consent:Box|null): Box {
  const full={left:12,top:12,right:width-12,bottom:height-12};
  if (!consent || consent.top>=height || consent.bottom<=0) return full;
  const above={...full,bottom:Math.max(80,consent.top-12)};
  const beside={...full,left:Math.max(12,consent.right+12)};
  return beside.right-beside.left>=220 && (beside.right-beside.left)*(beside.bottom-beside.top)
    > (above.right-above.left)*(above.bottom-above.top) ? beside : above;
}
/** Visible canvas rectangle, or null before the first non-empty fit. */
export function canvasFrame(rect: Box & Size): Box | null {
  if (rect.width<=0 || rect.height<=0) return null;
  return {left:rect.left,top:rect.top,right:rect.right,bottom:rect.bottom};
}
/** Intersect a viewport region with the canvas. Unchanged when the canvas is not measurable. */
export function clipToCanvas(area:Box, canvas:Box|null): Box {
  if (!canvas) return area;
  return {
    left:Math.max(area.left,canvas.left), top:Math.max(area.top,canvas.top),
    right:Math.min(area.right,canvas.right), bottom:Math.min(area.bottom,canvas.bottom),
  };
}
/**
 * Viewport top-left for a fixed control inside the letterboxed canvas.
 * Inset from the canvas origin, and at least as far in as the safe area.
 * A safe area that would push the control outside the canvas is clamped back in.
 */
export function menuBoardAnchor(
  canvas:Box, safe:{top:number; left:number}, size:Size={width:0,height:0}, inset=MENU_BOARD_INSET,
): {top:number; left:number} {
  const top=Math.max(canvas.top+inset, safe.top);
  const left=Math.max(canvas.left+inset, safe.left);
  const maxTop=Math.max(canvas.top, canvas.bottom-Math.max(0, size.height));
  const maxLeft=Math.max(canvas.left, canvas.right-Math.max(0, size.width));
  return {
    top:Math.min(Math.max(top, canvas.top), maxTop),
    left:Math.min(Math.max(left, canvas.left), maxLeft),
  };
}
