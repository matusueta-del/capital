const main = document.querySelector('#main');
const nav = document.querySelector('#nav');

let db, tab = 'Inicio', edit = null;
let state = {checks: [], balance: 0, imported: false, movements: [], holidays: []};

const money = n => Number(n).toLocaleString('es-AR', {
  style: 'currency', currency: 'ARS'
});
const digitsOnly = value => String(value ?? '').replace(/[^0-9]/g, '');
const round = n => Math.round(n * 100) / 100;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c =>
  ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const iso = d => d.toISOString().slice(0,10);
const today = () => new Date().toLocaleDateString('sv-SE');
const fmt = s => s ? s.split('-').reverse().join('/') : 'Sin fecha';
const sum = (a,f) => round(a.reduce((s,c) => s + f(c),0));
const gain = c => round(c.amount-c.cost);
const pending = c => c.status === 'En cartera';

function clearing(date) {
  let d = new Date(date+'T12:00:00Z');
  if (!Number.isFinite(+d)) return '';
  let n = 0;
  while(n < 2) {
    d.setUTCDate(d.getUTCDate()+1);
    if(d.getUTCDay() !== 0 && d.getUTCDay() !== 6 &&
       !state.holidays.includes(iso(d))) n++;
  }
  return iso(d);
}

function status(c) {
  return pending(c) && clearing(c.due) <= today()
    ? 'Pendiente de acreditación' : c.status;
}

const open = indexedDB.open('capital',1);
open.onupgradeneeded = () => open.result.createObjectStore('records');
open.onerror = () => main.textContent = 'Error de almacenamiento.';
open.onsuccess = () => {
  db = open.result;
  const store = db.transaction('records').objectStore('records');
  const r = store.get('capital2');
  r.onsuccess = () => {
    if(r.result) {
      state = r.result;
      render();
    } else {
      const old = db.transaction('records').objectStore('records').get('checks');
      old.onsuccess = () => {
        state.checks = old.result || [];
        render();
      };
    }
  };
};

let saving = false;

