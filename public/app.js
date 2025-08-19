// app.js - Enhanced dashboard front-end (D3 + exports + JSON upload)

let currentData = null;
let lastResult = null;
let filters = { bank: new Set(), risk: 'All', search: '' };

document.addEventListener('DOMContentLoaded', init);

function init(){
  const mergeEl = document.getElementById('merge');
  const possibleEl = document.getElementById('possible');
  const mergeVal = document.getElementById('mergeVal');
  const possibleVal = document.getElementById('possibleVal');
  const runBtn = document.getElementById('run');
  const useSample = document.getElementById('useSample');
  const fileInput = document.getElementById('file');
  const dlJson = document.getElementById('downloadJson');
  const dlCsv = document.getElementById('downloadCsv');
  const dlPdf = document.getElementById('downloadPdf');
  const searchEl = document.getElementById('search');

  mergeEl.addEventListener('input', ()=> mergeVal.textContent = (+mergeEl.value).toFixed(2));
  possibleEl.addEventListener('input', ()=> possibleVal.textContent = (+possibleEl.value).toFixed(2));

  runBtn.addEventListener('click', async ()=> draw(+mergeEl.value, +possibleEl.value));
  useSample.addEventListener('click', async ()=> { currentData = null; draw(+mergeEl.value, +possibleEl.value); });

  fileInput.addEventListener('change', async (e)=>{
    const file = e.target.files[0];
    if (!file) return;
    const text = await file.text();
    try {
      const json = JSON.parse(text);
      // Accept either array-of-accounts or structured {accounts, entities, links}
      if (Array.isArray(json) || json.accounts || json.entities || json.links){
        currentData = json;
        await draw(+mergeEl.value, +possibleEl.value);
      } else {
        alert('Unsupported JSON structure. Provide an array of account objects or {accounts,entities,links}.');
      }
    } catch(err){ alert('Invalid JSON: '+err.message); }
  });

  dlJson.addEventListener('click', ()=> downloadReport('json'));
  dlCsv.addEventListener('click', ()=> downloadReport('csv'));
  dlPdf.addEventListener('click', ()=> downloadReport('pdf'));

  document.querySelectorAll('.chip[data-risk]').forEach(btn=>{
    btn.addEventListener('click', ()=>{
      document.querySelectorAll('.chip[data-risk]').forEach(b=>b.classList.remove('active'));
      btn.classList.add('active');
      filters.risk = btn.dataset.risk;
      if (lastResult) renderGraph(lastResult.graph);
    });
  });

  searchEl.addEventListener('input', (e)=> {
    filters.search = e.target.value.trim().toLowerCase();
    if (lastResult) renderGraph(lastResult.graph);
  });

  draw(+mergeEl.value, +possibleEl.value);
}

async function draw(merge, possible){
  let result;
  if (currentData && currentData.accounts && Array.isArray(currentData.accounts)){
    // structured graph upload: draw directly
    result = { thresholds:{merge,possible}, resolution:{}, graph: normalizeUploadedGraph(currentData) };
  } else if (currentData && Array.isArray(currentData)){
    // user uploaded array of accounts -> send to server for resolution
    const res = await fetch(`/api/resolve?merge=${merge}&possible=${possible}`, {
      method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(currentData)
    });
    result = await res.json();
  } else {
    // default: fetch server-resolved sample
    const res = await fetch(`/api/entities?merge=${merge}&possible=${possible}`);
    result = await res.json();
  }

  lastResult = result;
  renderBankList(result.graph.nodes);
  renderStats(result.graph);
  renderGraph(result.graph);
}

