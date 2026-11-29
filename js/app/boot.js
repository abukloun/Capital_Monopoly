(() => {
  "use strict";

  // This is intentionally independent from the main game engine.
  // If the main JS fails to initialize, the buttons STILL open their forms.
  const get = id => document.getElementById(id);

  function bootModal(kind){
    const root = get("modalRoot");
    if(!root) return;

    const en = document.documentElement.lang === "en" || document.body?.dataset?.lang === "en";
    const create = kind === "create";
    const title = create ? ("CREATE GAME")
                          : ("JOIN GAME");
    const subtitle = create ? ("Choose your nickname")
                            : ("Enter room code and nickname");
    const cancel = "Cancel";
    const action = create ? ("Continue") : ("Join");

    const codeField = create ? "" :
      `<label class="mp-label">${"Room code"}</label>
       <input id="__mpBootCode" class="mp-input" maxlength="6" autocomplete="off"
              autocapitalize="characters" spellcheck="false"
              placeholder="${en ? "ABC123" : "ABC123"}">`;

    const oldName = get("nickInput")?.value || "Player";

    root.innerHTML = `
      <div class="modal-bg capital-mp-bg" id="__capitalMpBootModal"
           style="z-index:60000!important;pointer-events:auto!important">
        <div class="modal capital-mp-modal"
             style="position:relative;z-index:60001!important;max-width:430px;pointer-events:auto!important">
          <div style="font-size:11px;letter-spacing:.16em;color:#8d9ab0;font-weight:900">${title}</div>
          <h3 style="margin:7px 0 14px">${subtitle}</h3>
          ${codeField}
          <label class="mp-label">${"Nickname"}</label>
          <input id="__mpBootName" class="mp-input" maxlength="16"
                 autocomplete="nickname" value="${String(oldName).replace(/"/g,"&quot;")}">
          <div class="modal-btns" style="margin-top:16px">
            <button class="btn no" type="button" id="__mpBootCancel">${cancel}</button>
            <button class="btn yes" type="button" id="__mpBootContinue">${action}</button>
          </div>
          <div id="__mpBootStatus" style="margin-top:10px;min-height:16px;font-size:11px;color:#8d9ab0"></div>
        </div>
      </div>`;

    const modal = get("__capitalMpBootModal");
    const name = get("__mpBootName");
    const code = get("__mpBootCode");
    const status = get("__mpBootStatus");

    get("__mpBootCancel").onclick = () => { root.innerHTML = ""; };

    const submit = () => {
      const nick = (name?.value || "").trim().slice(0,16);
      const room = (code?.value || "").trim().toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,6);

      if(!nick){
        status.textContent = "Enter a nickname.";
        name?.focus();
        return;
      }
      if(!create && room.length !== 6){
        status.textContent = "Enter a valid room code.";
        code?.focus();
        return;
      }

      // The boot layer now hands control to the real game engine.
      // Wait briefly for it if the large script is still initializing.
      const run = () => {
        if(create && typeof window.Capital?.multiplayer === "function"){
          root.innerHTML = "";
          window.Capital.multiplayer(nick);
          return true;
        }
        if(!create && typeof window.Capital?.joinMultiplayer === "function"){
          root.innerHTML = "";
          window.Capital.joinMultiplayer(room, nick);
          return true;
        }
        return false;
      };

      if(run()) return;

      status.textContent = "Starting multiplayer…";
      let tries = 0;
      const wait = setInterval(() => {
        tries++;
        if(run() || tries >= 30){
          clearInterval(wait);
          if(tries >= 30){
            status.textContent = "Game engine did not initialize. Reload the page with Ctrl+Shift+R.";
          }
        }
      },100);
    };

    get("__mpBootContinue").onclick = submit;
    name?.addEventListener("keydown",e=>{if(e.key==="Enter")submit();});
    code?.addEventListener("keydown",e=>{if(e.key==="Enter")submit();});
    name?.focus();
  }

  window.__capitalMPBootCreate = () => bootModal("create");
  window.__capitalMPBootJoin = () => bootModal("join");

  function bind(){
    const create=get("btnMultiplayer");
    const join=get("btnJoin");
    if(!create || !join) return;
    // Stand aside when the engine has already claimed these buttons.
    //
    // This script attaches its own capture-phase listeners, and so does the
    // engine. Both call stopPropagation, so which one handled a click came down
    // to the order the two scripts finished binding - which is not something a
    // button's behaviour should depend on. The boot form exists for the case
    // where the engine never initialised, so it only runs when that is true.
    const engineReady=()=>typeof window.Capital?.multiplayer==="function"
                     && typeof window.Capital?.joinMultiplayer==="function";

    create.addEventListener("click",e=>{
      e.preventDefault();
      e.stopPropagation();
      if(engineReady())return;
      bootModal("create");
    },true);

    join.addEventListener("click",e=>{
      e.preventDefault();
      e.stopPropagation();
      if(engineReady())return;
      bootModal("join");
    },true);
  }

  if(document.readyState === "loading"){
    document.addEventListener("DOMContentLoaded",bind,{once:true});
  }else{
    bind();
  }
})();