async function save(next) {
  if(saving) return false;
  saving = true;
  try {
    await new Promise((resolve,reject) => {
      const t = db.transaction('records','readwrite');
      t.objectStore('records').put(next,'capital2');
      t.oncomplete = resolve;
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
    state = next;
    render();
    return true;
  } catch(e) {
    alert('No se pudieron guardar los cambios.');
    return false;
  } finally {
    saving = false;
  }
}

function go(t) {
  tab = t;
  edit = null;
  render();
  window.scrollTo(0,0);
}

function card(label,value) {
  return `<section><small>${label}</small>
    <h3 class="gold">${value}</h3></section>`;
}

function renderPendingCollections(checks) {
  const ready = checks.filter(c => clearing(c.due)<=today());
  if(!ready.length)return;

  main.insertAdjacentHTML('beforeend',`
    <section class="attention">
      <small>ACREDITACIONES PENDIENTES</small>
      <h3>${ready.length} cheques para confirmar</h3>
      <h2 class="gold">${money(sum(ready,c=>c.amount))}</h2>
      ${ready.map(c=>`
        <label class="checkrow">
          <input type="checkbox" class="collect" value="${esc(c.id)}" checked>
          <span>${esc(c.name)}<br>
          <small>${fmt(clearing(c.due))}</small></span>
          <strong>${money(c.amount)}</strong>
        </label>`).join('')}
      <p id="collectTotal"></p>
      <button id="confirmCollect">Confirmar cobros seleccionados</button>
    </section>
  `);

  const refresh = () => {
    const ids = [...document.querySelectorAll('.collect:checked')].map(x=>x.value);
    const total = sum(ready.filter(c=>ids.includes(c.id)),c=>c.amount);
    document.querySelector('#collectTotal').textContent = 'Nuevo disponible: '+money(state.balance+total);
  };
  document.querySelectorAll('.collect').forEach(x=>x.onchange=refresh);
  document.querySelector('#confirmCollect').onclick = () => {
    const ids = [...document.querySelectorAll('.collect:checked')].map(x=>x.value);
    collect(ids);
  };
  refresh();
}

function render() {
  nav.innerHTML = ['Inicio','Cartera','Nuevo','Simular','Ajustes']
    .map(t => `<button data-tab="${t}" class="${tab===t?'active':''}">${t}</button>`).join('');

  const p = state.checks.filter(pending);
  if(tab==='Inicio') {
    main.innerHTML = `
      <button data-tab="Nuevo">+ Nueva operación</button>
      <section>
        <small>DISPONIBLE PARA PRESTAR</small>
        <h2 class="${availableTone(state.balance)}">${money(state.balance)}</h2>
        ${loanSummary()}
      </section>
      ${card('Cheques en cartera',p.length)}
    `;
    renderPendingCollections(p);
    main.insertAdjacentHTML('beforeend',`
      <h3>Próximos cobros</h3>
      ${p.slice().sort((a,b)=>a.due.localeCompare(b.due)).slice(0,5)
        .map(c=>`<section><small>${fmt(clearing(c.due))}</small>
        <h3>${esc(c.name)}</h3><strong>${money(c.amount)}</strong></section>`).join('')
        || '<p>Sin operaciones pendientes.</p>'}
    `);
  }

  else if(tab==='Cartera'||tab==='Agenda') {
    const list = tab==='Agenda'
      ? p.slice().sort((a,b)=>a.due.localeCompare(b.due))
      : state.checks.slice().sort((a,b)=>b.due.localeCompare(a.due));

    main.innerHTML = `<h2>${tab}</h2>
      <input id="search" placeholder="Buscar operación, librador o CUIT">
      <div id="records"></div>`;

    function show() {
      const q = document.querySelector('#search').value.toLowerCase();
      document.querySelector('#records').innerHTML = list.filter(c=>
        [c.name,c.number,c.cuit,c.status].join(' ').toLowerCase().includes(q)
      ).map(c=>`
        <section>
          <small>${esc(status(c))}</small>
          <h3>${esc(c.name)}</h3>
          <h2 class="gold">${money(c.amount)}</h2>
          <p>Compra: ${fmt(c.start)}<br>
          Vencimiento: ${fmt(c.due)}<br>
          Acreditación estimada: ${fmt(clearing(c.due))}<br>
          Cheque: ${esc(c.number)}<br>
          CUIT: ${esc(c.cuit)}<br>
          Banco: ${esc(c.bank)}<br>
          Pagado: ${money(c.cost)}<br>
          Utilidad: ${money(gain(c))}</p>
          <div class="row">
            ${c.status!=='Cobrado'?`
            <button data-collect="${esc(c.id)}">Cobrado</button>
            <button data-edit="${esc(c.id)}">Editar</button>
            ${pending(c)?`<button class="danger" data-reject="${esc(c.id)}">Rechazado</button>`:''}
            `:''}
          </div>
        </section>`).join('') || '<p>No hay operaciones.</p>';
    }
    document.querySelector('#search').oninput=show;
    show();
  }

  else if(tab==='Nuevo'||tab==='Simular') {
    const c=edit||{};
    main.innerHTML=`
      <h2>${tab==='Simular'?'Simulador':c.id?'Editar operación':'Nueva operación'}</h2>
      <form id="form">
        <label>Librador / Referencia
          <input name="name" value="${esc(c.name)}" ${tab==='Nuevo'?'required':''}>
        </label>
        <label>CUIT<input name="cuit" type="text" inputmode="numeric" pattern="[0-9]*" value="${digitsOnly(c.cuit)}"></label>
        <label>Número de cheque<input name="number" type="text" inputmode="numeric" pattern="[0-9]*" value="${digitsOnly(c.number)}"></label>
        <label>Banco<select name="bank">${bankOptions(c.bank)}</select></label>
        <label>Importe nominal
          <input name="amount" type="text" inputmode="decimal" required value="${c.amount??''}">
        </label>
        <label>Fecha de compra
          <input name="start" type="date" required value="${c.start||today()}">
        </label>
        <label>Vencimiento
          <input name="due" type="date" required value="${c.due||today()}">
        </label>
        <label>Tasa cada 30 días (%)
          <input name="rate" type="text" inputmode="decimal" required value="${c.rate??8}">
        </label>
        <label>Importe a cobrar manualmente (opcional)
          <input name="fee" type="text" inputmode="decimal">
        </label>
        <label>Importe efectivamente pagado (opcional)
          <input name="actual" type="text" inputmode="decimal" value="${c.id?c.cost:''}">
        </label>
        <section id="calc"></section>
        <button type="submit">${tab==='Simular'?'Pasar a nueva operación':'Guardar operación'}</button>
      </form>`;

    const f=document.querySelector('#form');
    f.oninput=event=>{
      const field = event.target;
      if (field.name === 'cuit' || field.name === 'number') {
        const digits = digitsOnly(field.value);
        if (field.value !== digits) {
          const caret = digitsOnly(field.value.slice(0, field.selectionStart)).length;
          field.value = digits;
          field.setSelectionRange(caret, caret);
        }
      }
      if(event.target.name==='fee') f.elements.actual.value='';
      if(event.target.name==='actual') f.elements.fee.value='';
      calculate(f);
    };
    f.onsubmit=async e=>{
      e.preventDefault();
      if(saving)return;
      const v=calculate(f);
      if(!v)return;
      if(tab==='Simular'){
        edit=v;tab='Nuevo';render();return;
      }

      const old=state.checks.find(x=>x.id===edit?.id);
      if(old?.status==='Cobrado')return;
      const { debit, balance }=checkBalance(state.balance,v.cost,old?.cost);

      const record={...old,...v,id:old?.id||crypto.randomUUID(),
        status:old?.status||'En cartera'};

      const next={
        ...state,
        balance,
        checks:[...state.checks.filter(x=>x.id!==record.id),record],
        movements:[...state.movements,{
          date:today(),type:old?'Ajuste de operación':'Compra',
          amount:-debit,ref:record.id
        }]
      };

      const message=balance<0
        ? 'El disponible quedará en '+money(balance)+'. ¿Confirmás la operación?'
        : '¿Confirmar operación?';
      if(confirm(message)) {
        if(await save(next))go('Inicio');
      }
    };
    calculate(f);
  }

  else {
    main.innerHTML=`
      <h2>Ajustes</h2>
      <section>
        <h3>Importar Excel</h3>
        <p>Seleccioná tu archivo XLSM. Se leerá únicamente Hoja2.</p>
        <input id="excel" type="file" accept=".xlsx,.xlsm,.xls">
        <div id="preview"></div>
      </section>
      <section>
        <h3>Movimientos de capital</h3>
        <h2 class="gold">${money(state.balance)}</h2>
        <div class="row">
          <button id="deposit">+ Aporte</button>
          <button id="withdraw">− Retiro</button>
          <button id="receiveLoan" type="button">Préstamo recibido</button>
        </div>
        <form id="receivedLoanForm" hidden>
          <label>Prestamista o referencia <input name="lender" maxlength="100"></label>
          <label>Importe <input name="amount" inputmode="decimal" required></label>
          <label>Vencimiento <input name="due" type="date" min="${today()}" required></label>
          <p id="receivedLoanError" role="alert"></p>
          <button type="submit">Registrar préstamo</button>
          <button type="button" id="cancelReceivedLoan">Cancelar</button>
        </form>
        ${loanList()}
        ${state.movements.slice().reverse().slice(0,10).map(m=>
          `<p>${fmt(m.date)} · ${esc(m.type)}<br>${money(m.amount)}</p>`).join('')}
      </section>
      <section>
        <h3>Feriados bancarios</h3>
        <p>Agregá las fechas no laborables para calcular el clearing.</p>
        <input type="date" id="holiday">
        <button id="addHoliday">Agregar feriado</button>
        ${state.holidays.map(d=>`<p>${fmt(d)}
          <button data-holiday="${d}">Quitar</button></p>`).join('')}
      </section>
      <section>
        <h3>Copias de seguridad</h3>
        <p>La información se guarda en este dispositivo.</p>
        <div class="row">
          <button id="backup">Exportar respaldo JSON</button>
          <button id="csv">Exportar CSV</button>
        </div>
        <p>Restaurar respaldo</p>
        <input type="file" id="restore" accept=".json">
      </section>
      <small>CAPITAL 2.0 · PRIVATE FINANCE</small>`;

    document.querySelector('#excel').onchange=importExcel;
    document.querySelector('#deposit').onclick=()=>movement(1);
    document.querySelector('#withdraw').onclick=()=>movement(-1);
    bindLoans();
    document.querySelector('#addHoliday').onclick=()=>{
      const d=document.querySelector('#holiday').value;
      if(d)save({...state,holidays:[...new Set([...state.holidays,d])].sort()});
    };
    document.querySelector('#backup').onclick=exportCapitalBackup;

    document.querySelector('#csv').onclick=()=>{
      const keys=['name','number','cuit','bank','start','due','amount','cost','status'];
      const quote=v=>'"'+String(v??'').replace(/^[=+@-]/,"'$&").replaceAll('"','""')+'"';
      download('capital.csv','\ufeff'+keys.join(';')+'\n'+
        state.checks.map(c=>keys.map(k=>quote(c[k])).join(';')).join('\n'),'text/csv');
    };

    document.querySelector('#restore').onchange=async e=>{
      try{
        const a=JSON.parse(await e.target.files[0].text());
        const next=Array.isArray(a)
          ? {...state,checks:a,balance:0,imported:false,movements:[]}:a;
        if(!validBackup(next))throw Error();
        if(confirm('¿Reemplazar todos los datos actuales por este respaldo?'))
          await save(next);
      }catch{alert('Respaldo inválido.');}
    };
  }
}

function validBackup(a){
  return a && Array.isArray(a.checks) &&
    Number.isFinite(a.balance) &&
    Array.isArray(a.movements) &&
    a.movements.every(entry => entry && (entry.type !== loanReceived ||
      (typeof entry.ref === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(entry.due) &&
        Number.isFinite(entry.amount) && entry.amount > 0))) &&
    Array.isArray(a.holidays) &&
    a.checks.every(c=>c && typeof c.id==='string' &&
      typeof c.name==='string' &&
      Number.isFinite(c.amount) && c.amount>0 &&
      Number.isFinite(c.cost) && c.cost>0 &&
      /^\d{4}-\d{2}-\d{2}$/.test(c.due) &&
      ['En cartera','Cobrado','Rechazado'].includes(c.status)) &&
    new Set(a.checks.map(c=>c.id)).size===a.checks.length;
}

function readDecimal(input) {
  const value = String(input ?? '').trim();
  if (!/^(?:[0-9]+(?:[.,][0-9]{0,2})?|[.,][0-9]{1,2})$/.test(value)) return NaN;
  return Number(value.replace(',', '.'));
}

const minimumCheckRate = 8;

function priceCheck(amount, rate, days, manualFee = '', actualPaid = '') {
  if (!Number.isFinite(amount) || amount <= 0 || !Number.isFinite(rate) || rate < 0
      || !Number.isFinite(days) || days < 0) return null;

  const minimumFee = Math.ceil(Math.round(amount * 100) * minimumCheckRate / 100) / 100;
  const automaticFee = Math.max(minimumFee, round(amount * rate / 100 * days / 30));
  const adjusted = manualFee !== '' || actualPaid !== '';
  const cost = actualPaid !== '' ? round(readDecimal(actualPaid))
    : round(amount - (manualFee !== '' ? readDecimal(manualFee) : automaticFee));
  if (!Number.isFinite(cost) || cost <= 0 || cost > amount) return null;

  return { cost, profit: round(amount - cost), adjusted };
}

function checkBalance(balance, cost, previousCost = 0) {
  const debit = round(cost - previousCost);
  return { debit, balance: round(balance - debit) };
}

const availableTone = balance => balance < 0 ? 'negative' : 'positive';

function calculate(f){
  const v=Object.fromEntries(new FormData(f));
  v.cuit = digitsOnly(v.cuit);
  v.number = digitsOnly(v.number);
  const rateEntered = v.rate.trim() !== '';
  v.amount=readDecimal(v.amount);
  v.rate=readDecimal(v.rate);
  const credit=clearing(v.due);
  const days=(Date.parse(credit)-Date.parse(v.start))/86400000;
  const price=priceCheck(v.amount, v.rate, days, v.fee, v.actual);
  const ok=rateEntered && price && v.start && v.due && v.due>=v.start;
  delete v.actual;
  delete v.fee;
  const old=state.checks.find(item=>item.id===edit?.id);
  const balance=price?checkBalance(state.balance,price.cost,old?.cost).balance:state.balance;

  document.querySelector('#calc').innerHTML=ok?`
    <small>Acreditación estimada: ${fmt(credit)}</small>
    <p>Plazo total: ${days} días</p>
    <small>Importe a desembolsar</small>
    <h2 class="gold">${money(price.cost)}</h2>
    <small>${price.adjusted?'Cobro manual':'Cobro calculado · mínimo 8%'}</small>
    <h2 class="positive">${money(price.profit)}</h2>
    <small>Rentabilidad efectiva: ${(price.profit/price.cost*100).toFixed(2)}%</small>
    <p>Disponible después de operar: <strong class="${availableTone(balance)}">${money(balance)}</strong></p>
  `:'Usá punto o coma para los decimales, sin separador de miles. Revisá las fechas y que el cobro sea menor al nominal.';
  return ok?{...v,cost:price.cost}:null;
}

async function collect(ids){
  if(saving)return;
  const list=state.checks.filter(c=>ids.includes(c.id)&&c.status!=='Cobrado');
  if(!list.length)return;
  const total=sum(list,c=>c.amount);
  if(!confirm(`¿Confirmás ${list.length} cobros por ${money(total)}?`))return;

  await save({
    ...state,
    balance:round(state.balance+total),
    checks:state.checks.map(c=>list.some(x=>x.id===c.id)
      ? {...c,status:'Cobrado',paidDate:today()}:c),
    movements:[...state.movements,...list.map(c=>({
      date:today(),type:'Cobro',amount:c.amount,ref:c.id
    }))]
  });
}

function movement(sign){
  const raw=prompt(sign===1?'Importe del aporte':'Importe del retiro');
  if(raw===null)return;
  const n=round(readDecimal(raw));
  if(!Number.isFinite(n)||n<=0){
    alert('Importe inválido. Ingresalo sin separador de miles.');
    return;
  }
  if(sign===-1&&n>state.balance){
    alert('Saldo insuficiente.');return;
  }
  save({...state,balance:round(state.balance+sign*n),
    movements:[...state.movements,{
      date:today(),type:sign===1?'Aporte':'Retiro',amount:sign*n
    }]});
}

const loanReceived = 'Préstamo recibido';
const loanRepaid = 'Devolución de préstamo';

function outstandingLoans(movements = state.movements) {
  const repaid = new Set(movements.filter(entry => entry.type === loanRepaid).map(entry => entry.ref));
  return movements.filter(entry => entry.type === loanReceived && !repaid.has(entry.ref))
    .sort((a, b) => a.due.localeCompare(b.due));
}

function loanSummary() {
  const loans = outstandingLoans();
  if (!loans.length) return '';
  const next = loans[0].due;
  return `<p>Deuda por préstamos: <strong>${money(sum(loans, loan => loan.amount))}</strong><br>
    ${next < today() ? 'Vencido desde' : 'Próximo vencimiento'}: ${fmt(next)}</p>`;
}

function loanList() {
  const loans = outstandingLoans();
  if (!loans.length) return '';
  return `<hr><h3>Préstamos por devolver</h3>${loanSummary()}${loans.map(loan => `
    <div class="loan-due">
      <p><strong>${esc(loan.lender || 'Préstamo recibido')}</strong> · ${money(loan.amount)}<br>
        ${loan.due < today() ? 'Vencido desde' : 'Vence el'} ${fmt(loan.due)}</p>
      <button type="button" data-repay-loan="${esc(loan.ref)}">Marcar devuelto</button>
    </div>`).join('')}`;
}

function balanceWithLoan(data, entry) {
  return {
    ...data,
    balance: round(data.balance + entry.amount),
    movements: [...data.movements, entry]
  };
}

function bindLoans() {
  const form = document.querySelector('#receivedLoanForm');
  const error = document.querySelector('#receivedLoanError');
  document.querySelector('#receiveLoan').onclick = () => {
    form.hidden = false;
    form.elements.lender.focus();
  };
  document.querySelector('#cancelReceivedLoan').onclick = () => {
    form.reset();
    error.textContent = '';
    form.hidden = true;
  };
  form.onsubmit = async event => {
    event.preventDefault();
    if (saving) return;
    const date = today();
    const values = new FormData(form);
    const amount = round(readDecimal(values.get('amount')));
    const due = values.get('due');
    if (!Number.isFinite(amount) || amount <= 0 || !form.elements.due.validity.valid || due < date) {
      error.textContent = 'Ingresá un importe válido y un vencimiento de hoy en adelante.';
      return;
    }
    await save(balanceWithLoan(state, {
      type: loanReceived, ref: crypto.randomUUID(), date, due, amount,
      lender: values.get('lender').trim()
    }));
  };
  main.querySelectorAll('[data-repay-loan]').forEach(button => {
    button.onclick = async () => {
      if (saving) return;
      const loan = outstandingLoans().find(item => item.ref === button.dataset.repayLoan);
      if (!loan) return;
      if (!confirm(`¿Registrar la devolución de ${money(loan.amount)}? Se descontará del disponible.`)) return;
      await save(balanceWithLoan(state, {
        type: loanRepaid, ref: loan.ref, date: today(), amount: -loan.amount
      }));
    };
  });
}

function excelDate(v){
  if(v instanceof Date && Number.isFinite(+v)){
    return `${v.getFullYear()}-${String(v.getMonth()+1).padStart(2,'0')}-${String(v.getDate()).padStart(2,'0')}`;
  }
  if(typeof v==='number'){
    const d=XLSX.SSF.parse_date_code(v);
    if(d)return `${d.y}-${String(d.m).padStart(2,'0')}-${String(d.d).padStart(2,'0')}`;
  }
  if(typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v))return v;
  return '';
}

async function importExcel(e){
  const file=e.target.files[0];
  if(!file)return;
  const preview=document.querySelector('#preview');
  try{
    if(typeof XLSX==='undefined')throw Error('Conectate a internet para cargar el lector Excel.');

    const wb=XLSX.read(await file.arrayBuffer(),{type:'array',cellDates:true});
    const ws=wb.Sheets['Hoja2'];
    if(!ws)throw Error('No se encontró Hoja2.');

    const rows=XLSX.utils.sheet_to_json(ws,{header:1,range:"A1:I1000",defval:null,blankrows:true});
    const balance=Number(ws.E2?.v);
    if(!Number.isFinite(balance))throw Error('Saldo E2 inválido.');

    const imported=[];
    const seen=new Set();
    for(const r of rows.slice(4)){
      if(typeof r[3]!=='number'||r[3]<=0)continue;
      const number=String(r[1]??'');
      const amount=round(r[3]);
      const cost=round(Math.abs(Number(r[4])));
      const due=excelDate(r[7]);
      const start=excelDate(r[2]);
      const recovery=Number(r[5]||0);
      if(!number||!due||!Number.isFinite(cost)||cost<=0)
        throw Error('Revisá la operación '+number);
      if(recovery!==0&&Math.abs(recovery-amount)>0.01)
        throw Error('Recupero parcial o diferente en operación '+number);
      const id='excel-'+number;
      if(seen.has(id))throw Error('Número repetido: '+number);
      seen.add(id);
      imported.push({
        id,name:'Operación N° '+number,number,
        cuit:'',bank:'',amount,cost,start,due,
        rate:null,status:recovery>0?'Cobrado':'En cartera'
      });
    }

    if(!imported.length)throw Error('No se encontraron operaciones.');

    const fresh=imported.filter(c=>!state.checks.some(x=>x.id===c.id));
    const p=imported.filter(pending);
    const initial=!state.imported&&state.checks.length===0;

    preview.innerHTML=`
      <section>
        <h3>Vista previa</h3>
        <p>Operaciones: ${imported.length}<br>
        Cobradas: ${imported.length-p.length}<br>
        Pendientes: ${p.length}<br>
        Nuevas: ${fresh.length}<br>
        Duplicadas: ${imported.length-fresh.length}</p>
        <p>Saldo del Excel: ${money(balance)}</p>
        ${initial && outstandingLoans().length
          ? '<p>Los préstamos ya registrados se sumarán al saldo del Excel.</p>' : ''}
        <p>Capital pendiente: ${money(sum(p,c=>c.cost))}</p>
        <p>${initial?'Se importará el saldo inicial de E2.':
          'El saldo actual no será reemplazado automáticamente.'}</p>
        <button id="doImport">Confirmar importación</button>
      </section>`;

    document.querySelector('#doImport').onclick=async()=>{
      if(saving)return;
      if(!initial&&fresh.length){
        alert('Para evitar inconsistencias de saldo, esta versión solo admite la importación histórica inicial. Los nuevos cheques se cargan desde Nuevo.');
        return;
      }
      if(!fresh.length){alert('No hay operaciones nuevas.');return;}
      if(!confirm('¿Importar historial y saldo inicial?'))return;
      const ok=await save({
        ...state,
        checks:[...state.checks,...fresh],
        balance:round(balance + sum(outstandingLoans(), loan => loan.amount)),
        imported:true,
        movements:[...state.movements,{
          date:today(),type:'Saldo inicial Excel',amount:round(balance)
        }]
      });
      if(ok)go('Inicio');
    };
  }catch(err){
    preview.textContent='Error: '+err.message;
  }
}

const capitalBackupReminderKey = 'capittal-backup-reminder-day';

function dismissCapitalBackupReminder() {
  try { localStorage.setItem(capitalBackupReminderKey, today()); } catch {}
  main.querySelector('#capitalBackupReminder')?.remove();
}

function exportCapitalBackup() {
  download(`capittal-respaldo-${today()}.json`, JSON.stringify(state), 'application/json');
  dismissCapitalBackupReminder();
}

function renderCapitalBackupReminder() {
  if (!db || main.querySelector('#capitalBackupReminder') ||
      (!state.checks.length && !state.movements.length && !state.balance)) return;
  let last;
  try { last = localStorage.getItem(capitalBackupReminderKey); } catch {}
  if (last === today()) return;
  main.insertAdjacentHTML('afterbegin', `
    <section id="capitalBackupReminder" aria-label="Recordatorio de respaldo">
      <strong>Copia de seguridad</strong>
      <p>Descargá una copia para guardar en iCloud Drive.</p>
      <div class="row">
        <button type="button" id="downloadCapitalReminder">Descargar copia</button>
        <button type="button" id="dismissCapitalReminder">Ahora no</button>
      </div>
    </section>`);
  main.querySelector('#downloadCapitalReminder').onclick = exportCapitalBackup;
  main.querySelector('#dismissCapitalReminder').onclick = dismissCapitalBackupReminder;
}

function download(name,body,type){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([body],{type}));
  a.download=name;
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}

