// Browsers that protect against tracking can give a page noise instead of what it drew on
// a canvas, such as Firefox with privacy.resistFingerprinting. Drawing still looks right on
// screen, but a picture made from the canvas is ruined. Small changes, as in Brave, are fine.
export function canvasReadable() {
  try {
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=16;
    const c=canvas.getContext('2d',{willReadFrequently:true});
    c.fillStyle='#101d35';
    c.fillRect(0,0,16,8);
    const {data}=c.getImageData(0,0,16,16);
    return data.length===1024 && data.every((v,i)=>Math.abs(v-(i<512 ? [16,29,53,255][i%4] : 0))<9);
  } catch { return false; }
}
