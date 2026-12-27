import { useLayoutEffect, useRef } from 'react';

// One printed page of the sheet with the character written on it. Each region opens
// its section. Regions and sizes are in the points of the printed page.
export default function PageMap({sheet,page,open,regions,paint,width,height,image,sketch}) {
  const layer=useRef(null);
  useLayoutEffect(()=>{paint(layer.current,sheet,page);},[sheet,page]);
  const place=(x,y,w,h)=>({left:x/width*100+'%',top:y/height*100+'%',width:w/width*100+'%',height:h/height*100+'%'});
  return <div className="sheet-map">
    <p>Tap a section to zoom in and edit.</p>
    <div className="original-page" style={{aspectRatio:width+'/'+height,backgroundImage:image && 'url('+image+')'}}>
      <canvas ref={layer} width={width*2} height={height*2} aria-hidden="true"/>
      {page===3 && sheet.page4?.sketch && <img src={sheet.page4.sketch} alt="" style={sketch && place(...sketch)} />}
      {regions.map(([key,label,x,y,w,h])=>
        <button className="map-section" key={key} data-section={key} type="button" aria-label={'Zoom into '+label}
          style={place(x,y,w,h)} onClick={e=>open(key,e.currentTarget)}/>)}
    </div>
  </div>;
}
