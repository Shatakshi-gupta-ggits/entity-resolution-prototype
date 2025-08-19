const express = require('express');
const path = require('path');
const fs = require('fs');
const { resolveEntities, buildGraph } = require('./lib/match');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname,'public')));

const samplePath = path.join(__dirname,'data','sample.json');
const SAMPLE = JSON.parse(fs.readFileSync(samplePath,'utf8'));

function parseThr(req){
  const merge = Math.min(1, Math.max(0, parseFloat(req.query.merge || '0.9')));
  const possible = Math.min(1, Math.max(0, parseFloat(req.query.possible || '0.6')));
  return { merge, possible };
}

app.get('/api/accounts', (req, res)=> {
  fs.readFile(samplePath,'utf8',(err,data)=>{
    if (err) return res.status(500).send('error reading sample');
    res.json(JSON.parse(data));
  });
});

// returns resolved graph based on sample.json
app.get('/api/entities', (req, res)=>{
  const thr = parseThr(req);
  const resolution = resolveEntities(SAMPLE, thr);
  const graph = buildGraph(SAMPLE, resolution);
  res.json({ thresholds: thr, resolution, graph });
});

// Accepts array-of-accounts or {accounts:[], entities:[], links:[]}
// If array-of-accounts => resolve using match.js => return graph
// If structured object with accounts+links => build graph directly (and include linkedAccounts -> possible links)
app.post('/api/resolve', (req, res)=>{
  const body = req.body;
  const thr = parseThr(req);

  // if structured graph
  if (body && (body.accounts || body.entities || body.links)){
    // convert to nodes+links for frontend (no resolution)
    const accounts = body.accounts || [];
    // if uploaded object contains linkedAccounts inside accounts, convert them into links
    const links = (body.links || []).slice();
    accounts.forEach(a=>{
      (a.linkedAccounts || []).forEach(other=>{
        links.push({ source: a.accountId || a.id, target: other, type: 'possible', reasons: a.suspicionReasons || [] });
      });
    });
    // build simple graph object
    const nodes = [];
    (body.entities || []).forEach(e => nodes.push({ id: e.id || e.entityId || e.name, type: 'entity' }));
    accounts.forEach(a => {
      nodes.push({
        id: a.accountId || a.id,
        type: 'account',
        holder: a.holder || a.name,
        bank: a.bank || '',
        balance: a.balance || null,
        accountType: a.accountType || a.type || '',
        lastTransaction: a.lastTransaction || '',
        risk: a.risk || (a.suspicious ? 'High' : 'Low'),
        flags: a.flags || a.suspicionReasons || [],
        suspicious: !!a.suspicious,
        details: a.details || {}
      });
    });
    return res.json({ thresholds: thr, resolution: {}, graph: { nodes, links } });
  }

  // else if array-of-accounts
  const accounts = Array.isArray(body) ? body : (body.accounts && Array.isArray(body.accounts) ? body.accounts : null);
  if (!accounts) return res.status(400).json({ error: 'Send array of accounts or structured {accounts,entities,links}' });

  const resolution = resolveEntities(accounts, thr);
  const graph = buildGraph(accounts, resolution);
  res.json({ thresholds: thr, resolution, graph });
});

app.listen(PORT, ()=> console.log(`Server running on http://localhost:${PORT}`));