document.addEventListener('click',e=>{
  const b=e.target.closest('button');
  if(!b||saving)return;
  const d=b.dataset;
  if(d.tab)go(d.tab);
  if(d.collect)collect([d.collect]);
  if(d.edit){
    edit=state.checks.find(c=>c.id===d.edit);
    tab='Nuevo';render();
  }
  if(d.reject&&confirm('¿Marcar como rechazado?')){
    save({...state,checks:state.checks.map(c=>
      c.id===d.reject&&pending(c)?{...c,status:'Rechazado'}:c)});
  }
  if(d.holiday){
    save({...state,holidays:state.holidays.filter(x=>x!==d.holiday)});
  }
});

document.addEventListener('visibilitychange',()=>{
  if (!document.hidden && db && !saving) {
    if (tab === 'Inicio') render();
    else renderCapitalBackupReminder();
  }
});

if('serviceWorker'in navigator){
  navigator.serviceWorker.register('./sw.js').catch(console.error);
}

/* CAPITTAL MIDNIGHT
   Gestión de depósitos y acreditaciones */

function businessDay(date) {
  if (!date) return '';
  const d = new Date(date + 'T12:00:00Z');
  if (!Number.isFinite(+d)) return '';

  while (
    d.getUTCDay() === 0 ||
    d.getUTCDay() === 6 ||
    state.holidays.includes(iso(d))
  ) {
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return iso(d);
}

function depositDue(c) {
  return businessDay(c.due);
}

function creditDate(c) {
  return clearing(
    businessDay(c.depositDate || c.due)
  );
}

function needsDeposit(c) {
  return pending(c) &&
    !c.depositDate &&
    depositDue(c) <= today();
}

function needsCredit(c) {
  return pending(c) &&
    !!c.depositDate &&
    creditDate(c) <= today();
}

function nextAction(c) {
  return c.depositDate
    ? creditDate(c)
    : depositDue(c);
}

status = function(c) {
  if (!pending(c)) return c.status;

  if (needsCredit(c))
    return 'Pendiente de acreditación';

  if (c.depositDate)
    return 'Depositado · En clearing';

  if (needsDeposit(c))
    return depositDue(c) < today()
      ? 'Depósito atrasado'
      : 'Para depositar hoy';

  return 'En cartera';
};

async function confirmDeposits(ids) {
  if (saving) return;

  const list = state.checks.filter(c =>
    ids.includes(c.id) &&
    pending(c) &&
    !c.depositDate &&
    c.due <= today()
  );

  if (!list.length) {
    alert('Seleccioná los cheques a depositar.');
    return;
  }

  const date = prompt(
    'Fecha real del depósito (AAAA-MM-DD)',
    today()
  );

  if (date === null) return;

  const parsed = new Date(date + 'T12:00:00Z');

  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !Number.isFinite(+parsed) ||
    iso(parsed) !== date ||
    date > today() ||
    businessDay(date) !== date ||
    list.some(c => date < c.due)
  ) {
    alert('Ingresá una fecha hábil válida.');
    return;
  }

  if (!confirm(
    `¿Confirmás ${list.length} depósitos por ` +
    money(sum(list,c=>c.amount)) + '?'
  )) return;

  await save({
    ...state,
    checks: state.checks.map(c =>
      list.some(x => x.id === c.id)
        ? {...c, depositDate: date}
        : c
    ),
    movements: [
      ...state.movements,
      ...list.map(c => ({
        date,
        type: 'Depósito de cheque',
        amount: 0,
        ref: c.id
      }))
    ]
  });
}

