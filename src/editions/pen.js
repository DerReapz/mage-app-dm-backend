// Writes a character onto the printed pages of a sheet, on screen or into a PDF.
// Coordinates are points, measured from the top left of the page.
export function wrap(ctx,value,width) {
  const lines=[];
  for (const paragraph of value.split(/\r?\n/)) {
    let line='';
    for (const word of paragraph.split(/\s+/)) {
      if (line && ctx.measureText(line+' '+word).width>width) {
        lines.push(line);
        line='';
      }
      if (line) line+=' ';
      for (const ch of word) {
        if (line && ctx.measureText(line+ch).width>width) {lines.push(line);line='';}
        line+=ch;
      }
    }
    lines.push(line);
  }
  return lines;
}

// Entries that do not fit on the page are added to `extra`, for the continuation pages.
export function pen(canvas,{width,height,extra=[],pdf=null}) {
  const c=canvas.getContext('2d');
  if (canvas.toDataURL) {
    c.setTransform(canvas.width/width,0,0,canvas.height/height,0,0);
    c.clearRect(0,0,width,height);
  }
  c.fillStyle=c.strokeStyle='#101d35';
  c.lineWidth=1.35;
  const font=size=>{c.font=size+'px Arial, sans-serif';};
  function write(str,x,y,size) {
    font(size);
    if (pdf && /^[\x20-\x7e]+$/.test(str)) {
      pdf.setFontSize(size);
      pdf.text(str,x,y);
    } else c.fillText(str,x,y);
  }
  function field(key,value,x,y,end,count=1,size=10,leading=13) {
    const text=String(value??'').trim();
    if (!text) return;
    const width=end-x-2;
    font(size);
    let lines=wrap(c,text,width);
    while (lines.length>count && size>8) {
      font(--size);
      lines=wrap(c,text,width);
    }
    if (lines.length>count) {
      extra.push([key,text]);
      let last=Array.from(lines[count-1]);
      while (last.length && c.measureText(last.join('')+'...').width>width) last.pop();
      lines[count-1]=last.join('')+'...';
    }
    lines.slice(0,count).forEach((line,i)=>write(line,x+1,y+i*leading,size));
  }
  function stroke(x,y,a,b) {
    c.beginPath();c.moveTo(x,y);c.lineTo(a,b);c.stroke();
  }
  function mark(x,y,n) {
    if (n) stroke(x-3.4,y+3.4,x+3.4,y-3.4);
    if (n===2) stroke(x-3.4,y-3.4,x+3.4,y+3.4);
  }
  function dots(x,y,n,step=8.5,radius=3.35) {
    for (let i=0;i<n;i++) {
      c.beginPath();c.arc(x+i*step,y,radius,0,Math.PI*2);c.fill();
    }
  }
  // Hides part of the page picture. In a PDF the text goes straight onto the page and the
  // canvas is laid over it, so the white must be on the page too.
  function cover(x,y,w,h) {
    if (pdf) {pdf.setFillColor(255);pdf.rect(x,y,w,h,'F');return;}
    c.save();c.fillStyle='white';c.fillRect(x,y,w,h);c.restore();
  }
  // Takes back what the canvas has drawn, such as a line that would run through a box.
  function erase(x,y,w,h) {c.save();c.clearRect(x,y,w,h);c.restore();}
  // Words and lines of a page that has no picture of its own.
  function print(text,x,y,size) {
    c.save();c.fillStyle='black';c.font='italic bold '+size+'px Georgia, serif';c.fillText(text,x,y);c.restore();
  }
  function rule(x,y,end) {
    c.save();c.lineWidth=.6;c.strokeStyle='black';stroke(x,y,end,y);c.restore();
  }
  return {c,field,stroke,mark,dots,cover,erase,print,rule};
}
