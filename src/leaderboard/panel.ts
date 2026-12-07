import type Phaser from 'phaser';
import { consentRegion } from './layout.ts';
import { resultSave } from './client.ts';
import { scoreStats } from './rules.ts';
import type { RunSummary } from '../types/game.ts';
import './panel.css';

function node<K extends keyof HTMLElementTagNameMap>(tag:K, text='', className=''): HTMLElementTagNameMap[K] {
  const el=document.createElement(tag);el.textContent=text;el.className=className;return el;
}
function button(text:string, action:()=>void): HTMLButtonElement {
  const el=node('button',text);el.type='button';el.addEventListener('click',action);return el;
}
/** Phaser resize is authoritative; visualViewport only handles the soft keyboard. */
export function watchLayout(scene:Phaser.Scene, root:HTMLElement, region:HTMLElement): ()=>void {
  let frame=0;
  const layout=()=>{
    const banner=document.querySelector('.dvc-bar');
    const box=banner instanceof HTMLElement ? banner.getBoundingClientRect() : null;
    const viewport=window.visualViewport;
    const area=consentRegion(viewport?.width ?? window.innerWidth,viewport?.height ?? window.innerHeight,box);
    region.style.left=`${area.left}px`;region.style.top=`${area.top+(viewport?.offsetTop??0)}px`;
    region.style.width=`${area.right-area.left}px`;region.style.height=`${area.bottom-area.top}px`;
  };
  const afterFit=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(layout);};
  scene.scale.on('resize',afterFit);
  window.visualViewport?.addEventListener('resize',afterFit);
  const observer=new MutationObserver(afterFit);observer.observe(document.body,{childList:true});
  const resize=new ResizeObserver(afterFit);
  const banner=document.querySelector('.dvc-bar');if(banner)resize.observe(banner);
  layout();
  const stop=()=>{scene.scale.off('resize',afterFit);window.visualViewport?.removeEventListener('resize',afterFit);
    observer.disconnect();resize.disconnect();cancelAnimationFrame(frame);root.remove();};
  scene.events.once('shutdown',stop);
  return ()=>{scene.events.off('shutdown',stop);stop();};
}
function trap(root:HTMLElement,close:()=>void) {
  root.addEventListener('keydown',event=>{
    event.stopPropagation();
    if(event.key==='Escape'){event.preventDefault();close();}
    if(event.key!=='Tab')return;
    const items=[...root.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),[tabindex="0"]')];
    const first=items[0],last=items[items.length-1];
    if(event.shiftKey && document.activeElement===first){event.preventDefault();last?.focus();}
    else if(!event.shiftKey && document.activeElement===last){event.preventDefault();first?.focus();}
  });
}
export function openBoard(scene:Phaser.Scene):()=>void {
  const focus=document.activeElement;
  const root=node('section','','cd-online cd-screen cd-board');root.id='cd-board';root.setAttribute('role','dialog');
  root.setAttribute('aria-modal','true');root.setAttribute('aria-label','Leaderboard');
  const region=node('div','','cd-region');const header=node('header');
  let active=true,serial=0;
  let cleanup=()=>{};
  const close=()=>{if(!active)return;active=false;serial++;cleanup();document.documentElement.removeAttribute('data-cd-board');
    if(focus instanceof HTMLElement && focus.isConnected)focus.focus();};
  header.append(node('h1','NIGHT HUNTERS'),button('Close',close));
  const tabs=node('nav','','cd-tabs');tabs.setAttribute('aria-label','Leaderboard period');
  const list=node('ol','','cd-board-list');list.tabIndex=0;list.setAttribute('aria-label','Ranked scores');
  const status=node('p','','cd-board-status');status.setAttribute('role','status');
  let range:'all'|'week'='all';
  const all=button('All-time',()=>{range='all';void load();});
  const week=button('Weekly',()=>{range='week';void load();});
  tabs.append(all,week);
  async function load() {
    const attempt=++serial;status.textContent='Loading the hunters…';list.replaceChildren();
    all.setAttribute('aria-selected',String(range==='all'));week.setAttribute('aria-selected',String(range==='week'));
    try {
      const response=await fetch(`/api/leaderboard?range=${range}`,{cache:'no-store',signal:AbortSignal.timeout(15000)});
      if(!response.ok)throw Error('The leaderboard is unavailable. Try again.');
      const data=await response.json();
      if(!active || serial!==attempt)return;
      if(!Array.isArray(data.entries))throw Error('The leaderboard returned an invalid response.');
      status.textContent=data.entries.length?'':'No scores yet. Be the first to survive.';
      for(const row of data.entries.slice(0,50)){
        if(!row || typeof row.nickname!=='string' || !['score','nights','kills','blood'].every(k=>Number.isSafeInteger(row[k]) && row[k]>=0))continue;
        const li=node('li');const nick=node('span',row.nickname,'cd-name');nick.dir='auto';
        li.append(node('span',`#${list.children.length+1}`),nick,node('strong',Number(row.score).toLocaleString('en-US')),
          node('small',`${row.nights} nights · ${row.kills} kills · ${row.blood} blood`));list.append(li);
      }
    }catch(error){if(active && serial===attempt)status.textContent=error instanceof Error?error.message:'Connection lost.';}
  }
  region.append(header,tabs,status,list,button('Refresh',()=>void load()));root.append(region);document.body.append(root);
  document.documentElement.dataset.cdBoard='true';
  cleanup=watchLayout(scene,root,region);trap(root,close);all.focus();void load();
  return close;
}
export function mountMenuBoard(scene:Phaser.Scene):()=>void {
  let closeBoard:(()=>void)|undefined;
  const root=button('Leaderboard',()=>{closeBoard?.();closeBoard=openBoard(scene);});
  root.className='cd-online cd-menu-board';root.id='cd-menu-board';document.body.append(root);
  const cleanup=()=>{root.remove();closeBoard?.();};scene.events.once('shutdown',cleanup);
  return ()=>{scene.events.off('shutdown',cleanup);cleanup();};
}
export function mountResult(scene:Phaser.Scene,summary:RunSummary,restart:()=>void,menu:()=>void):()=>void {
  const totals=scoreStats(summary.stats),save=resultSave(summary.scoreRun??null,totals);
  const root=node('section','','cd-online cd-screen');root.id='cd-result';
  const region=node('div','','cd-region');const header=node('header','','cd-result-header');
  header.append(node('h1','DAWN CLAIMS YOU'),node('p',totals.score.toLocaleString('en-US'),'cd-score'),
    node('p',`${totals.nights} nights · ${totals.kills} kills · ${totals.blood} blood`,'cd-breakdown'),
    node('p',summary.cause==='dawn'?'The sun found you outside your coffin.':'The hunters bled you dry.','cd-cause'));
  const body=node('div','','cd-result-body'),details=node('div','','cd-tallies');
  details.append(node('h2','THE NIGHT REMEMBERS'));
  for(const [kind,value] of Object.entries({...summary.stats.hunters,...summary.stats.bosses}))
    details.append(node('p',`${kind.replace(/([A-Z])/g,' $1')}: ${value}`));
  const card=node('form','','cd-save-card');card.id='cd-save-card';card.setAttribute('aria-label','Save score');
  const input=node('input');input.name='nickname';input.maxLength=32;input.setAttribute('autocomplete','nickname');input.dir='auto';
  input.setAttribute('aria-label','Nickname');input.setAttribute('enterkeyhint','done');input.autocapitalize='off';input.spellcheck=false;
  try{input.value=localStorage.getItem('cd.nickname')??'';}catch{/* private mode */}
  const label=node('label');label.append(node('span','Your name in the crypt','cd-hint'),input);
  const status=node('p');status.setAttribute('role','status');status.id='cd-save-status';input.setAttribute('aria-describedby',status.id);
  const submit=node('button','Save score');submit.type='submit';submit.id='cd-save';
  card.append(node('h2','ENTER THE CRYPT'),label,status,submit);
  card.addEventListener('submit',event=>{event.preventDefault();save.start(input.value);});
  const corner=node('div','','cd-online cd-corner');corner.id='cd-saving';corner.setAttribute('role','status');corner.hidden=true;
  let closeBoard:(()=>void)|undefined;
  const nav=node('nav','','cd-actions');nav.append(button('Restart',restart),button('Menu',menu),button('Leaderboard',()=>{closeBoard?.();closeBoard=openBoard(scene);}));
  body.append(details,card);region.append(header,body,nav);root.append(region);document.body.append(root,corner);
  const render=()=>{
    const loading=save.phase==='saving';corner.hidden=!loading;
    if(loading){corner.replaceChildren(node('span','','cd-spinner'),node('span','Saving…'));}
    input.disabled=loading || save.phase==='saved';
    submit.disabled=loading || save.phase==='saved' || (save.phase==='failed' && !save.result?.retry);
    submit.textContent=loading?'Saving…':save.phase==='saved'?'Saved':save.result?.retry?'Retry':'Save score';
    status.textContent=save.result?.message??'';
    input.setAttribute('aria-invalid',String(save.phase==='ready' && !!save.result));
  };
  const unsubscribe=save.subscribe(render);render();
  const unwatch=watchLayout(scene,root,region);
  root.addEventListener('keydown',event=>{
    event.stopPropagation();if(event.target instanceof HTMLInputElement)return;
    if(event.key.toLowerCase()==='r')restart();if(event.key.toLowerCase()==='m')menu();
  });
  const cleanup=()=>{unsubscribe();unwatch();corner.remove();closeBoard?.();document.documentElement.removeAttribute('data-cd-result');};
  document.documentElement.dataset.cdResult='true';scene.events.once('shutdown',cleanup);
  // A remembered nickname makes subsequent runs save optimistically in the background.
  if(input.value)save.start(input.value);
  return cleanup;
}