function actionPanel(list, type) {
  if (!list.length) return '';

  const deposit = type === 'deposit';
  const cls = deposit ? 'toDeposit' : 'toCredit';

  return `
    <section class="attention">
      <small>
        ${deposit
          ? 'DEPÓSITOS PENDIENTES'
          : 'ACREDITACIONES PENDIENTES'}
      </small>

      <h3>
        ${list.length} cheque${list.length===1?'':'s'}
        ${deposit?'para depositar':'para confirmar'}
      </h3>

      <h2 class="positive">
        ${money(sum(list,c=>c.amount))}
      </h2>

      ${list.map(c=>`
        <label class="checkrow">
          <input type="checkbox"
            class="${cls}"
            value="${esc(c.id)}"
            checked>
          <span>
            ${esc(c.name)}<br>
            <small>
              ${deposit
                ? 'Vence: '+fmt(c.due)
                : 'Acreditación: '+fmt(creditDate(c))}
              ${deposit && depositDue(c)<today()
                ? ' · ATRASADO':''}
            </small>
          </span>
          <span class="movement-amount"><strong>${money(c.amount)}</strong>${tab === 'Agenda' ? bankLogo(c.bank) : ''}</span>
        </label>
      `).join('')}

      <p id="${cls}Total"></p>

      <button id="${cls}Confirm">
        ${deposit
          ? 'Marcar como depositados'
          : 'Confirmar cobros seleccionados'}
      </button>
    </section>`;
}

function bindPanel(list,type) {
  const deposit = type === 'deposit';
  const cls = deposit ? 'toDeposit' : 'toCredit';

  const button =
    document.querySelector('#'+cls+'Confirm');

  if (!button) return;

  const selected = () =>
    [...document.querySelectorAll(
      '.'+cls+':checked'
    )].map(x=>x.value);

  const refresh = () => {
    const ids = selected();
    const total = sum(
      list.filter(c=>ids.includes(c.id)),
      c=>c.amount
    );

    document.querySelector('#'+cls+'Total')
      .textContent = deposit
        ? 'Total seleccionado: '+money(total)
        : 'Nuevo disponible: '+
          money(state.balance+total);

    button.disabled = !ids.length;
  };

  document.querySelectorAll('.'+cls)
    .forEach(x=>x.onchange=refresh);

  button.onclick = () => deposit
    ? confirmDeposits(selected())
    : collect(selected());

  refresh();
}

const originalCollect = collect;

collect = async function(ids) {
  const list = state.checks.filter(c =>
    ids.includes(c.id) &&
    c.status !== 'Cobrado'
  );

  if (list.some(c =>
    pending(c) && !c.depositDate
  )) {
    alert('Primero registrá el depósito del cheque.');
    return;
  }

  if (list.some(c =>
    pending(c) && creditDate(c)>today()
  )) {
    if (!confirm(
      'La acreditación estimada todavía no llegó. '+
      '¿El dinero ya está acreditado?'
    )) return;
  }

  await originalCollect(ids);
};

// Bancos de la nómina del BCRA, agosto de 2026.
const banks = [
  ["007", "Galicia"],
  ["011", "Banco Nación"],
  ["014", "Banco Provincia de Buenos Aires"],
  ["015", "ICBC"],
  ["016", "Citibank"],
  ["017", "BBVA"],
  ["020", "Bancor"],
  ["027", "Supervielle"],
  ["029", "Banco Ciudad"],
  ["034", "Banco Patagonia"],
  ["044", "Banco Hipotecario"],
  ["045", "Banco de San Juan"],
  ["065", "Banco Municipal de Rosario"],
  ["072", "Santander"],
  ["083", "Banco del Chubut"],
  ["086", "Banco de Santa Cruz"],
  ["093", "Banco de La Pampa"],
  ["094", "Banco de Corrientes"],
  ["097", "Banco Provincia del Neuquén"],
  ["131", "Bank of China"],
  ["143", "Brubank"],
  ["147", "Bibank"],
  ["165", "JPMorgan Chase Bank"],
  ["191", "Banco Credicoop"],
  ["198", "Banco de Valores"],
  ["247", "Banco Roela"],
  ["254", "Banco Mariva"],
  ["266", "BNP Paribas"],
  ["268", "Banco Provincia de Tierra del Fuego"],
  ["269", "Banco República Oriental del Uruguay"],
  ["277", "Banco Sáenz"],
  ["281", "Banco Meridian"],
  ["285", "Banco Macro"],
  ["299", "Banco Comafi"],
  ["300", "BICE"],
  ["301", "Banco Piano"],
  ["305", "Banco Julio"],
  ["309", "Banco Rioja"],
  ["310", "Banco del Sol"],
  ["311", "Nuevo Banco del Chaco"],
  ["312", "Banco VOII"],
  ["315", "Banco de Formosa"],
  ["319", "Banco CMF"],
  ["321", "Banco de Santiago del Estero"],
  ["322", "Banco Industrial (BIND)"],
  ["330", "Nuevo Banco de Santa Fe"],
  ["331", "Banco Cetelem"],
  ["332", "Banco de Servicios Financieros Carrefour"],
  ["338", "Banco de Servicios y Transacciones"],
  ["339", "RCI Banque"],
  ["340", "BACS"],
  ["341", "Banco Masventas"],
  ["384", "Ualá Bank"],
  ["386", "Nuevo Banco de Entre Ríos"],
  ["389", "Banco Columbia"],
  ["426", "Banco Bica"],
  ["431", "Banco Coinag"],
  ["432", "Banco de Comercio"],
  ["435", "Banco Sucrédito Regional"],
  ["448", "Banco Dino"],
].sort(([codeA], [codeB]) => Number(codeA) - Number(codeB));

const banksWithLogos = [
  ['015', 'icbc', 'ICBC', /^icbc argentina$/],

  ['007', 'galicia', 'Banco Galicia', /^galicia(?: y (?:buenos aires|bs as))?$/],
  ['011', 'nacion', 'Banco Nación', /^(?:la )?nacion(?: argentina)?$/],
  ['014', 'provincia', 'Banco Provincia', /^provincia(?: de buenos aires)?$/],
  ['017', 'bbva', 'BBVA', /^(?:bbva(?: frances| argentina)?|frances)$/],
  ['027', 'supervielle', 'Banco Supervielle', /^supervielle$/],
  ['029', 'ciudad', 'Banco Ciudad', /^ciudad(?: de buenos aires)?$/],
  ['034', 'patagonia', 'Banco Patagonia', /^patagonia$/],
  ['093', 'bapro-pampa', 'Banco de La Pampa', /^la pampa$/],
  ['072', 'santander', 'Santander', /^santander(?: rio| argentina)?$/],
  ['285', 'macro', 'Banco Macro', /^macro$/],
  ['299', 'comafi', 'Banco Comafi', /^comafi$/]
];

