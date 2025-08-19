// lib/match.js
// { entities, accounts, links }). When you upload the array (like the sample.json above), the
const crypto = require('crypto');

/** UTILITIES **/
const normalize = {
  str: s => (s || '').toString().trim(),
  lower: s => (s || '').toString().trim().toLowerCase(),
  email: e => (e || '').toString().trim().toLowerCase(),
  mobile: m => {
    if (!m) return '';
    let x = m.toString().replace(/[^0-9]/g, '');
    if (x.startsWith('0')) x = x.slice(1);
    if (x.length === 10) x = '91' + x;
    return x;
  },
  ip24: ip => {
    const parts = (ip || '').split('.');
    return parts.length === 4 ? parts.slice(0, 3).join('.') + '.0/24' : '';
  },
  upper: s => (s || '').toString().trim().toUpperCase()
};

const hash = s => crypto.createHash('sha256').update(String(s || '')).digest('hex');

// Soundex implementation
function soundex(s) {
  s = (s || '').toUpperCase().replace(/[^A-Z]/g, '');
  if (!s) return '';
  const f = s[0];
  const map = {
    B:1,F:1,P:1,V:1,
    C:2,G:2,J:2,K:2,Q:2,S:2,X:2,Z:2,
    D:3,T:3,
    L:4,
    M:5,N:5,
    R:6
  };
  let out = f, prev = map[f] || '';
  for (let i=1; i<s.length; i++) {
    const c = s[i], code = map[c] || '';
    if (code && code !== prev) out += code;
    if (out.length === 4) break;
    prev = code;
  }
  return (out + '000').slice(0,4);
}

// Levenshtein similarity (0-1)
function levenshteinSimilarity(a, b) {
  a = a || ''; b = b || '';
  const m = a.length, n = b.length;
  if (!m && !n) return 1;
  const dp = Array.from({length: m+1}, () => Array(n+1).fill(0));
  for (let i=0; i<=m; i++) dp[i][0] = i;
  for (let j=0; j<=n; j++) dp[0][j] = j;
  for (let i=1; i<=m; i++) {
    for (let j=1; j<=n; j++) {
      const cost = a[i-1] === b[j-1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i-1][j]+1, dp[i][j-1]+1, dp[i-1][j-1]+cost);
    }
  }
  const dist = dp[m][n];
  const maxLen = Math.max(m, n) || 1;
  return 1 - dist/maxLen;
}

// Check for array overlaps
function hasOverlap(a, b) {
  const setA = new Set((a || []).map(x => normalize.lower(x)));
  return (b || []).some(x => setA.has(normalize.lower(x)));
}

/** SCORING CONFIG **/
const WEIGHTS = {
  pan: 0.7,
  ckyc: 0.7,
  aadhaarMasked: 0.5,
  passport: 0.5,
  mobile: 0.5,
  email: 0.4,
  deviceFingerprint: 0.6,
  ip24: 0.2,
  address: 0.2,
  employer: 0.1,
  upi: 0.3,
  card: 0.3,
  beneficiary: 0.2,
  dob: 0.3,
  namePhonetic: 0.2,
  nameString: 0.1
};

/** SCORING FUNCTION **/
function scorePair(a, b) {
  let score = 0;
  const reasons = [];

  // Exact matches (hashed for demo)
  const exactFields = ['pan', 'ckycId', 'aadhaarMasked', 'passport'];
  exactFields.forEach(field => {
    if (a[field] && b[field] && hash(normalize.upper(a[field])) === hash(normalize.upper(b[field]))) {
      score += WEIGHTS[field];
      reasons.push(`${field.toUpperCase()}_MATCH`);
    }
  });

  // Contact matches
  const aMobile = normalize.mobile(a.mobile);
  const bMobile = normalize.mobile(b.mobile);
  if (aMobile && bMobile && aMobile === bMobile) {
    score += WEIGHTS.mobile;
    reasons.push('MOBILE_MATCH');
  }

  const aEmail = normalize.email(a.email);
  const bEmail = normalize.email(b.email);
  if (aEmail && bEmail && aEmail === bEmail) {
    score += WEIGHTS.email;
    reasons.push('EMAIL_MATCH');
  }

  // Device and network
  if (a.deviceFingerprint && b.deviceFingerprint && a.deviceFingerprint === b.deviceFingerprint) {
    score += WEIGHTS.deviceFingerprint;
    reasons.push('DEVICE_MATCH');
  }

  const aIp24 = normalize.ip24(a.ip);
  const bIp24 = normalize.ip24(b.ip);
  if (aIp24 && bIp24 && aIp24 === bIp24) {
    score += WEIGHTS.ip24;
    reasons.push('IP_MATCH');
  }

  // Relationship overlaps
  if (hasOverlap(a.upiVpas, b.upiVpas)) {
    score += WEIGHTS.upi;
    reasons.push('UPI_OVERLAP');
  }

  if (hasOverlap(a.cards, b.cards)) {
    score += WEIGHTS.card;
    reasons.push('CARD_OVERLAP');
  }

  if (hasOverlap(a.beneficiaries, b.beneficiaries)) {
    score += WEIGHTS.beneficiary;
    reasons.push('BENEFICIARY_OVERLAP');
  }

  // Personal details
  if (a.dob && b.dob && a.dob === b.dob) {
    score += WEIGHTS.dob;
    reasons.push('DOB_MATCH');
  }

  // Name matching
  const aName = normalize.lower(a.name || a.holder || a.nameVariant || '');
  const bName = normalize.lower(b.name || b.holder || b.nameVariant || '');
  if (aName && bName) {
    if (soundex(aName) === soundex(bName)) {
      score += WEIGHTS.namePhonetic;
      reasons.push('NAME_PHONETIC_MATCH');
    }

    const nameSim = levenshteinSimilarity(aName, bName);
    if (nameSim > 0.85) {
      score += WEIGHTS.nameString * ((nameSim - 0.85) / 0.15);
      reasons.push(`NAME_SIMILARITY_${nameSim.toFixed(2)}`);
    }
  }

  // Address and employment
  if (a.address && b.address) {
    const addrSim = levenshteinSimilarity(a.address, b.address);
    if (addrSim > 0.8) {
      score += WEIGHTS.address * ((addrSim - 0.8) / 0.2);
      reasons.push(`ADDRESS_SIMILARITY_${addrSim.toFixed(2)}`);
    }
  }

  if (a.employer && b.employer && normalize.lower(a.employer) === normalize.lower(b.employer)) {
    score += WEIGHTS.employer;
    reasons.push('EMPLOYER_MATCH');
  }

  return {
    score: Math.min(1, score),
    reasons
  };
}

