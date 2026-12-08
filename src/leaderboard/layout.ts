export interface Box { left:number; top:number; right:number; bottom:number }
/** Largest unobstructed panel region above or beside the actual consent box. */
export function consentRegion(width:number,height:number,consent:Box|null): Box {
  const full={left:12,top:12,right:width-12,bottom:height-12};
  if (!consent || consent.top>=height || consent.bottom<=0) return full;
  const above={...full,bottom:Math.max(80,consent.top-12)};
  const beside={...full,left:Math.max(12,consent.right+12)};
  return beside.right-beside.left>=220 && (beside.right-beside.left)*(beside.bottom-beside.top)
    > (above.right-above.left)*(above.bottom-above.top) ? beside : above;
}