function normalizeBank(bank) {
  return String(bank ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
    .replace(/^banco (?:de )?/, '')
    .replace(/ (?:s a( u)?|sau?)$/, '').trim();
}

function bankCode(bank) {
  const name = normalizeBank(bank);
  if (!name) return '';
  const code = /^\d{1,5}$/.test(name) ? String(Number(name)).padStart(3, '0') : '';
  const canonical = banks.find(([number, label]) => number === code || normalizeBank(label) === name);
  if (canonical) return canonical[0];
  if (/^industrial and commercial bank of china(?: argentina)?$/.test(name)) return '015';
  return banksWithLogos.find(([, , , alias]) => alias.test(name))?.[0] ?? '';
}

function bankOptions(savedBank) {
  const current = String(savedBank ?? '').trim();
  const code = bankCode(current);
  const legacy = current && !code
    ? `<option value="${esc(current)}" selected>${esc(current)} (guardado)</option>`
    : '';
  return '<option value="">Seleccionar banco</option>' + legacy +
    banks.map(([number, label]) =>
      `<option value="${esc(label)}"${number === code ? ' selected' : ''}>${number} ${esc(label)}</option>`
    ).join('');
}

function bankLogo(bank) {
  const code = bankCode(bank);
  const match = banksWithLogos.find(([number]) => number === code);
  if (!match) return '';
  const [, file, label] = match;
  return `<img class="bank-logo" src="./bank-${file}.png" alt="${label}" width="24" height="24">`;
}

main.addEventListener('error', event => {
  if (event.target instanceof HTMLImageElement && event.target.classList.contains('bank-logo')) {
    event.target.remove();
  }
}, true);

const originalRender = render;

render = function() {
  originalRender();

  const p = state.checks.filter(pending);

  const deposits = p.filter(needsDeposit)
    .sort((a,b)=>a.due.localeCompare(b.due));

  const credits = p.filter(needsCredit)
    .sort((a,b)=>
      creditDate(a).localeCompare(creditDate(b))
    );

  if (tab === 'Inicio') {

    main.querySelectorAll('section.attention')
      .forEach(el=>el.remove());

    main.querySelector('section')
      ?.insertAdjacentHTML(
        'afterend',
        actionPanel(deposits,'deposit')+
        actionPanel(credits,'credit')
      );

    bindPanel(deposits,'deposit');
    bindPanel(credits,'credit');

    const heading = [...main.children].find(el =>
      el.tagName==='H3' &&
      el.textContent==='Próximos cobros'
    );

    if (heading) {
      heading.textContent = 'Próximos movimientos';

      let node = heading.nextElementSibling;

      while (node && node.tagName!=='BUTTON') {
        const next = node.nextElementSibling;
        node.remove();
        node = next;
      }

      heading.insertAdjacentHTML(
        'afterend',
        p.slice().sort((a,b)=>
          nextAction(a).localeCompare(nextAction(b))
        ).slice(0,5).map(c=>`
          <section>
            <small>
              ${c.depositDate
                ? 'ACREDITACIÓN':'DEPÓSITO'}
              · ${fmt(nextAction(c))}
            </small>
            <h3>${esc(c.name)}</h3>
            <div class="movement-amount"><strong>${money(c.amount)}</strong>${bankLogo(c.bank)}</div>
          </section>
        `).join('') ||
        '<p>Sin operaciones pendientes.</p>'
      );
    }
  }

  if (tab === 'Agenda') {

    const list = p.slice().sort((a,b)=>
      nextAction(a).localeCompare(nextAction(b))
    );

    main.innerHTML = `
      <h2>Agenda</h2>

      ${actionPanel(deposits,'deposit')}
      ${actionPanel(credits,'credit')}

      <h3>Calendario de operaciones</h3>

      ${list.map(c=>`
        <section>
          <div class="check-card-top"><small>${esc(status(c))}</small>${bankLogo(c.bank)}</div>
          <h3>${fmt(nextAction(c))}</h3>
          <p>${esc(c.name)}</p>

          <h2 class="positive">
            ${money(c.amount)}
          </h2>

          <p>
            Vencimiento: ${fmt(c.due)}<br>
            Depósito:
            ${c.depositDate
              ? fmt(c.depositDate)
              : 'Pendiente · '+fmt(depositDue(c))}
            <br>
            Acreditación estimada:
            ${fmt(creditDate(c))}
          </p>
        </section>
      `).join('') ||
      '<p>Sin operaciones pendientes.</p>'}
    `;

    bindPanel(deposits,'deposit');
    bindPanel(credits,'credit');
  }

  if (tab === 'Cartera') {
    const search = document.querySelector('#search');
    const records = document.querySelector('#records');

    const show = () => {
      const q = search.value.toLowerCase();

      records.innerHTML = state.checks.slice()
        .sort((a,b)=>{
  if(pending(a)!==pending(b))
    return pending(a)?-1:1;

  return (a.depositDate || depositDue(a))
    .localeCompare(b.depositDate || depositDue(b));
})
        .filter(c=>
          [c.name,c.number,c.cuit,status(c)]
          .join(' ').toLowerCase().includes(q)
        ).map(c=>`
          <section>
            <div class="check-card-top"><small>${esc(status(c))}</small>${bankLogo(c.bank)}</div>
            <h3>${esc(c.name)}</h3>

            <h2 class="gold">
              ${money(c.amount)}
            </h2>

            <p>
              Compra: ${fmt(c.start)}<br>
              Vencimiento: ${fmt(c.due)}<br>
              Depósito:
              ${c.depositDate
                ? fmt(c.depositDate)
                : pending(c)
                  ? 'Pendiente'
                  : 'Sin registro'}
              <br>
              Acreditación estimada:
              ${fmt(creditDate(c))}<br>
              Cheque: ${esc(c.number)}<br>
              CUIT: ${esc(c.cuit)}<br>
              Banco: ${esc(c.bank)}<br>
              Pagado: ${money(c.cost)}<br>
              Utilidad: ${money(gain(c))}
            </p>

            <div class="row">
              ${pending(c)&&!c.depositDate&&needsDeposit(c)
                ? `<button data-register-deposit="${esc(c.id)}">
                    Depositado
                   </button>`:''}

              ${pending(c) || c.status==='Rechazado'
                ? `<button data-collect="${esc(c.id)}">
                    Cobrado
                   </button>`:''}

              ${c.status!=='Cobrado'
                ? `<button data-edit="${esc(c.id)}">
                    Editar
                   </button>`:''}

              ${pending(c)
                ? `<button class="danger"
                    data-reject="${esc(c.id)}">
                    Rechazado
                   </button>`:''}
            </div>
          </section>
        `).join('') ||
        '<p>No hay operaciones.</p>';
    };

    search.oninput = show;
    show();
  }

  if (tab === 'Ajustes') {
    const footer = main.lastElementChild;

    if (footer?.tagName === 'SMALL') {
      footer.textContent =
        'CAPITTAL MIDNIGHT · PRIVATE FINANCE';
    }

    document.querySelector('#csv').onclick = () => {
      const keys = [
        'name','number','cuit','bank',
        'start','due','amount','cost',
        'status','depositDate','paidDate'
      ];

      const quote = v => '"'+String(v??'')
        .replace(/^[=+@-]/,"'$&")
        .replaceAll('"','""')+'"';

      download(
        'capittal.csv',
        '\ufeff'+keys.join(';')+'\n'+
        state.checks.map(c=>
          keys.map(k=>quote(c[k])).join(';')
        ).join('\n'),
        'text/csv'
      );
    };
  }
};

document.addEventListener('click',e=>{
  const b = e.target.closest(
    '[data-register-deposit]'
  );

  if (b && !saving) {
    confirmDeposits([b.dataset.registerDeposit]);
  }
});

/* CAPITTAL MIDNIGHT
   Simulador de cotizaciones múltiples */

let quoteRate = '8';
let quoteStart = today();
let quoteChecks = [
  {amount:'',due:today()}
];

function renderQuote() {

  main.innerHTML = `
    <h2>Simulador</h2>

    <section>
      <small>COTIZACIÓN MÚLTIPLE</small>

      <label>Tasa cada 30 días (%)
        <input id="quoteRate" type="text" inputmode="decimal"
          value="${esc(quoteRate)}">
      </label>

      <label>Fecha de cotización
        <input id="quoteStart" type="date"
          value="${esc(quoteStart)}">
      </label>
    </section>

    <div id="quoteChecks"></div>

    <button id="quoteAdd">
      + Agregar otro cheque
    </button>

    <section id="quoteSummary"></section>

    <button id="quoteCopy">
      Copiar cotización
    </button>

    <button id="quoteShare">
      Compartir por WhatsApp
    </button>

    <button id="quoteReset">
      Limpiar simulación
    </button>

    <p><small>
      Esta simulación no modifica tu capital
      ni registra operaciones.
    </small></p>
  `;

  document.querySelector('#quoteRate')
    .oninput = e => {
      quoteRate = e.target.value;
      updateQuote();
    };

  document.querySelector('#quoteStart')
    .oninput = e => {
      quoteStart = e.target.value;
      updateQuote();
    };

  document.querySelector('#quoteAdd')
    .onclick = () => {
      quoteChecks.push({
        amount:'',
        due:quoteStart || today()
      });
      drawQuoteChecks();
    };

  document.querySelector('#quoteReset')
    .onclick = () => {
      if(!confirm('¿Limpiar cotización actual?'))
        return;

      quoteRate = '8';
      quoteStart = today();
      quoteChecks = [
        {amount:'',due:today()}
      ];

      renderQuote();
    };

  document.querySelector('#quoteCopy')
    .onclick = async () => {
      const text = quoteText();
      if(!text)return;

      try {
        await navigator.clipboard.writeText(text);
        alert('Cotización copiada.');
      } catch(e) {
        prompt('Copiá la cotización:',text);
      }
    };

  document.querySelector('#quoteShare')
    .onclick = () => {
      const text = quoteText();
      if(!text)return;

      window.open(
        'https://wa.me/?text='+
        encodeURIComponent(text),
        '_blank'
      );
    };

  drawQuoteChecks();
}

function drawQuoteChecks() {

  document.querySelector('#quoteChecks')
    .innerHTML = quoteChecks.map((c,i)=>`
      <section>
        <div class="row">
          <h3>Cheque ${i+1}</h3>

          ${quoteChecks.length>1?`
            <button class="danger"
              data-quote-remove="${i}">
              Eliminar
            </button>
          `:''}
        </div>

        <label>Importe nominal ($)
          <input type="text" inputmode="decimal"
            data-quote-amount="${i}"
            placeholder="0,00"
            value="${esc(c.amount)}">
        </label>

        <label>Vencimiento
          <input type="date"
            data-quote-due="${i}"
            value="${esc(c.due)}">
        </label>

        <label>Importe a cobrar manualmente (opcional)
          <input type="text" inputmode="decimal"
            data-quote-fee="${i}"
            placeholder="Automático · mínimo 8%"
            value="${esc(c.fee)}">
        </label>

        <div id="quoteResult${i}"></div>
      </section>
    `).join('');

  document.querySelectorAll(
    '[data-quote-amount]'
  ).forEach(el=>{
    el.oninput=()=>{
      quoteChecks[Number(
        el.dataset.quoteAmount
      )].amount=el.value;

      updateQuote();
    };
  });

  document.querySelectorAll(
    '[data-quote-due]'
  ).forEach(el=>{
    el.oninput=()=>{
      quoteChecks[Number(
        el.dataset.quoteDue
      )].due=el.value;

      updateQuote();
    };
  });

  document.querySelectorAll('[data-quote-fee]').forEach(el=>{
    el.oninput=()=>{
      quoteChecks[Number(el.dataset.quoteFee)].fee=el.value;
      updateQuote();
    };
  });

  document.querySelectorAll(
    '[data-quote-remove]'
  ).forEach(el=>{
    el.onclick=()=>{
      quoteChecks.splice(
        Number(el.dataset.quoteRemove),1
      );
      drawQuoteChecks();
    };
  });

  updateQuote();
}

function quoteResults() {

  const rate = readDecimal(quoteRate);

  return quoteChecks.map(c=>{

    const amount = readDecimal(c.amount);
    const deposit = businessDay(c.due);
    const credit = clearing(deposit);

    const days = (
      Date.parse(credit) -
      Date.parse(quoteStart)
    ) / 86400000;

    const price = priceCheck(amount, rate, days, c.fee);
    const valid = quoteRate.trim()!=='' && !!price &&
      !!quoteStart && !!c.due && c.due>=quoteStart;

    return {
      amount,
      due:c.due,
      deposit,
      credit,
      days,
      ...price,
      valid
    };
  });
}

function updateQuote() {

  const results = quoteResults();

  results.forEach((r,i)=>{

    const el = document.querySelector(
      '#quoteResult'+i
    );

    if(!el)return;

    el.innerHTML = r.valid?`
      <hr>

      <small>Fecha prevista de depósito</small>
      <p>${fmt(r.deposit)}</p>

      <small>Acreditación estimada</small>
      <p>${fmt(r.credit)} · ${r.days} días</p>

      <small>A desembolsar</small>
      <h3 class="gold">
        ${money(r.cost)}
      </h3>

      <small>${r.adjusted?'Cobro manual':'Cobro calculado · mínimo 8%'}</small>
      <h3 class="positive">
        ${money(r.profit)}
      </h3>
    `:`
      <small>
        Usá punto o coma para los decimales, sin separador de miles. Revisá las fechas y que el cobro sea menor al nominal.
      </small>
    `;
  });

  const valid = results.every(r=>r.valid);

  const summary =
    document.querySelector('#quoteSummary');

  document.querySelector('#quoteCopy')
    .disabled=!valid;

  document.querySelector('#quoteShare')
    .disabled=!valid;

  if(!valid){
    summary.innerHTML=`
      <small>RESUMEN DE COTIZACIÓN</small>
      <p>Completá todos los cheques.</p>
    `;
    return;
  }

  const nominal = sum(results,r=>r.amount);
  const cost = sum(results,r=>r.cost);
  const profit = sum(results,r=>r.profit);
  const { balance } = checkBalance(state.balance,cost);

  summary.innerHTML=`
    <small>RESUMEN DE COTIZACIÓN</small>

    <p>Cantidad de cheques:
      ${results.length}
    </p>

    <small>Importe nominal total</small>
    <h2 class="gold">
      ${money(nominal)}
    </h2>

    <hr>

    <small>TOTAL A DESEMBOLSAR</small>
    <h2 class="positive">
      ${money(cost)}
    </h2>

    <hr>

    <small>GANANCIA TOTAL</small>
    <h2 class="positive">
      ${money(profit)}
    </h2>

    <p>Rentabilidad efectiva:
      ${(profit/cost*100).toFixed(2)}%
    </p>

    <hr>

    <small>Disponible actual</small>
    <h3>${money(state.balance)}</h3>

    <small>Disponible después de operar</small>
    <h3 class="${availableTone(balance)}">
      ${money(balance)}
    </h3>

    ${balance<0?`
      <p class="negative">Si registrás estas operaciones, el disponible quedará en negativo.</p>
    `:''}
  `;
}

function quoteText() {

  const results = quoteResults();

  if(!results.every(r=>r.valid)){
    alert('Completá todos los cheques.');
    return '';
  }

  const lines = [
    '*CAPITTAL | PRIVATE FINANCE*',
    '',
    '*COTIZACIÓN DE CHEQUES*',
    'Fecha: '+fmt(quoteStart),
    'Tasa de referencia: '+quoteRate+'% cada 30 días',
    ''
  ];

  results.forEach((r,i)=>{
    lines.push(
      '*Cheque '+(i+1)+'*',
      'Importe: '+money(r.amount),
      'Vencimiento: '+fmt(r.due),
      'Neto: '+money(r.cost),
      ''
    );
  });

  lines.push(
    'Cantidad: '+results.length+' cheques',
    'Total nominal: '+
      money(sum(results,r=>r.amount)),
    '',
    '*TOTAL NETO: '+
      money(sum(results,r=>r.cost))+'*',
    '',
    'Cotización sujeta a confirmación.'
  );

  return lines.join('\n');
}

const renderBeforeQuote = render;

render = function() {

  if(tab==='Simular'){

    nav.innerHTML = [
      'Inicio','Cartera','Nuevo',
      'Simular','Ajustes'
    ].map(t=>`
      <button data-tab="${t}"
        class="${tab===t?'active':''}">
        ${t}
      </button>
    `).join('');

    renderQuote();
    return;
  }

  renderBeforeQuote();
};

/* CAPITTAL MIDNIGHT
   Reportes financieros mensuales */

let reportMonth = today().slice(0,7);
let reportDay = today();
const selectedDailyChecks = new Set();

const reportMonths = [
  'Enero','Febrero','Marzo',
  'Abril','Mayo','Junio',
  'Julio','Agosto','Septiembre',
  'Octubre','Noviembre','Diciembre'
];

function reportShift(month,offset) {
  const d = new Date(month+'-01T12:00:00Z');
  d.setUTCMonth(d.getUTCMonth()+offset);
  return iso(d).slice(0,7);
}

function reportLabel(month) {
  return reportMonths[Number(month.slice(5,7))-1]
    +' '+month.slice(0,4);
}

function reportActualDate(c) {
  if(c.paidDate)return c.paidDate;

  const movement = state.movements
    .slice().reverse().find(m=>
      m.type==='Cobro' && m.ref===c.id
    );

  return movement?.date || '';
}

function reportDate(c) {
  return reportActualDate(c) || creditDate(c);
}

function reportData(month) {

  const paid = state.checks.filter(c=>
    c.status==='Cobrado' &&
    reportDate(c).slice(0,7)===month
  );

  const projected = state.checks.filter(c=>
    pending(c) &&
    creditDate(c).slice(0,7)===month
  );

  const estimated = paid.filter(c=>
    !reportActualDate(c)
  );

  return {
    paid,
    projected,
    estimated,
    profit:sum(paid,gain),
    confirmedProfit:sum(
      paid.filter(c=>reportActualDate(c)),gain
    ),
    estimatedProfit:sum(estimated,gain),
    futureProfit:sum(projected,gain),
    recovered:sum(paid,c=>c.cost),
    credited:sum(paid,c=>c.amount)
  };
}

function reportChart(month) {

  const data = Array.from({length:6},(_,i)=>{
    const m = reportShift(month,i-5);

    return {
      month:m,
      value:reportData(m).profit
    };
  });

  const max = Math.max(
    1,...data.map(d=>Math.abs(d.value))
  );

  return `
    <div style="
      display:flex;
      align-items:flex-end;
      gap:8px;
      height:170px;
      padding-top:12px;
    ">
      ${data.map((d,i)=>`
        <div style="
          flex:1;
          min-width:0;
          text-align:center;
        ">
          <small style="
            font-size:9px;
            white-space:nowrap;
          ">
            ${(d.value/1000).toLocaleString(
              'es-AR',
              {maximumFractionDigits:0}
            )}k
          </small>

          <div style="
            height:120px;
            display:flex;
            align-items:flex-end;
            justify-content:center;
            margin:6px 0;
          ">
            <div style="
              width:70%;
              height:${Math.max(
                2,Math.abs(d.value)/max*120
              )}px;
              border-radius:5px 5px 0 0;
              background:${d.value<0
                ?'#ef7777'
                :i===5?'#58b9dc':'#505861'};
            "></div>
          </div>

          <small>
            ${reportMonths[
              Number(d.month.slice(5,7))-1
            ].slice(0,3)}
          </small>
        </div>
      `).join('')}
    </div>
  `;
}

function renderPortfolioSummary() {
  const p = state.checks.filter(pending);
  const paid = state.checks.filter(c => c.status==='Cobrado');
  const rejected = state.checks.filter(c => c.status==='Rechazado');
  const invested = sum(p,c=>c.cost);
  const risk = sum(rejected,c=>c.cost);
  const nominal = sum(p,c=>c.amount);
  const loanDebt = sum(outstandingLoans(), loan => loan.amount);

  document.querySelector('#reportPortfolio').innerHTML = `
      <h3>Resumen de cartera</h3>
      <section>
        <small>CAPITAL TOTAL ACTUAL</small>
        <h2 class="gold">${money(state.balance+invested+risk-loanDebt)}</h2>
      </section>
      <div class="grid">
        ${card('Capital invertido',money(invested))}
        ${card('Pendiente de cobro',money(nominal))}
        ${card('Ganancia pendiente',money(sum(p,gain)))}
        ${card('Ganancia histórica',money(sum(paid,gain)))}
        ${card('Capital proyectado',money(state.balance+nominal+risk-loanDebt))}
        ${loanDebt ? card('Deuda por préstamos',money(loanDebt)) : ''}
        ${card('Capital en riesgo',money(risk))}
        ${card('Cobrados',paid.length)}
      </div>
    `;
}

function dailyOperations(date) {
  const loaded = new Map();
  for (const movement of state.movements) {
    if (movement.type === 'Compra' && movement.date && !loaded.has(movement.ref)) {
      loaded.set(movement.ref, movement.date);
    }
  }
  return state.checks.filter(check => (loaded.get(check.id) || check.start) === date);
}

function renderDailyOperations() {
  const operations = dailyOperations(reportDay);
  const active = operations.filter(check => check.status !== 'Rechazado');
  const results = document.querySelector('#reportDailyResults');
  results.innerHTML = operations.length ? `
    <p>${operations.length} ${operations.length === 1 ? 'operación' : 'operaciones'}</p>
    <div class="row">
      <div><small>Importe nominal total</small><h3>${money(sum(operations, check => check.amount))}</h3></div>
      <div><small>Total pagado</small><h3>${money(sum(operations, check => check.cost))}</h3></div>
      <div><small>Ganancia estimada</small><h3>${money(sum(active, gain))}</h3></div>
    </div>
    <small>La ganancia estimada excluye las operaciones rechazadas.</small>
    <div class="row daily-share-actions">
      <button type="button" id="selectDailyChecks">Seleccionar todas</button>
      <button type="button" id="shareDailyChecks" disabled>Compartir selección</button>
    </div>
    ${operations.map((check, index) => `
      <hr>
      <label class="daily-check">
        <input type="checkbox" data-daily-check="${index}" ${selectedDailyChecks.has(check.id) ? 'checked' : ''}>
        <strong>${esc(check.name)}${check.number ? ' · Cheque ' + esc(check.number) : ''}</strong>
      </label>
      <small>${esc(status(check))}</small>
      <p>
        Nominal: ${money(check.amount)}<br>
        Pagado: ${money(check.cost)}<br>
        ${check.status === 'Rechazado'
          ? 'Ganancia: —'
          : `${check.status === 'Cobrado' ? 'Ganancia realizada' : 'Ganancia estimada'}: ${money(gain(check))}`}
      </p>
    `).join('')}
  ` : '<p>No hay operaciones cargadas en este día.</p>';
  if (!operations.length) return;

  const boxes = [...results.querySelectorAll('[data-daily-check]')];
  const selectAll = results.querySelector('#selectDailyChecks');
  const share = results.querySelector('#shareDailyChecks');
  const updateSelection = () => {
    const count = boxes.filter(box => box.checked).length;
    selectAll.textContent = count === boxes.length ? 'Quitar selección' : 'Seleccionar todas';
    share.disabled = count === 0;
    share.textContent = count ? `Compartir selección (${count})` : 'Compartir selección';
  };
  results.onchange = event => {
    const box = event.target.closest('[data-daily-check]');
    if (!box) return;
    const id = operations[Number(box.dataset.dailyCheck)].id;
    if (box.checked) selectedDailyChecks.add(id);
    else selectedDailyChecks.delete(id);
    updateSelection();
  };
  selectAll.onclick = () => {
    const checked = boxes.some(box => !box.checked);
    for (const [index, box] of boxes.entries()) {
      box.checked = checked;
      const id = operations[index].id;
      if (checked) selectedDailyChecks.add(id);
      else selectedDailyChecks.delete(id);
    }
    updateSelection();
  };
  share.onclick = () => {
    const selected = operations.filter(check => selectedDailyChecks.has(check.id));
    if (selected.length) void shareDailyOperations(selected);
  };
  updateSelection();
}

function dailyOperationsMessage(operations, date) {
  const selectedProfit = sum(operations.filter(check => check.status !== 'Rechazado'), gain);
  const lines = operations.map(check => [
    check.name,
    check.number && 'Cheque ' + check.number,
    check.due && 'Vencimiento ' + fmt(check.due),
    'Nominal ' + money(check.amount),
    'Pagado ' + money(check.cost),
    check.status === 'Rechazado' ? 'Rechazado' : 'Ganancia ' + money(gain(check))
  ].filter(Boolean).join(' · '));
  return [
    `Capittal · Operaciones del ${fmt(date)} (${operations.length})`,
    '',
    ...lines,
    '',
    'Total nominal: ' + money(sum(operations, check => check.amount)),
    'Total pagado: ' + money(sum(operations, check => check.cost)),
    'Ganancia estimada: ' + money(selectedProfit)
  ].join('\n');
}

async function shareDailyOperations(operations) {
  const text = dailyOperationsMessage(operations, reportDay);
  if (navigator.share && (!navigator.canShare || navigator.canShare({ text }))) {
    try {
      await navigator.share({ text });
      return;
    } catch (error) {
      if (error.name === 'AbortError') return;
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    alert('Mensaje copiado.');
  } catch {
    prompt('Copiá el mensaje:', text);
  }
}

function renderReports() {

  const r = reportData(reportMonth);

  const previousMonth =
    reportShift(reportMonth,-1);

  const previous =
    reportData(previousMonth).profit;

  const difference =
    round(r.profit-previous);

  const percentage = previous>0
    ? (difference/previous*100).toFixed(1)+'%'
    : 'Sin base comparable';

  const year = reportMonth.slice(0,4);

  const annual = state.checks.filter(c=>
    c.status==='Cobrado' &&
    reportDate(c).slice(0,4)===year &&
    reportDate(c).slice(0,7)<=reportMonth
  );

  const annualProfit = sum(annual,gain);

  const annualEstimated = sum(
    annual.filter(c=>!reportActualDate(c)),
    gain
  );

  const average =
    annualProfit/Number(reportMonth.slice(5,7));

  main.innerHTML = `

    <h2>Reportes</h2>
    <section>
      <h3>Operaciones por día</h3>
      <label class="report-date-label" for="reportDay">Fecha de carga</label>
      <div class="report-date-control">
        <input type="date" id="reportDay" value="${reportDay}">
      </div>
      <div id="reportDailyResults" aria-live="polite"></div>
    </section>
    <div id="reportPortfolio"></div>

    <section>
      <small>PERÍODO SELECCIONADO</small>

      <div style="
        display:flex;
        align-items:center;
        justify-content:space-between;
        gap:8px;
      ">
        <button id="reportPrev"
          style="width:44px;flex:none">
          ‹
        </button>

        <h3 style="
          text-align:center;
          flex:1;
          margin:0;
        ">
          ${reportLabel(reportMonth)}
        </h3>

        <button id="reportNext"
          style="width:44px;flex:none">
          ›
        </button>
      </div>

      <input type="month"
        id="reportSelect"
        value="${reportMonth}">
    </section>

    <section>
      <small>GANANCIA REALIZADA DEL MES</small>

      <h2 class="positive">
        ${money(r.profit)}
      </h2>

      <small>
        Utilidad de cheques cobrados
      </small>

      ${r.estimated.length?`
        <p style="font-size:12px">
          Incluye ${r.estimated.length}
          cobros históricos con fecha estimada.
        </p>

        <p>
          Con fecha registrada:
          ${money(r.confirmedProfit)}
          <br>
          Histórica estimada:
          ${money(r.estimatedProfit)}
        </p>
      `:''}

      <hr>

      <p>
        Cheques cobrados:
        <strong>${r.paid.length}</strong>
      </p>

      <small>Capital recuperado</small>
      <h3>${money(r.recovered)}</h3>

      <small>Total acreditado</small>
      <h3>${money(r.credited)}</h3>

      <hr>

      <small>
        COMPARACIÓN CON EL MES ANTERIOR
      </small>

      <h3 class="${difference>=0?'positive':'negative'}">
        ${difference>=0?'+':''}
        ${money(difference)}
      </h3>

      <p>
        ${difference>0&&previous>0?'+':''}
        ${percentage}
      </p>

      <small>
        ${reportLabel(previousMonth)}:
        ${money(previous)}
      </small>
    </section>

    <section>
      <small>GANANCIA PENDIENTE DEL MES</small>

      <h2 class="gold">
        ${money(r.futureProfit)}
      </h2>

      <p>
        ${r.projected.length}
        cheques pendientes de cobro
      </p>

      <hr>

      <small>
        GANANCIA TOTAL PROYECTADA DEL MES
      </small>

      <h2 class="positive">
        ${money(r.profit+r.futureProfit)}
      </h2>
    </section>

    <section>
      <h3>Evolución de ganancias</h3>

      ${reportChart(reportMonth)}

      <small>
        Últimos 6 meses · Miles de pesos
        · Incluye fechas históricas estimadas
      </small>
    </section>

    <section>
      <small>
        ACUMULADO ${year} HASTA
        ${reportMonths[
          Number(reportMonth.slice(5,7))-1
        ].toUpperCase()}
      </small>

      <h2 class="positive">
        ${money(annualProfit)}
      </h2>

      <p>
        ${annual.length} cheques cobrados
      </p>

      ${annualEstimated!==0?`
        <small>
          Incluye ${money(annualEstimated)}
          de utilidad histórica estimada.
        </small>
      `:''}

      <hr>

      <small>PROMEDIO MENSUAL</small>

      <h3 class="gold">
        ${money(average)}
      </h3>
    </section>

    <h3>Detalle de ganancias</h3>

    ${r.paid.slice().sort((a,b)=>
      reportDate(b).localeCompare(reportDate(a))
    ).map(c=>`
      <section>
        <small>
          ${fmt(reportDate(c))}
          ${!reportActualDate(c)
            ?' · Fecha estimada':''}
        </small>

        <h3>${esc(c.name)}</h3>

        <small>Utilidad</small>

        <h3 class="positive">
          ${money(gain(c))}
        </h3>

        <p>
          Nominal: ${money(c.amount)}<br>
          Capital: ${money(c.cost)}
        </p>
      </section>
    `).join('')||
    '<p>No hay cobros en este período.</p>'}

    <button id="reportExport">
      Exportar reporte mensual
    </button>

    <p style="text-align:center">
      <small>
        CAPITTAL · PRIVATE FINANCE
      </small>
    </p>
  `;

  renderPortfolioSummary();
  renderDailyOperations();

  document.querySelector('#reportDay').onchange = event => {
    const date = event.target.value || today();
    if (date !== reportDay) selectedDailyChecks.clear();
    reportDay = date;
    event.target.value = reportDay;
    renderDailyOperations();
  };

  document.querySelector('#reportPrev')
    .onclick=()=>{
      reportMonth=reportShift(reportMonth,-1);
      renderReports();
    };

  document.querySelector('#reportNext')
    .onclick=()=>{
      reportMonth=reportShift(reportMonth,1);
      renderReports();
    };

  document.querySelector('#reportSelect')
    .onchange=e=>{
      if(/^\d{4}-\d{2}$/.test(e.target.value)){
        reportMonth=e.target.value;
        renderReports();
      }
    };

  document.querySelector('#reportExport')
    .onclick=()=>exportReport();
}

function exportReport() {

  const r = reportData(reportMonth);

  const q = v => '"'+String(v??'')
    .replace(/^[=+@-]/,"'$&")
    .replaceAll('"','""')+'"';

  const num = v =>
    Number(v).toFixed(2).replace('.',',');

  const rows = [
    ['CAPITTAL - REPORTE MENSUAL'],
    ['Periodo',reportLabel(reportMonth)],
    ['Ganancia realizada',num(r.profit)],
    ['Ganancia con fecha registrada',
      num(r.confirmedProfit)],
    ['Ganancia historica estimada',
      num(r.estimatedProfit)],
    ['Ganancia pendiente',num(r.futureProfit)],
    ['Ganancia total proyectada',
      num(r.profit+r.futureProfit)],
    ['Capital recuperado',num(r.recovered)],
    ['Total acreditado',num(r.credited)],
    ['Cheques cobrados',r.paid.length],
    [],
    [
      'Referencia','Cheque','Fecha',
      'Tipo de fecha','Estado',
      'Nominal','Capital','Ganancia'
    ]
  ];

  r.paid.forEach(c=>rows.push([
    c.name,
    c.number,
    fmt(reportDate(c)),
    reportActualDate(c)
      ?'Registrada':'Estimada',
    'Cobrado',
    num(c.amount),
    num(c.cost),
    num(gain(c))
  ]));

  r.projected.forEach(c=>rows.push([
    c.name,
    c.number,
    fmt(creditDate(c)),
    'Proyectada',
    'En cartera',
    num(c.amount),
    num(c.cost),
    num(gain(c))
  ]));

  download(
    'CAPITTAL-Reporte-'+reportMonth+'.csv',
    '\ufeff'+rows.map(row=>
      row.map(q).join(';')
    ).join('\n'),
    'text/csv;charset=utf-8'
  );
}

const capitalNavIcons = {
  Inicio: '<path d="m3 10 9-7 9 7v11h-6v-7H9v7H3z"/>',
  Cartera: '<rect x="3" y="5" width="18" height="15" rx="2"/><path d="M16 12h5"/>',
  Reportes: '<path d="M3 20h18M5 16l5-6 4 3 6-9"/>',
  Simular: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 11h1m3 0h1m3 0h.01M8 15h1m3 0h1m3 0h.01M8 18h1m3 0h1m3 0h.01"/>',
  Ajustes: '<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="2" fill="var(--nav-icon-bg,#141416)"/><circle cx="15" cy="17" r="2" fill="var(--nav-icon-bg,#141416)"/>'
};
const capitalRefresh = document.getElementById('refreshCapital');
const capitalRefreshTabKey = 'capittal-refresh-tab';
try {
  const previousTab = sessionStorage.getItem(capitalRefreshTabKey);
  sessionStorage.removeItem(capitalRefreshTabKey);
  if (previousTab === 'Nuevo' || Object.hasOwn(capitalNavIcons, previousTab)) tab = previousTab;
} catch {}

async function refreshCapital() {
  if (capitalRefresh?.disabled) return;
  document.querySelectorAll('[data-capital-refresh]').forEach(button => { button.disabled = true; });
  try {
    const registration = await navigator.serviceWorker?.getRegistration();
    await registration?.update();
  } catch {
    // The installed version remains available if the network is offline.
  }
  try { sessionStorage.setItem(capitalRefreshTabKey, tab); } catch {}
  window.location.reload();
}

document.addEventListener('click', event => {
  const button = event.target.closest('[data-capital-refresh]');
  if (!button || saving || button.disabled) return;
  const message = ['Nuevo', 'Simular'].includes(tab)
    ? '¿Querés recargar Capittal? Se perderán los cambios que todavía no guardaste.'
    : '¿Querés recargar Capittal? Los datos guardados se conservan.';
  if (window.confirm(message)) void refreshCapital();
});

window.startDailyRefresh({
  key: 'capittal-last-refresh-day',
  canReload: () => Boolean(db && !saving && !capitalRefresh?.hidden && !document.body.classList.contains('capital-locked') &&
    !document.querySelector('dialog[open], [aria-busy=true], #receivedLoanForm:not([hidden])') &&
    !['Nuevo', 'Simular'].includes(tab)),
  reload: refreshCapital
});

const capitalThemeKey = 'capittal-theme';
const themeSun = '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4"/>';
const themeMoon = '<path d="M20.9 13.4A9 9 0 0 1 10.6 3.1 9 9 0 1 0 20.9 13.4Z"/>';
let lightTheme = false;
try { lightTheme = localStorage.getItem(capitalThemeKey) === 'light'; } catch {}

function applyCapitalTheme(){
  document.documentElement.dataset.capitalTheme = lightTheme ? 'light' : 'dark';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content',lightTheme?'#f2f5f7':'#111111');
  const button=nav.querySelector('[data-capital-theme]');
  if(!button) return;
  const action=lightTheme?'Modo oscuro':'Modo claro';
  button.setAttribute('aria-label',action);
  button.setAttribute('aria-pressed',String(lightTheme));
  button.title=action;
  button.querySelector('svg').innerHTML=lightTheme?themeMoon:themeSun;
}

nav.addEventListener('click',event=>{
  if(!event.target.closest('[data-capital-theme]')) return;
  lightTheme=!lightTheme;
  try { localStorage.setItem(capitalThemeKey,lightTheme?'light':'dark'); } catch {}
  applyCapitalTheme();
});
applyCapitalTheme();

const renderBeforeReports = render;

render = function() {
  if (tab === 'Reportes') renderReports();
  else renderBeforeReports();

  renderCapitalBackupReminder();
  if (capitalRefresh) capitalRefresh.hidden = false;
  const active = tab === 'Nuevo' ? 'Inicio' : tab;
  nav.innerHTML = Object.entries(capitalNavIcons).map(([name, icon]) => {
    const button = `<button type="button" data-tab="${name}" class="${active === name ? 'active' : ''}"
      ${active === name ? 'aria-current="page"' : ''}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"
        stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icon}</svg>
      <span>${name}</span>
    </button>`;
    if(name!=='Ajustes') return button;
    return `<div class="capital-nav-settings">${button}
      <button class="capital-theme-toggle" type="button" data-capital-theme>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"
          stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"></svg>
      </button>
    </div>`;
  }).join('');
  applyCapitalTheme();
};