function normalizeUploadedGraph(payload){
  // Accept format: { entities: [...], accounts: [...], links: [...] } or { accounts: [...] }
  const nodes = [];
  const links = [];

  // Add entities if present
  (payload.entities || []).forEach(e=>{
    nodes.push({ id: e.id || e.entityId || e.name, type:'entity', label:e.name });
  });

  (payload.accounts || payload.accounts || payload).forEach(a=>{
    const acc = {
      id: a.accountId || a.id,
      type: 'account',
      holder: a.holder || a.name || '',
      bank: a.bank || '',
      balance: a.balance ?? null,
      accountType: a.accountType || a.type || '',
      lastTransaction: a.lastTransaction || '',
      risk: a.risk || (a.suspicious ? 'High' : 'Low'),
      flags: a.flags || a.suspicionReasons || [],
      suspicious: !!a.suspicious,
      details: a.details || {}
    };
    nodes.push(acc);

    // If account contains an entityId link, create owns link
    if (a.entityId) links.push({ source: a.entityId, target: acc.id, type:'owns' });

    // If the account has linkedAccounts provided, add possible links
    (a.linkedAccounts || []).forEach(otherId=>{
      links.push({ source: acc.id, target: otherId, type:'possible', reasons: a.suspicionReasons || [] });
    });
  });

  (payload.links || []).forEach(l=>{
    links.push({
      source: l.source, target: l.target,
      type: l.type || 'possible',
      score: l.score, reasons: l.reasons || (l.reason ? [l.reason] : [])
    });
  });

  // Ensure entity nodes exist for owns links produced by server resolver later (server produces entity IDs)
  const entityIds = new Set(nodes.filter(n=>n.type==='entity').map(n=>n.id));
  nodes.filter(n=>n.type==='account' && n.entityId && !entityIds.has(n.entityId)).forEach(a=>{
    entityIds.add(a.entityId);
    nodes.push({ id:a.entityId, type:'entity' });
    links.push({ source: a.entityId, target: a.id, type: 'owns' });
  });

  return { nodes, links };
}

function renderBankList(nodes){
  const banks = Array.from(new Set(nodes.filter(n=>n.type==='account').map(n=>n.bank))).sort();
  const el = document.getElementById('bankList'); el.innerHTML = '';
  banks.forEach(b=>{
    const btn = document.createElement('button');
    btn.className = 'chip'; btn.textContent = b || '(unknown)';
    btn.addEventListener('click', ()=>{
      if (filters.bank.has(b)) { filters.bank.delete(b); btn.classList.remove('active'); }
      else { filters.bank.add(b); btn.classList.add('active'); }
      if (lastResult) renderGraph(lastResult.graph);
    });
    el.appendChild(btn);
  });
}

function renderStats(graph){
  const statsEl = document.getElementById('stats');
  const entities = graph.nodes.filter(n=>n.type==='entity').length;
  const accounts = graph.nodes.filter(n=>n.type==='account').length;
  const suspicious = graph.nodes.filter(n=>n.type==='account' && ( (n.risk||'Low')==='High' || n.suspicious )).length;
  const possible = graph.links.filter(l=>l.type==='possible').length;

  const rows = statsEl.querySelectorAll('.stat .v');
  if (rows.length >= 5){
    rows[0].textContent = entities;
    rows[1].textContent = accounts;
    rows[2].textContent = suspicious;
    rows[3].textContent = possible;
    rows[4].textContent = new Date().toLocaleString();
  }
}