/** UNION-FIND IMPLEMENTATION **/
class UnionFind {
  constructor(size) {
    this.parent = Array.from({length: size}, (_, i) => i);
    this.rank = Array(size).fill(0);
  }

  find(x) {
    if (this.parent[x] !== x) {
      this.parent[x] = this.find(this.parent[x]);
    }
    return this.parent[x];
  }

  union(x, y) {
    const xRoot = this.find(x);
    const yRoot = this.find(y);
    if (xRoot === yRoot) return;

    if (this.rank[xRoot] < this.rank[yRoot]) {
      this.parent[xRoot] = yRoot;
    } else {
      this.parent[yRoot] = xRoot;
      if (this.rank[xRoot] === this.rank[yRoot]) {
        this.rank[xRoot]++;
      }
    }
  }
}

/** ENTITY RESOLUTION **/
function resolveEntities(accounts, {merge = 0.9, possible = 0.6} = {}) {
  const n = accounts.length;
  const uf = new UnionFind(n);
  const pairs = [];

  // Score all pairs
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const result = scorePair(accounts[i], accounts[j]);
      pairs.push({i, j, ...result});
    }
  }

  // Sort by descending score and merge high-confidence pairs
  pairs.sort((a, b) => b.score - a.score);
  for (const {i, j, score} of pairs) {
    if (score >= merge) {
      uf.union(i, j);
    }
  }

  // Assign entity IDs
  const rootToEntity = new Map();
  let entityCount = 1;
  const entityOf = Array(n);
  for (let i = 0; i < n; i++) {
    const root = uf.find(i);
    if (!rootToEntity.has(root)) {
      rootToEntity.set(root, `E${entityCount++}`);
    }
    entityOf[i] = rootToEntity.get(root);
  }

  // Collect possible edges
  const possibleEdges = pairs
    .filter(p => p.score >= possible && p.score < merge)
    .map(p => ({
      source: entityOf[p.i],
      target: entityOf[p.j],
      score: p.score,
      reasons: p.reasons
    }));

  return {entityOf, possibleEdges};
}

/** GRAPH BUILDER **/
function buildGraph(accounts, resolution) {
  const {entityOf, possibleEdges} = resolution;
  const nodes = [];
  const links = [];

  // Add entity nodes
  const entities = new Set(entityOf);
  entities.forEach(eid => {
    nodes.push({
      id: eid,
      type: 'entity',
      size: 20
    });
  });

  // Add account nodes and ownership edges
  accounts.forEach((account, i) => {
    const accountId = account.accountId || `A${i+1}`;
    nodes.push({
      id: accountId,
      type: 'account',
      bank: account.bank,
      holder: account.name || account.holder,
      balance: account.balance,
      suspicious: account.suspicious || false,
      size: 10
    });

    links.push({
      source: entityOf[i],
      target: accountId,
      type: 'owns'
    });
  });

  // Add possible links between accounts
  possibleEdges.forEach(edge => {
    links.push({
      source: edge.source,
      target: edge.target,
      type: 'possible',
      score: edge.score,
      reasons: edge.reasons
    });
  });

  return {nodes, links};
}

module.exports = {
  resolveEntities,
  buildGraph,
  scorePair,
  WEIGHTS
};