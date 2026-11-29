"use strict";
/* Main menu: the split-flap "Cities for sale" board and the CAPITAL wordmark.

   The board lists the real streets of this game - city, country, price and
   base rent, straight from TILES - so the menu shows what you are about to
   play for. Every few seconds one row flips over to the next city, the way an
   airport board updates. With reduced motion the rows change without the flip,
   and nothing moves while the menu is hidden or the tab is in the background. */
(function(){
  const ROWS=6, ROTATE_MS=3600, FLIP_MS=260, STAGGER_MS=34;
  const WIDTHS=[13,2,4,4]; // characters per column: city, country, price, rent
  const reduced=()=>{try{return matchMedia("(prefers-reduced-motion: reduce)").matches;}catch(_){return false;}};
  // "🇧🇷" -> "BR": regional indicator letters back to plain text, which every
  // platform renders (flag emoji do not exist on Windows).
  const countryCode=flag=>[...String(flag||"")].map(ch=>{const c=ch.codePointAt(0);return c>=0x1F1E6&&c<=0x1F1FF?String.fromCharCode(c-0x1F1E6+65):"";}).join("");
  const cities=()=>TILES.filter(t=>t.type==="prop").map(t=>({
    name:tileLabel(t).normalize("NFD").replace(/[̀-ͯ]/g,"").toUpperCase(),
    country:countryCode(cityFlag(t.id)),
    price:"$"+t.price,
    rent:"$"+(t.rent||0),
    color:GROUP_UI[t.group]||"#8a93b8"
  }));
  const pad=(text,width)=>String(text).slice(0,width).padEnd(width," ");

  function flapCell(ch){
    const s=document.createElement("span");s.className="cm-flap";s.textContent=ch;
    if(ch===" ")s.classList.add("is-blank");
    return s;
  }
  /* Turn one flap to a new character: it folds down, the character changes at
     the hidden midpoint, and it folds back up. */
  function flipTo(cell,ch,delay){
    if(cell.textContent===ch)return;
    if(reduced()){cell.textContent=ch;cell.classList.toggle("is-blank",ch===" ");return;}
    setTimeout(()=>{
      cell.classList.add("is-flipping");
      setTimeout(()=>{cell.textContent=ch;cell.classList.toggle("is-blank",ch===" ");},FLIP_MS/2);
      setTimeout(()=>cell.classList.remove("is-flipping"),FLIP_MS);
    },delay);
  }
  function buildRow(city){
    const li=document.createElement("li");li.className="cm-row";
    li.style.setProperty("--group",city.color);
    const swatch=document.createElement("i");swatch.className="cm-swatch";swatch.setAttribute("aria-hidden","true");li.appendChild(swatch);
    WIDTHS.forEach((w,col)=>{
      const cellWrap=document.createElement("span");cellWrap.className="cm-col cm-col-"+col;cellWrap.setAttribute("aria-hidden","true");
      for(let i=0;i<w;i++)cellWrap.appendChild(flapCell(" "));
      li.appendChild(cellWrap);
    });
    const sr=document.createElement("span");sr.className="cm-sr";li.appendChild(sr);
    return li;
  }
  function showCity(li,city,baseDelay){
    li.style.setProperty("--group",city.color);
    const values=[city.name,city.country,city.price,city.rent];
    let k=0;
    li.querySelectorAll(".cm-col").forEach((col,c)=>{
      const text=pad(values[c],WIDTHS[c]);
      [...col.children].forEach((cell,i)=>flipTo(cell,text[i],baseDelay+(k++)*STAGGER_MS));
    });
    li.querySelector(".cm-sr").textContent=`${city.name}, ${city.country}, price ${city.price}, rent ${city.rent}`;
  }
  function wordmark(){
    const h=document.getElementById("cmWordmark");if(!h||h.dataset.built)return;
    const text=h.textContent.trim();h.textContent="";h.dataset.built="1";
    [...text].forEach((ch,i)=>{
      const cell=flapCell(reduced()?ch:" ");cell.setAttribute("aria-hidden","true");h.appendChild(cell);
      if(!reduced())flipTo(cell,ch,180+i*90);
    });
  }
  function start(){
    const list=document.getElementById("cmRows"),menu=document.getElementById("menuScreen");
    if(!list||!menu||typeof TILES==="undefined")return;
    wordmark();
    const all=cities();
    // Start on a spread of the board rather than the six cheapest streets.
    const order=all.map((c,i)=>i).sort((a,b)=>(a%4)-(b%4)||a-b);
    let next=0;
    const rows=[];
    for(let r=0;r<ROWS;r++){const li=buildRow(all[order[next]]);list.appendChild(li);rows.push(li);showCity(li,all[order[next]],420+r*120);next=(next+1)%order.length;}
    let slot=0;
    setInterval(()=>{
      if(document.hidden||menu.style.display==="none"||getComputedStyle(menu).display==="none")return;
      showCity(rows[slot],all[order[next]],0);
      next=(next+1)%order.length;slot=(slot+1)%ROWS;
    },ROTATE_MS);
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start,{once:true});
  else start();
})();