function renderGraph(graph){
  const container = document.getElementById('graph');
  container.innerHTML = '';
  const width = container.clientWidth, height = container.clientHeight;

  // apply UI filters
  const riskOK = r => filters.risk==='All' || (r||'Low')===filters.risk;
  const bankOK = b => (filters.bank.size===0 || filters.bank.has(b||''));
  const searchOK = d => {
    if (!filters.search) return true;
    return (d.id+' '+(d.holder||'')+' '+(d.bank||'')).toLowerCase().includes(filters.search);
  };

  const nodes = graph.nodes.filter(n=>{
    if (n.type === 'account') return riskOK(n.risk) && bankOK(n.bank) && searchOK(n);
    return searchOK(n);
  });

  const nodeIds = new Set(nodes.map(n=>n.id));
  const links = graph.links.filter(l => nodeIds.has(typeof l.source==='string'?l.source:l.source.id) && nodeIds.has(typeof l.target==='string'?l.target:l.target.id));

  const svg = d3.select(container).append('svg').attr('width', width).attr('height', height);
  const g = svg.append('g');
  svg.call(d3.zoom().on('zoom', (ev)=> g.attr('transform', ev.transform)));

  const defs = svg.append('defs');
  defs.append('marker').attr('id','arrow-owns').attr('viewBox','0 -5 10 10').attr('refX',15).attr('refY',0).attr('markerWidth',6).attr('markerHeight',6).attr('orient','auto')
    .append('path').attr('d','M0,-5L10,0L0,5').attr('fill','var(--link)');

  const simulation = d3.forceSimulation(nodes)
    .force('link', d3.forceLink(links).id(d=>d.id).distance(l=> l.type==='possible' ? 160 : 70).strength(l=> l.type==='possible' ? 0.05 : 0.4))
    .force('charge', d3.forceManyBody().strength(-180))
    .force('center', d3.forceCenter(width/2, height/2))
    .force('collision', d3.forceCollide().radius(d=> d.type==='entity' ? 24 : 12));

  const tooltip = d3.select(container).append('div').attr('class','tooltip').style('opacity',0);

  const link = g.append('g').selectAll('line').data(links).enter().append('line')
    .attr('stroke', d=> d.type==='owns' ? 'var(--link)' : 'var(--possible)')
    .attr('stroke-width', 2)
    .attr('stroke-dasharray', d=> d.type==='possible' ? '6,4' : '')
    .attr('marker-end', d=> d.type==='owns' ? 'url(#arrow-owns)' : null)
    .on('mousemove', function(event,d){
      if (d.type !== 'possible') return;
      const reasons = (d.reasons || []).map(r=>`<span class="badge">${escapeHtml(r)}</span>`).join('');
      tooltip.style('opacity',1).html(`<div><b>Possible link</b> ${d.score?('score='+d.score.toFixed(2)):''}</div><div style="margin-top:6px">${reasons}</div>`).style('left',(event.offsetX+12)+'px').style('top',(event.offsetY+12)+'px');
    }).on('mouseleave', ()=> tooltip.style('opacity',0));

  const node = g.append('g').selectAll('g.node').data(nodes).enter().append('g').attr('class','node').call(d3.drag()
    .on('start', (event,d)=>{ if (!event.active) simulation.alphaTarget(0.3).restart(); d.fx = d.x; d.fy = d.y; })
    .on('drag', (event,d)=>{ d.fx = event.x; d.fy = event.y; })
    .on('end', (event,d)=>{ if (!event.active) simulation.alphaTarget(0); d.fx = null; d.fy = null; }));

  node.append('circle').attr('r', d=> d.type==='entity' ? 20 : 9)
    .attr('fill', d=> {
      if (d.type==='entity') return 'var(--entity)';
      const risk = d.risk || (d.suspicious ? 'High' : 'Low');
      return risk==='High' ? 'var(--accHigh)' : (risk==='Medium' ? 'var(--accMed)' : 'var(--accLow)');
    })
    .attr('stroke', d=> d.type==='entity' ? '#a07a00' : '#1d1f3f')
    .attr('stroke-width', 1.5);

  node.append('text').attr('x', d=> d.type==='entity' ? 0 : 12).attr('y', 4).attr('text-anchor', d=> d.type==='entity' ? 'middle' : 'start').attr('fill', '#e8ecff').attr('font-size', d=> d.type==='entity' ? 12 : 11).text(d=> d.type==='entity'? d.id : d.bank);

  node.on('mousemove', (event,d)=>{
    if (d.type==='entity'){ tooltip.style('opacity',1).html(`<b>${escapeHtml(d.id)}</b>`).style('left',(event.offsetX+12)+'px').style('top',(event.offsetY+12)+'px'); return; }
    const risk = d.risk || (d.suspicious ? 'High' : 'Low');
    const flags = (d.flags || []).map(f=>`<span class="badge">${escapeHtml(f)}</span>`).join('');
    const reasons = (d.details && d.details.reason) ? `<div>${escapeHtml(d.details.reason)}</div>` : '';
    const bal = (d.balance!=null) ? `₹${(+d.balance).toLocaleString('en-IN')}` : '—';
    const html = `<div><b>${escapeHtml(d.id)}</b></div>
      <div>Holder: ${escapeHtml(d.holder||'')}</div>
      <div>Bank: ${escapeHtml(d.bank||'')}</div>
      <div>Type: ${escapeHtml(d.accountType||'')}</div>
      <div>Balance: ${bal}</div>
      <div>Last Txn: ${escapeHtml(d.lastTransaction||'')}</div>
      <div>Risk: <b>${escapeHtml(risk)}</b></div>
      ${flags?`<div style="margin-top:6px">${flags}</div>`:''}
      ${d.suspicious && d.flags?`<div style="margin-top:6px">${d.flags.map(f=>`<div class='badge'>${escapeHtml(f)}</div>`).join('')}</div>`:''}
      ${d.suspicious && d.details && d.details.pan?`<div style="margin-top:6px"><small>PAN: ${escapeHtml(d.details.pan)}</small></div>`:''}
    `;
    tooltip.style('opacity',1).html(html).style('left',(event.offsetX+12)+'px').style('top',(event.offsetY+12)+'px');
  }).on('mouseleave', ()=> tooltip.style('opacity',0));

  simulation.on('tick', ()=>{
    link.attr('x1', d=> getPos(d.source).x).attr('y1', d=> getPos(d.source).y).attr('x2', d=> getPos(d.target).x).attr('y2', d=> getPos(d.target).y);
    node.attr('transform', d=> `translate(${d.x},${d.y})`);
  });

  function getPos(u){ const id = typeof u === 'string' ? u : u.id; const n = nodes.find(x=>x.id===id); return n || {x:0,y:0}; }
}

