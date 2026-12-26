'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const ui = document.querySelector('main');
  const token = location.hash.substring(1) || sessionStorage.getItem('desk');
  if (token) sessionStorage.setItem('desk',token);
  history.replaceState(null,'','/');
  let data, note, proof, picks, changed = 0, written = 0, queued, timer, busy = false;
  function node(tag, text) {
    const out = document.createElement(tag);
    if (text != null) out.textContent = text;
    return out;
  }
  const action = (text, fn) => {
    const el = node('button',text);
    el.type = 'button';
    el.addEventListener('click',fn);
    return el;
  };
  function say(message='', bad=false, id='notice') {
    $(id).textContent = message;
    $(id).classList.toggle('bad',bad);
  }
  async function api(name, body={}) {
    let response;
    try {
      response = await fetch('/api/'+name,{method:'POST',
        headers:{'Content-Type':'application/json','X-Guide-Desk':token},body:JSON.stringify(body)});
    } catch {
      throw Error('The local editor is no longer running. Keep any unsaved text and reopen Guide updates.');
    }
    if (response.status===403) throw Error('Open the private editor from its desktop shortcut.');
    const result = await response.json();
    if (!response.ok) throw Error(result.error || 'Unable to save.');
    return result;
  }
  function lock(on) {
    busy = on;
    ui.inert = on;
    $('refresh').disabled = $('close').disabled = on;
  }
  async function run(work) {
    if (busy) return;
    lock(true);
    try {
      await work();
    } catch(error) {
      say(error.message,true);
      if (!$('proof').open) $('notice').scrollIntoView({block:'nearest'});
    } finally {
      lock(false);
    }
  }
  function makeDraft() {
    return {source:'',head:data.head,fields:{kind:'guide',targets:[],links:[],cards:[]},private:''};
  }
  function suggest() {
    const examples = {
      banlist:'Which limit changed? What leaves the list, what replaces it, and when does the change take effect?',
      format:'What changed in the field? Which cards or lines matter more now?',
      deck:'What came out, what went in, and which hands or matchups improve?',
      cards:'Which card is new? What does it enable and what would it replace?',
      decks:'What does the new deck threaten? Which interaction matters most?',
      matchups:'Which play changes, and what is the key decision going first or second?',
      strategy:'What did testing change about the way this hand plays?',
      rulings:'What resolves differently? Link the source and the affected passage.',
      correction:'What was wrong? Give the corrected play or number and the reason.',
      video:'What does the demonstration cover? Add a direct timestamp below.'
    };
    $('body').placeholder=examples[$('kind').value] || 'What changed and why does it matter at the table?';
  }
  $('kind').addEventListener('change',suggest);
  function displayList() {
    $('drafts').replaceChildren();
    $('entries').replaceChildren();
    const item = (box,label,title,active,fn) => {
      const b = action('',fn);
      b.append(node('small',label),node('span',title));
      if (active) b.setAttribute('aria-current','true');
      $(box).append(b);
    };
    for (const d of data.drafts) {
      item('drafts', (d.source?'Revision · ':'')+data.kinds[d.fields.kind],
           d.fields.title || 'Untitled update', d.key===note.key, () => switchTo(d.key));
    }
    if (!data.drafts.length) $('drafts').append(node('p','No drafts yet.'));
    for (const e of data.entries) {
      item('entries',e.date+' · '+data.kinds[e.kind]+(data.missing.includes(e.id)?' · Link missing':''),e.title,e.id===note.source,
           () => switchTo(null,e.id));
    }
  }
  function linkRow(link={text:'',url:''}) {
    const pair = node('div');
    pair.className = 'pair';
    for (const [key,label] of [['text','Link label'],['url','Web address']]) {
      const group = node('label',label);
      const input = node('input');
      input.value = link[key];
      input.placeholder = key==='url'?'https://':'Source or video';
      input.type = key==='url'?'url':'text';
      group.append(input);
      pair.append(group);
    }
    const remove = action('×',() => { pair.remove(); touch(); });
    remove.setAttribute('aria-label','Remove external link');
    pair.append(remove);
    $('links').append(pair);
    return pair;
  }
  function installChooser(inputId,optionsId,listId,card) {
    const input = $(inputId), opts = $(optionsId), list = $(listId);
    let active = -1, selected = [];
    const catalogue = () => card ? data.cards : data.targets;
    function label(id) {
      const item = catalogue()[id];
      if (!item) return 'No longer available · '+id;
      return (card ? '' : item.number+'  ')+item.name;
    }
    function parts(id) {
      const item = catalogue()[id];
      if (!card || !item) return [node('span',label(id))];
      const img = node('img');
      img.src = item.src;
      img.alt = '';
      return [img,node('span',label(id))];
    }
    function close() {
      opts.hidden = true;
      active = -1;
      input.setAttribute('aria-expanded','false');
      input.removeAttribute('aria-activedescendant');
    }
    function paint() {
      list.replaceChildren();
      for (const id of selected) {
        const row = node('div');
        row.append(...parts(id));
        const remove = action('×', () => {
          selected = selected.filter(t => t!==id);
          paint();
          touch();
        });
        remove.setAttribute('aria-label','Remove '+label(id));
        row.append(remove);
        list.append(row);
      }
      input.disabled = card && selected.length>=3;
    }
    function choose(id) {
      if (!id || selected.includes(id)) return;
      selected.push(id);
      input.value = '';
      close();
      paint();
      touch();
      input.blur();
    }
    function show() {
      close();
      const terms = input.value.toLowerCase().trim().split(/\s+/);
      let ids = Object.keys(catalogue()).filter(id => !selected.includes(id) &&
         terms.every(word => label(id).toLowerCase().includes(word)));
      if (card) ids.sort((a,b) => label(a).localeCompare(label(b)));
      opts.replaceChildren();
      for (const id of ids) {
        const row = node('div');
        row.setAttribute('role','option');
        row.id = optionsId+'-'+opts.children.length;
        row.dataset.key = id;
        row.append(...parts(id));
        row.addEventListener('pointerdown', e => e.preventDefault());
        row.addEventListener('click', () => choose(id));
        opts.append(row);
      }
      if (!ids.length) opts.append(node('p','No matches'));
      opts.hidden = false;
      opts.scrollTop = 0;
      input.setAttribute('aria-expanded','true');
    }
    input.addEventListener('focus',show);
    input.addEventListener('input',show);
    input.addEventListener('blur',close);
    input.addEventListener('keydown', e => {
      if (e.key==='Escape') { close(); return; }
      if (e.key==='Enter') {
        e.preventDefault();
        if (!opts.hidden) choose(opts.children[Math.max(0,active)]?.dataset.key);
        return;
      }
      if (e.key!=='ArrowUp' && e.key!=='ArrowDown') return;
      e.preventDefault();
      if (opts.hidden) show();
      const count = opts.children.length;
      if (!count) return;
      if (active>=0) opts.children[active]?.setAttribute('aria-selected','false');
      active = active===-1 ? 0 : (active+(e.key==='ArrowUp'?-1:1)+count)%count;
      const row = opts.children[active];
      row.setAttribute('aria-selected','true');
      input.setAttribute('aria-activedescendant',row.id);
      row.scrollIntoView({block:'nearest'});
    });
    return {read:() => selected.slice(),set:ids => {selected = (ids||[]).slice(); close(); input.value=''; paint();}};
  }
  picks = {
    targets:installChooser('target','results','targets',false),
    cards:installChooser('card','faces','cards',true)
  };
  function draw(doc) {
    note = doc;
    proof = null;
    changed = written = 0;
    $('mode').textContent = note.source?'Revision · original date and link kept':note.key?'Private draft':'New update';
    $('kind').replaceChildren(...Object.entries(data.kinds).map(([id,name])=>new Option(name,id)));
    for (const field of ['kind','effective','title','body']) $(field).value = note.fields[field] || '';
    $('private').value = note.private || '';
    suggest();
    for (const field of ['targets','cards']) picks[field].set(note.fields[field]);
    $('links').replaceChildren();
    (note.fields.links||[]).forEach(linkRow);
    $('discard').disabled = !note.key;
    $('review').disabled = !!data.problem || data.missing.length>0 || data.refresh;
    say(note.key?'Saved on this computer':'',false,'saved');
    displayList();
    ui.hidden = false;
  }
  function readForm() {
    const fields={};
    for (const id of ['kind','title','body','effective']) fields[id]=$(id).value;
    fields.targets = picks.targets.read();
    fields.cards = picks.cards.read();
    fields.links = Array.from($('links').children, row=>{
      const [text,url]=row.querySelectorAll('input');
      return {text:text.value.trim(),url:url.value.trim()};
    }).filter(row=>row.text||row.url);
    return {...note,fields,private:$('private').value};
  }
  function touch() {
    changed++;
    proof = null;
    say('Saving…',false,'saved');
    if (!data.problem) say();
    clearTimeout(timer);
    timer = setTimeout(()=>flush().catch(e=>say(e.message,true)),500);
  }
  async function flush() {
    clearTimeout(timer);
    if (queued) await queued;
    while (written !== changed) {
      const step = changed;
      queued = api('save',readForm()).then(saved=>{
        note = saved;
        written = step;
        data.drafts = [note,...data.drafts.filter(d=>d.key!==note.key)];
        $('discard').disabled = false;
        if (!note.source) $('mode').textContent = 'Private draft';
        say(step===changed?'Saved on this computer':'Saving…',false,'saved');
        displayList();
      }).catch(error=>{say('Unsaved',true,'saved'); throw error;}).finally(()=>{queued=null;});
      await queued;
    }
  }
  function switchTo(key,source='') {
    run(async()=>{
      await flush();
      let doc = data.drafts.find(d=>key ? d.key===key : source && d.source===source);
      if (!doc) {
        doc = makeDraft();
        if (source) {
          const {date,id,...fields} = data.entries.find(e=>e.id===source);
          doc.fields = fields;
          doc.source = source;
        }
      }
      draw(doc);
      say(data.problem || (source?'Edits stay private until reviewed and published.':''));
      $('desk').scrollIntoView({block:'nearest'});
    });
  }
  function showRepairs() {
    const panel=$('destinations'), missing=new Map();
    panel.replaceChildren();
    for (const entry of data.entries) {
      for (const id of entry.targets) {
        if (Object.hasOwn(data.targets,id)) continue;
        if (!missing.has(id)) missing.set(id,[]);
        missing.get(id).push(entry.title);
      }
    }
    $('repairs').hidden=missing.size===0 && !data.refresh;
    $('repairs-title').textContent=data.refresh?'Finish the new guide export':'Restore guide links';
    const details=[];
    if (data.raw) details.push('Restore the X and Discord previews and load the artwork separately.');
    if (data.pictures) details.push('Add '+data.pictures+(data.pictures===1?' new image':' new images')+' to the website.');
    if (data.refresh) details.push('Refresh the Updates link, chapter names and RSS feed without announcing a new entry.');
    if (missing.size) details.push('Choose new destinations for the retired passages below.');
    details.push('The update text and dates stay the same.');
    $('repairs').querySelector('p').textContent=details.join(' ');
    $('check-links').textContent=data.refresh?'Review changes →':'Review links →';
    $('check-links').disabled=!!data.problem;
    for (const [id,titles] of missing) {
      const label=node('label',titles.join(' · '));
      const select=node('select');
      select.dataset.old=id;
      select.append(new Option('Choose the replacement passage',''));
      for (const [key,item] of Object.entries(data.targets)) {
        select.append(new Option(item.number+(item.chapter?'  ':'  –  ')+item.name, key));
      }
      label.append(node('small',id.replace(/^d-/,'').replaceAll('-',' ').replaceAll('/',' → ')),select);
      panel.append(label);
    }
  }
  async function sync(key) {
    say('Checking the published guide…');
    data = await api('sync');
    draw(data.drafts.find(d=>d.key===key) || data.drafts[0] || makeDraft());
    showRepairs();
    say(data.problem || (data.missing.length?'Restore the links above the editor before publishing an update.':''),!!data.problem || !!data.missing.length);
  }
  $('edit').addEventListener('submit',e=>e.preventDefault());
  $('edit').addEventListener('input',e=>{
    if (!['target','card'].includes(e.target.id)) touch();
  });
  $('new').addEventListener('click',()=>switchTo());
  $('add').addEventListener('click',()=>linkRow().querySelector('input').focus());
  $('save').addEventListener('click',()=>run(async()=>{
    if (!note.key && !changed) touch();
    await flush();
  }));
  $('discard').addEventListener('click',()=>run(async()=>{
    await flush();
    $('removal').showModal();
  }));
  $('cancel').onclick=()=>$('removal').close();
  $('remove').onclick=()=>run(async()=>{
    $('removal').close();
    await api('discard',note);
    data.drafts=data.drafts.filter(d=>d.key!==note.key);
    draw(makeDraft());
    say('Private draft discarded.');
  });
  $('refresh').onclick=()=>run(async()=>{if (note) await flush(); await sync(note?.key);});
  function openProof(result, links=false) {
    proof={...result, links};
    $('proof-title').textContent=links?(data.refresh?'Guide export':'Updated links'):'Public preview';
    $('where').textContent=links ? (data.refresh ? $('repairs').querySelector('p').textContent :
      'Only links will change in '+result.count+(result.count===1?' update.':' updates.')) : proof.date+' · '+proof.url;
    $('proof').classList.remove('compact');
    $('phone').setAttribute('aria-pressed','false');
    $('preview').srcdoc=proof.html;
    $('publish').disabled=$('back').disabled=false;
    $('publish').textContent=links?(data.refresh?'Publish changes':'Publish links'):note.source?'Publish revision':'Publish update';
    say('',false,'sending');
    $('proof').showModal();
  }
  $('check-links').onclick=()=>run(async()=>{
    await flush();
    const changes=Object.fromEntries(Array.from($('destinations').querySelectorAll('select'),s=>[s.dataset.old,s.value]));
    openProof(await api('review_links',{head:data.head,changes}),true);
  });
  $('review').onclick=()=>run(async()=>{
    await flush();
    if (!note.key) throw Error('Start with a headline, a reason and an affected passage.');
    openProof(await api('review',note));
  });
  function resizeProof() {
    const entry = $('preview').contentDocument?.querySelector('.entries');
    if (entry) $('preview').style.height = Math.min(innerHeight*.49,entry.offsetHeight+28)+'px';
  }
  $('preview').onload=()=>{
    resizeProof();
    $('preview').contentDocument?.fonts.ready.then(resizeProof);
  };
  $('phone').onclick=()=>{
    const pressed=$('proof').classList.toggle('compact');
    $('phone').setAttribute('aria-pressed',String(pressed));
    resizeProof();
  };
  $('back').onclick=()=>$('proof').close();
  $('proof').addEventListener('cancel',e=>{if ($('back').disabled) e.preventDefault();});
  $('publish').onclick=()=>run(async()=>{
    $('publish').disabled=$('back').disabled=true;
    say(proof.links?'Sending the reviewed links…':'Sending the reviewed entry…',false,'sending');
    let receipt;
    const keep=proof.links?note.key:null, guide=proof.links && data.refresh;
    try {
      receipt=proof.links ? await api('publish_links',{review:proof.review}) :
        await api('publish',{key:note.key,revision:note.revision,review:proof.review});
    } catch(error) {
      $('back').disabled=false;
      say(error.message,true,'sending');
      return;
    }
    $('proof').close();
    try {await sync(keep);} catch {
      ui.hidden=true;
    }
    const link=node('a',guide?'Open the updates page ↗':'Open the update ↗');
    link.href=receipt.url;
    link.target='_blank';
    link.rel='noreferrer';
    say('Sent to the live branch. The site can take a moment to refresh. ');
    $('notice').append(link);
    window.scrollTo(0,0);
  });
  $('close').onclick=()=>run(async()=>{
    if (note) await flush();
    await api('stop');
    ui.hidden=true;
    document.querySelector('.mast>div').hidden=true;
    say('The private editor is closed. You can close this tab.');
    sessionStorage.removeItem('desk');
  });
  window.addEventListener('resize',()=>{ if ($('proof').open) resizeProof(); });
  document.addEventListener('visibilitychange',()=>{
    if (document.hidden && changed!==written) flush().catch(error=>say(error.message,true));
  });
  window.addEventListener('beforeunload',event=>{
    if (changed!==written) { event.preventDefault(); event.returnValue=''; }
  });
  run(()=>sync());
})();
