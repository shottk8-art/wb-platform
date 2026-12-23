// Reference shell behavior, local only. Existing links own all navigation.
(function () {
  function wire() {
    const nav = document.querySelector('.side-menu'), title = document.querySelector('.page-title-row');
    if (!nav || !title) return;
    const icon = document.createElement('span'); icon.className = 'section-icon'; icon.setAttribute('aria-hidden','true'); title.prepend(icon);
    const syncIcon = () => {
      const source = nav.querySelector('a.active .icon') || nav.querySelector('a[data-view="account"] .icon');
      if (source) icon.replaceChildren(source.cloneNode(true));
    };
    new MutationObserver(syncIcon).observe(nav,{attributes:true,subtree:true,attributeFilter:['class']}); syncIcon();
    document.querySelectorAll('[data-chart-style]').forEach(button=>{const active=button.dataset.chartStyle===window.WBShell.chartStyle;button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active));});
    const shortcut=/Mac|iPad|iPhone/.test(navigator.platform)?'⌘K':'Ctrl K';
    const search=document.createElement('button');
    search.type='button';search.className='nav-search';
    search.setAttribute('aria-label','Поиск по платформе ('+shortcut+')');
    search.setAttribute('aria-haspopup','dialog');
    search.innerHTML='<svg class="icon" aria-hidden="true"><use href="#icon-search"/></svg><span>Поиск</span><kbd></kbd>';
    search.querySelector('kbd').textContent=shortcut;
    nav.before(search);
    const finder=document.createElement('dialog');
    finder.className='finder';finder.setAttribute('aria-label','Поиск по платформе');
    finder.innerHTML=`<div class="finder-search">
      <svg class="icon" aria-hidden="true"><use href="#icon-search"/></svg>
      <input type="search" role="combobox" aria-expanded="true" aria-controls="finderResults" aria-autocomplete="list" aria-label="Поиск по платформе" autocomplete="off">
      <button type="button" aria-label="Закрыть поиск">Esc</button>
    </div><div class="finder-results" id="finderResults" role="listbox" aria-label="Результаты поиска"></div>`;
    document.body.append(finder);
    const input=finder.querySelector('input'), results=finder.querySelector('.finder-results');
    const normalize=s=>s.toLowerCase().replace(/ё/g,'е').replace(/[-\s]+/g,' ').trim();
    const available=link=>link?.isConnected && !link.hidden && !link.disabled && !link.closest('[hidden]') && getComputedStyle(link).display!=='none';
    const keywords={overview:'выручка прибыль рентабельность продажи расходы дрр график',
      stocks:'дефицит пополнение склады fbs fbw',prices:'сравнение цен',settings:'ключ api налог',
      costs:'цены закупка товары артикулы',reports:'импорт загрузить файл журнал',team:'сотрудники участники приглашения'};
    let options=[],current=-1;
    function select(i,scroll){
      if(!options.length)return;
      options[current]?.setAttribute('aria-selected','false');
      current=(i+options.length)%options.length;
      const option=options[current];
      option.setAttribute('aria-selected','true');
      input.setAttribute('aria-activedescendant',option.id);
      if(scroll)option.scrollIntoView({block:'nearest'});
    }
    function draw(){
      if(!finder.open)return;
      const query=normalize(input.value);
      const words=query.split(' ');
      const matches=text=>{const value=normalize(text);return words.every(word=>value.includes(word));};
      results.replaceChildren();options=[];current=-1;
      input.removeAttribute('aria-activedescendant');
      let lastGroup='';
      function add(link,label,{group='Разделы',note='',hint='Открыть',row,after}={}){
        if(group!==lastGroup){
          const header=document.createElement('h3');
          header.textContent=group;header.setAttribute('role','presentation');results.append(header);lastGroup=group;
        }
        const button=document.createElement('button');
        button.type='button';button.id='finderItem'+options.length;button.tabIndex=-1;
        button.setAttribute('role','option');button.setAttribute('aria-selected','false');
        const svg=link.querySelector('svg');
        if(svg)button.append(svg.cloneNode(true));
        const text=document.createElement('span');text.textContent=label;
        if(note){const secondary=document.createElement('small');secondary.textContent=note;text.append(secondary);}
        const action=document.createElement('span');action.className='finder-hint';action.textContent=hint;
        button.append(text,action);
        const index=options.length;
        button.addEventListener('pointermove',()=>select(index,false));
        button.addEventListener('click',()=>{
          const valid=()=>available(link)&&(!row||row.isConnected);
          if(!valid()){draw();return;}
          finder.close();
          if(after)document.addEventListener('seller:viewchange',event=>{
            if(event.detail.view===link.dataset.view&&valid())after();
          },{once:true});
          link.click();
        });
        options.push(button);results.append(button);
      }
      const costs=nav.querySelector('a[data-view="costs"]');
      const catalogue=available(costs)&&document.getElementById('costsBody');
      input.placeholder=catalogue?'Раздел, товар или артикул':'Найти раздел';
      const links=[...nav.querySelectorAll('a[href]'),document.getElementById('adminLink')];
      for(const link of links.filter(available)){
        const key=link.dataset.view,label=link.textContent.trim();
        if(matches(label+' '+(keywords[key]||'')))add(link,label,{hint:link.matches('.active')?'Текущий раздел':'Открыть'});
        if(key==='daily'&&document.getElementById('secDailyAnalytics')?.dataset.chartsOnly!=='true'&&document.getElementById('unitTab')&&matches('юнит экономика юнитэкономика калькулятор маржинальность')){
          add(link,'Юнит-экономика',{hint:'Аналитика',after:()=>document.getElementById('unitTab').click()});
        }
        const charts=key==='daily'&&document.getElementById('chartsTab');
        if(charts&&!charts.hidden&&document.getElementById('secDailyAnalytics')?.dataset.chartsOnly!=='true'&&matches('конструктор графиков')){
          add(link,'Конструктор графиков',{hint:'Аналитика',after:()=>charts.click()});
        }
      }
      if(catalogue&&query.length>=2){
        let count=0;
        for(const row of catalogue.querySelectorAll('tr[data-article]')){
          const article=row.dataset.article,name=row.cells[1].textContent;
          if(!matches(article+' '+name))continue;
          add(costs,name||article,{row,note:name?article:'',group:'Товары магазина',hint:'Себестоимость',after:()=>{
            document.querySelector('#secCosts.collapsed .collapse-btn')?.click();
            document.getElementById('showAllCosts')?.click();
            document.querySelector('[data-cost-scope="all"]').click();
            const searchField=document.getElementById('costSearch');
            searchField.value=article;searchField.dispatchEvent(new Event('input'));
            row.querySelector('input')?.focus({preventScroll:true});
          }});
          if(++count===6)break;
        }
      }
      if(!options.length){
        const empty=document.createElement('p');empty.setAttribute('role','status');
        empty.textContent='Ничего не найдено. Попробуйте другой запрос.';results.append(empty);
      }
      results.scrollTop=0;select(0,false);
    }
    const observer=new MutationObserver(draw);
    function open(){
      if(finder.open){finder.close();return;}
      if(nav.closest('[hidden]')||document.querySelector('dialog[open]'))return;
      input.value='';finder.showModal();draw();input.focus();
      observer.observe(nav,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden']});
      const catalogue=document.getElementById('costsBody');
      if(catalogue)observer.observe(catalogue,{childList:true});
      if(!matchMedia('(prefers-reduced-motion: reduce)').matches)finder.animate(
        [{opacity:0,translate:'0 -12px',scale:'.98'},{opacity:1,translate:'0 0',scale:'1'}],
        {duration:280,easing:'cubic-bezier(.16,1,.3,1)'});
    }
    search.addEventListener('click',open);
    finder.addEventListener('close',()=>{
      if(finder.open)return;
      observer.disconnect();results.replaceChildren();options=[];input.value='';
    });
    finder.querySelector('.finder-search button').addEventListener('click',()=>finder.close());
    input.addEventListener('input',draw);
    input.addEventListener('keydown',e=>{
      if(e.isComposing)return;
      if(['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();select(current+(e.key==='ArrowDown'?1:-1),true);}
      if(e.key==='Enter'){e.preventDefault();options[current]?.click();}
    });
    finder.addEventListener('click',e=>{
      if(e.target!==finder)return;
      const r=finder.getBoundingClientRect();
      if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)finder.close();
    });
    document.addEventListener('keydown',e=>{
      if((e.metaKey||e.ctrlKey)&&(e.code==='KeyK'||e.key.toLowerCase()==='k')&&!e.repeat&&!nav.closest('[hidden]')){
        e.preventDefault();open();
      }
    });
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',wire,{once:true});else wire();
})();