function escapeHtml(s){ return String(s||'').replace(/[&<>"']/g, m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[m]); }

/** Reporting / downloads **/
function downloadReport(kind){
  if (!lastResult) return;
  const graph = lastResult.graph;
  const riskOf = n => n.risk || (n.suspicious ? 'High' : 'Low');
  const report = {
    generatedAt: new Date().toISOString(),
    thresholds: lastResult.thresholds,
    summary: {
      entities: graph.nodes.filter(n=>n.type==='entity').length,
      accounts: graph.nodes.filter(n=>n.type==='account').length,
      suspiciousAccounts: graph.nodes.filter(n=>n.type==='account' && (riskOf(n)==='High' || n.suspicious)).length,
      possibleLinks: graph.links.filter(l=>l.type==='possible').length
    },
    suspiciousAccounts: graph.nodes.filter(n=>n.type==='account' && (riskOf(n)==='High' || n.suspicious)).map(n=>({
      id:n.id, holder:n.holder, bank:n.bank, balance:n.balance, risk: riskOf(n), flags:n.flags || [], details:n.details || {}
    })),
    possibleLinks: graph.links.filter(l=>l.type==='possible').map(l=>({source:typeof l.source==='string'?l.source:l.source.id, target:typeof l.target==='string'?l.target:l.target.id, score:l.score||null, reasons:l.reasons||[]}))
  };

  if (kind==='json'){ triggerDownload(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}),'report.json'); }
  else if (kind==='csv'){
    const rows=[['id','holder','bank','balance','risk','flags']];
    report.suspiciousAccounts.forEach(a=> rows.push([a.id,a.holder||'',a.bank||'',a.balance||'',a.risk||'',(a.flags||[]).join('|')]));
    const csv = rows.map(r=>r.map(c=>`"${String(c).replace(/"/g,'""')}"`).join(',')).join('\n');
    triggerDownload(new Blob([csv],{type:'text/csv'}),'suspicious.csv');
  } else {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF();
    doc.setFontSize(14); doc.text('Investigation Report',12,16);
    const s = report.summary;
    doc.setFontSize(10); doc.text(`Entities: ${s.entities}  Accounts: ${s.accounts}  Suspicious: ${s.suspiciousAccounts}  Possible Links: ${s.possibleLinks}`,12,26);
    doc.setFontSize(12); doc.text('Suspicious Accounts',12,36);
    let y=44; doc.setFontSize(10);
    report.suspiciousAccounts.forEach(a=>{
      doc.text(`${a.id} | ${a.holder||''} | ${a.bank||''} | ₹${a.balance||''} | ${a.risk}`,12,y); y+=6;
      if (y>280){ doc.addPage(); y=16; }
    });
    doc.addPage(); y=16; doc.setFontSize(12); doc.text('Possible Links',12,y); y+=8; doc.setFontSize(10);
    report.possibleLinks.forEach(l=>{
      doc.text(`${l.source} ⇄ ${l.target} | score:${l.score||'-'} | ${ (l.reasons||[]).join(', ') }`, 12, y); y+=6;
      if (y>280){ doc.addPage(); y=16; }
    });
    doc.save('investigation.pdf');
  }
}

function triggerDownload(blob, filename){ const url=URL.createObjectURL(blob), a=document.createElement('a'); a.href=url; a.download=filename; document.body.appendChild(a); a.click(); setTimeout(()=>{URL.revokeObjectURL(url); a.remove();},0); }
